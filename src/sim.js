// Interactive copter: rendering, input, HUD and mission control.
import * as THREE from 'three';
import { assetUrl, loadCopter } from './assets.js';
import { DT, P, makeObstacles, makeState, step, holdAltitude, steer } from './physics.js';
import { AREA, footprints, plan } from './planner.js';

const $ = id => document.getElementById(id);
const box = $('sim'), canvas = $('sim-canvas'), goBtn = $('sim-go'), startLayer = $('sim-start');
const CRUISE = 2.0;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
} catch (e) {
  goBtn.textContent = 'This browser cannot show 3D. Watch the videos below.';
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x26303d);
assetUrl('assets/img/sky.jpg').then(url => new THREE.TextureLoader().load(url, t => {
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  scene.background = t;
}));
const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 500);
scene.add(new THREE.HemisphereLight(0xe8f0ff, 0x4a3f33, 2.2));
const sun = new THREE.DirectionalLight(0xfff0d0, 1.8);
sun.position.set(6, 10, 4);
scene.add(sun);

// Everything below lives in Blender coordinates (Z up).
const world = new THREE.Group();
world.rotation.x = -Math.PI / 2;
scene.add(world);
const toView = (x, y, z) => new THREE.Vector3(x, z, -y);

const grid = new THREE.GridHelper(2 * AREA, 2 * AREA * 2, 0x8a96a8, 0x566173);
grid.material.transparent = true;
grid.material.opacity = 0.35;
scene.add(grid);

const drone = new THREE.Group();
drone.rotation.order = 'ZYX';
world.add(drone);

// trail (red), planned route (green), waypoints (yellow)
const lineOf = (color, max) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  geo.setDrawRange(0, 0);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
  line.frustumCulled = false;
  world.add(line);
  return line;
};
const setLine = (line, pts) => {
  const a = line.geometry.attributes.position;
  pts.forEach((p, i) => a.setXYZ(i, p[0], p[1], p[2]));
  a.needsUpdate = true;
  line.geometry.setDrawRange(0, pts.length);
};
const trail = [], trailLine = lineOf(0xff4d4d, 1800), routeLine = lineOf(0x4ade80, 200);
const markers = new THREE.Group();
world.add(markers);
const markerGeo = new THREE.OctahedronGeometry(0.09);
const markerMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });

// downwash arrows under the four vanes
const wash = [[0.17, 0], [0, -0.17], [-0.17, 0], [0, 0.17]].map(([x, y]) => {
  const a = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(x, y, -0.02), 0.3, 0x38a5ff, 0.08, 0.05);
  drone.add(a);
  return a;
});

// ── obstacles ──
let seed = 42, obstacles = [];
const obstacleGroup = new THREE.Group();
world.add(obstacleGroup);
const obstacleMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, roughness: 0.8 });
const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff });
function spawnObstacles() {
  obstacleGroup.children.forEach(m => { m.geometry.dispose(); m.children[0].geometry.dispose(); });
  obstacleGroup.clear();
  obstacles = makeObstacles(seed);
  for (const o of obstacles) {
    const geo = new THREE.BoxGeometry(2 * o.hw, 2 * o.hd, 2 * o.hh);
    const mesh = new THREE.Mesh(geo, obstacleMat);
    mesh.position.set(o.x, o.y, o.z);
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat));
    obstacleGroup.add(mesh);
  }
}

// ── copter model ──
const vanes = [null, null, null, null], VANE_SIGNS = [-1, 1, -1, 1];
let prop = null, state = makeState(0.2), ready = false;

loadCopter().then(model => {
  const holder = new THREE.Group();
  holder.rotation.x = Math.PI / 2;          // glTF is Y up, the world group is Z up
  holder.add(model);
  drone.add(holder);
  const white = new THREE.MeshStandardMaterial({ color: 0xf1f3f6, roughness: 0.55 });
  model.traverse(o => {
    if (o.isMesh && (!o.material.name || o.material.name === 'DefaultMaterial')) o.material = white;
  });
  for (let i = 0; i < 4; i++) {
    const v = model.getObjectByName(`Vane_${i + 1}`);
    if (v) vanes[i] = { node: v, base: v.quaternion.clone() };
  }
  const p = model.getObjectByName('prop');
  if (p) prop = { node: p, base: p.quaternion.clone(), angle: 0 };
  // lowest point of the airframe relative to its origin = resting height
  drone.updateMatrixWorld(true);
  const low = new THREE.Box3().setFromObject(holder).min.y - drone.getWorldPosition(new THREE.Vector3()).y;
  reset(Math.max(0.05, -low));
  ready = true;
  goBtn.disabled = false;
  goBtn.textContent = 'Click to fly';
}).catch(() => { goBtn.textContent = 'Model failed to load. Reload the page to retry.'; });

// ── flight modes ──
let mode = 'manual', route = [], targetZ = 1.6, heading = 0, status = '';

function reset(floor = state.floor) {
  state = makeState(floor);
  trail.length = 0;
  mode = 'manual';
  targetZ = floor;
  heading = 0;
  clearRoute();
  say('Manual');
}
function clearRoute() {
  route = [];
  markers.clear();
  setLine(routeLine, []);
}
function say(text) { status = text; $('h-status').textContent = text; }

function flyTo(goal) {
  if (!ready) return;
  const path = plan(state.pos, goal, footprints(obstacles, CRUISE));
  if (!path || !path.length) { say('No route to that point'); return; }
  clearRoute();
  route = path;
  mode = 'auto';
  targetZ = CRUISE;
  for (const w of path) {
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.position.set(w.x, w.y, CRUISE);
    markers.add(m);
  }
  say(`Autonomous · ${path.length} waypoint${path.length > 1 ? 's' : ''}`);
}

function randomMission() {
  const blocked = footprints(obstacles, CRUISE);
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, r = 5 + Math.random() * 5;
    const goal = { x: Math.cos(a) * r, y: Math.sin(a) * r };
    if (Math.hypot(goal.x - state.pos.x, goal.y - state.pos.y) < 4) continue;
    if (plan(state.pos, goal, blocked)) { flyTo(goal); return; }
  }
  say('No route found, try new obstacles');
}

// ── input ──
const held = new Set();
const KEYS = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right',
  KeyQ: 'yawl', ArrowLeft: 'yawl', KeyE: 'yawr', ArrowRight: 'yawr',
  Space: 'up', KeyX: 'up', ShiftLeft: 'down', ShiftRight: 'down',
};
let live = false;
const setLive = on => {
  live = on;
  box.classList.toggle('live', on);
  startLayer.hidden = on;
  if (!on) held.clear();
};
goBtn.addEventListener('click', () => { setLive(true); box.focus({ preventScroll: true }); });
box.addEventListener('pointerdown', () => { if (ready) { setLive(true); box.focus({ preventScroll: true }); } });
box.addEventListener('keydown', e => {
  if (e.code === 'Escape') { setLive(false); box.blur(); return; }
  const k = KEYS[e.code];
  if (!k || !live || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  held.add(k);
});
addEventListener('keyup', e => held.delete(KEYS[e.code]));
addEventListener('blur', () => held.clear());
box.addEventListener('focusout', e => { if (!box.contains(e.relatedTarget)) held.clear(); });
document.querySelectorAll('.touch button').forEach(b => {
  b.addEventListener('pointerdown', e => { e.preventDefault(); b.setPointerCapture(e.pointerId); held.add(b.dataset.k); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => held.delete(b.dataset.k));
});

let camYaw = 0, camPitch = 0.3, camDist = 1.9, drag = null;
canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  camYaw -= (e.clientX - drag[0]) * 0.006;
  camPitch = Math.max(-0.1, Math.min(1.45, camPitch + (e.clientY - drag[1]) * 0.005));
  drag = [e.clientX, e.clientY];
});
canvas.addEventListener('pointerup', () => drag = null);
canvas.addEventListener('pointercancel', () => drag = null);
canvas.addEventListener('wheel', e => {
  if (!live) return;                        // let the page scroll until the sim is in use
  e.preventDefault();
  camDist = Math.max(1.2, Math.min(9, camDist * Math.exp(e.deltaY * 0.001)));
}, { passive: false });

$('b-mission').addEventListener('click', () => { setLive(true); randomMission(); });
$('b-reset').addEventListener('click', () => reset());
$('b-obst').addEventListener('click', () => { seed = Math.floor(Math.random() * 1e4); spawnObstacles(); reset(); });

function gamepad() {
  const g = [...(navigator.getGamepads?.() || [])].find(Boolean);
  if (!g) return null;
  const dz = v => Math.abs(v) < 0.12 ? 0 : v;
  return {
    pitch: dz(g.axes[1] || 0), roll: -dz(g.axes[0] || 0), yaw: -dz(g.axes[2] || 0),
    lift: (g.buttons[7]?.value || 0) - (g.buttons[6]?.value || 0),
  };
}

function controls() {
  const assist = $('c-assist').checked;
  const has = k => held.has(k) ? 1 : 0;
  const pad = gamepad();
  const axes = {
    pitch: has('back') - has('fwd') || pad?.pitch || 0,
    roll: has('left') - has('right') || pad?.roll || 0,
    yaw: has('yawl') - has('yawr') || pad?.yaw || 0,
  };
  const lift = has('up') - has('down') || pad?.lift || 0;

  if (mode === 'auto' && (axes.pitch || axes.roll || axes.yaw || lift)) {
    mode = 'manual'; clearRoute(); say('Manual');
    targetZ = state.pos.z; heading = state.yaw;
  }
  if (mode === 'auto') {
    const w = route[0], dx = w.x - state.pos.x, dy = w.y - state.pos.y, d = Math.hypot(dx, dy);
    const last = route.length === 1;
    if (state.pos.z > CRUISE - 0.35 && d < (last ? 0.2 : 0.35) && (!last || Math.hypot(state.vel.x, state.vel.y) < 0.35)) {
      route.shift();
      if (!route.length) {
        mode = 'hover'; say('Mission complete · hovering'); clearRoute();
        return { vanes: steer(state, 0, 0, state.yaw), throttleFrac: holdAltitude(state, CRUISE) };
      }
      return controls();
    }
    if (d > 0.4) heading = Math.atan2(dy, dx);
    const climbing = state.pos.z < CRUISE - 0.35;
    const sp = climbing ? 0 : Math.min(1.5, (last ? 0.9 : 1.6) * d + (last ? 0 : 0.5));
    return { vanes: steer(state, sp * dx / (d || 1), sp * dy / (d || 1), heading), throttleFrac: holdAltitude(state, CRUISE) };
  }
  if (mode === 'hover') return { vanes: steer(state, 0, 0, state.yaw), throttleFrac: holdAltitude(state, CRUISE) };

  if (!assist) return { ...axes, throttle: lift > 0 };
  targetZ = Math.max(state.floor, Math.min(9, targetZ + lift * 1.8 * DT));
  if (Math.abs(targetZ - state.pos.z) > 1.2) targetZ = state.pos.z + Math.sign(targetZ - state.pos.z) * 1.2;
  const grounded = targetZ <= state.floor + 0.02 && lift <= 0;
  return { ...axes, throttleFrac: grounded ? 0 : holdAltitude(state, targetZ) };
}

// ── minimap ──
const map = $('map'), m2 = map.getContext('2d'), S = map.width / (2 * AREA);
const mx = x => (x + AREA) * S, my = y => (AREA - y) * S;
map.addEventListener('pointerdown', e => {
  e.stopPropagation();
  setLive(true);
  box.focus({ preventScroll: true });
  const r = map.getBoundingClientRect();
  flyTo({ x: (e.clientX - r.left) / r.width * 2 * AREA - AREA, y: AREA - (e.clientY - r.top) / r.height * 2 * AREA });
});
function drawMap() {
  m2.clearRect(0, 0, map.width, map.height);
  for (const o of obstacles) {
    const blocks = o.z - o.hh - 0.45 < CRUISE && o.z + o.hh + 0.45 > CRUISE;
    m2.fillStyle = blocks ? '#c9ced6' : 'rgba(201,206,214,.3)';   // faint = can be flown under
    m2.fillRect(mx(o.x - o.hw), my(o.y + o.hd), 2 * o.hw * S, 2 * o.hd * S);
  }
  const path = (pts, color) => {
    if (pts.length < 2) return;
    m2.strokeStyle = color; m2.lineWidth = 1.5; m2.beginPath();
    pts.forEach(([x, y], i) => i ? m2.lineTo(mx(x), my(y)) : m2.moveTo(mx(x), my(y)));
    m2.stroke();
  };
  path(trail, '#ff4d4d');
  path([[state.pos.x, state.pos.y], ...route.map(w => [w.x, w.y])], '#4ade80');
  m2.save();
  m2.translate(mx(state.pos.x), my(state.pos.y));
  m2.rotate(-state.yaw);
  m2.fillStyle = '#facc15';
  m2.beginPath(); m2.moveTo(8, 0); m2.lineTo(-5, 5); m2.lineTo(-5, -5); m2.closePath(); m2.fill();
  m2.restore();
}

// ── drawing ──
const qa = new THREE.Quaternion(), VANE_AXIS = new THREE.Vector3(0, 0, -1), PROP_AXIS = new THREE.Vector3(0, 1, 0);
const camPos = new THREE.Vector3(), camAim = new THREE.Vector3();
let camHeading = 0, frame = 0;

function draw() {
  const s = state, f = s.prop / P.PROP_MAX_SPEED;
  const shake = f * 0.004;
  drone.position.set(s.pos.x, s.pos.y, s.pos.z);
  drone.rotation.set(s.tiltX + (Math.random() - 0.5) * shake, s.tiltY + (Math.random() - 0.5) * shake, s.yaw);
  vanes.forEach((v, i) => v && v.node.quaternion.copy(v.base).multiply(qa.setFromAxisAngle(VANE_AXIS, VANE_SIGNS[i] * s.vanes[i])));
  if (prop) {
    prop.angle += s.prop * 8 * DT * Math.PI / 180;
    prop.node.quaternion.copy(prop.base).multiply(qa.setFromAxisAngle(PROP_AXIS, prop.angle));
  }
  wash.forEach((a, i) => {
    a.visible = f > 0.05;
    const v = s.vanes[i];
    a.setDirection(i % 2 ? new THREE.Vector3(0, -Math.sin(v), -Math.cos(v)) : new THREE.Vector3(Math.sin(v), 0, -Math.cos(v)));
    a.setLength(0.05 + 0.4 * f, 0.07, 0.045);
  });

  camHeading += Math.atan2(Math.sin(s.yaw - camHeading), Math.cos(s.yaw - camHeading)) * 0.06;
  const az = camHeading + camYaw, flat = Math.cos(camPitch) * camDist;
  const want = toView(s.pos.x - Math.cos(az) * flat, s.pos.y - Math.sin(az) * flat, s.pos.z + Math.sin(camPitch) * camDist);
  want.y = Math.max(0.12, want.y);
  camPos.lerp(want, drag ? 0.5 : 0.14);
  camAim.lerp(toView(s.pos.x, s.pos.y, s.pos.z + 0.1), 0.3);
  camera.position.copy(camPos);
  camera.lookAt(camAim);
  renderer.render(scene, camera);

  $('h-alt').textContent = (s.pos.z - s.floor).toFixed(2);
  $('h-hs').textContent = Math.hypot(s.vel.x, s.vel.y).toFixed(2);
  $('h-vs').textContent = (s.vel.z >= 0 ? '+' : '') + s.vel.z.toFixed(2);
  $('h-rpm').textContent = Math.round(f * P.RPM_MAX).toLocaleString('en-US');
  $('h-thr').style.height = `${f * 100}%`;
  $('h-thr-v').textContent = `${Math.round(f * 100)}%`;
  $('h-joy').style.transform = `translate(${-s.cmd.roll / P.MAX_RAD * 28}px, ${s.cmd.pitch / P.MAX_RAD * 28}px)`;
  drawMap();
}

function resize() {
  const w = box.clientWidth, h = box.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(box);

let visible = false, last = 0, acc = 0;
function loop(t) {
  if (!visible) return;
  acc += Math.min(0.1, (t - last) / 1000 || 0);   // fixed 60 Hz physics on any screen
  last = t;
  while (ready && acc >= DT) {
    step(state, controls(), obstacles);
    if (++frame % 2 === 0 && state.prop > 1) {
      trail.push([state.pos.x, state.pos.y, state.pos.z]);
      if (trail.length > 1800) trail.shift();
    }
    acc -= DT;
  }
  setLine(trailLine, trail);
  setLine(routeLine, route.length ? [[state.pos.x, state.pos.y, state.pos.z], ...route.map(w => [w.x, w.y, CRUISE])] : []);
  while (markers.children.length > route.length) markers.remove(markers.children[0]);
  draw();
  requestAnimationFrame(loop);
}
new IntersectionObserver(entries => {
  const was = visible;
  visible = entries[entries.length - 1].isIntersecting;
  if (visible && !was) { last = performance.now(); requestAnimationFrame(loop); }
  if (!visible) held.clear();
}).observe(box);

spawnObstacles();
resize();
