// Blueprint drawing of the copter. The mouse steers its vanes; scrolling takes it apart.
import * as THREE from 'three';
import { loadCopter } from './assets.js';
import { calm, clamp, pinned, smooth, whileVisible } from './util.js';

const section = document.getElementById('top');
const canvas = document.getElementById('hero-canvas');
const svg = document.getElementById('hero-lines');
const labelBox = document.getElementById('hero-labels');
const title = document.getElementById('hero-title');
const captions = [...document.querySelectorAll('#hero-captions li')];
const cue = document.getElementById('scroll-cue');

const WHITE = 0xffffff, YELLOW = 0xffd23f, COBALT = 0x1b34c4;

// How far each part travels when exploded: [up, outwards] in metres.
const SPREAD = {
  Battery_support: [0.62, 0], Uupper_base: [0.44, 0], Brushless_motor_FPV: [0.27, 0], prop: [0.08, 0], prokladka: [0.08, 0],
  Vane_1: [-0.12, 0.2], Vane_2: [-0.12, 0.2], Vane_3: [-0.12, 0.2], Vane_4: [-0.12, 0.2],
  'servo_motor_(mg90s)_': [-0.34, 0], Base: [-0.52, 0],
};
// [node, label, side, scroll position at which it appears]
const LABELS = [
  ['prop', 'Propeller', 1, 0.20], ['Brushless_motor_FPV', 'Brushless motor · 2300 KV', 1, 0.25],
  ['Uupper_base', 'Upper deck', 1, 0.29], ['Battery_support', 'Battery mount', 1, 0.33],
  ['Vane_1', 'Control vanes ×4', 1, 0.45], ['servo_motor_(mg90s)_', 'MG90s servos', 1, 0.50],
  ['Base', 'Lower frame', 1, 0.55], ['Supports', 'Cage and legs', 1, 0.60],
];

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) { /* no WebGL: the title still reads fine */ }

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const rig = new THREE.Group();
  scene.add(rig);

  const parts = [];                                   // nodes that move
  const vanes = [];
  let prop = null, cage = null;
  const anchors = [];

  const labels = LABELS.map(([node, text, side, at]) => {
    const span = document.createElement('span');
    span.textContent = text;
    labelBox.appendChild(span);
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('r', 3.5);
    svg.append(line, dot);
    return { node, side, at, span, line, dot };
  });

  loadCopter().then(model => {
    const fill = color => new THREE.MeshBasicMaterial({ color, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const solid = fill(COBALT), accent = fill(YELLOW);
    const white = new THREE.LineBasicMaterial({ color: WHITE }), dark = new THREE.LineBasicMaterial({ color: 0x14141c });
    const meshes = [];
    model.traverse(o => o.isMesh && meshes.push(o));
    for (const mesh of meshes) {
      let p = mesh, highlight = false;
      while (p) { if (/^(Vane_|prop$)/.test(p.name)) highlight = true; p = p.parent; }
      mesh.material = highlight ? accent : solid;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 32), highlight ? dark : white));
    }
    const box = new THREE.Box3().setFromObject(model);
    model.position.y = -(box.min.y + box.max.y) / 2;
    rig.add(model);
    rig.updateMatrixWorld(true);

    const axis = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const [name, [up, out]] of Object.entries(SPREAD)) {
      const node = model.getObjectByName(name);
      if (!node) continue;
      const centre = new THREE.Box3().setFromObject(node).getCenter(new THREE.Vector3());
      axis.set(centre.x, 0, centre.z).normalize().multiplyScalar(out);
      const travel = new THREE.Vector3(axis.x, up, axis.z);
      parts.push({ node, travel, home: node.position.clone(), local: new THREE.Vector3() });
    }
    // express each travel in the parent's frame, minus whatever the parent already moves
    for (const part of parts) {
      const own = part.travel.clone();
      for (let p = part.node.parent; p && p !== model; p = p.parent) {
        const above = parts.find(x => x.node === p);
        if (above) { own.sub(above.travel); break; }
      }
      part.node.parent.getWorldQuaternion(q).invert();
      part.local.copy(own.applyQuaternion(q));
    }
    for (let i = 1; i <= 4; i++) {
      const node = model.getObjectByName(`Vane_${i}`);
      if (node) vanes.push({ node, base: node.quaternion.clone(), i });
    }
    const p = model.getObjectByName('prop');
    if (p) prop = { node: p, base: p.quaternion.clone(), angle: 0 };
    const c = model.getObjectByName('Supports');
    if (c) cage = { node: c, home: c.position.clone(), scale: c.scale.clone() };

    for (const label of labels) {
      const node = model.getObjectByName(label.node);
      if (!node) continue;
      const bounds = new THREE.Box3().setFromObject(node);
      const point = bounds.getCenter(new THREE.Vector3());
      if (label.node === 'Supports') point.set(bounds.max.x * 0.9, point.y * 0.6, 0);
      anchors.push({ label, node, local: node.worldToLocal(point) });
    }
  });

  const mouse = { x: 0, y: 0 }, eased = { x: 0, y: 0 };
  addEventListener('pointermove', e => {
    mouse.x = e.clientX / innerWidth * 2 - 1;
    mouse.y = e.clientY / innerHeight * 2 - 1;
  }, { passive: true });

  let width = 0, height = 0;
  const resize = () => {
    width = canvas.clientWidth; height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  };
  new ResizeObserver(resize).observe(canvas);

  const q = new THREE.Quaternion(), VANE_AXIS = new THREE.Vector3(0, 0, -1), UP = new THREE.Vector3(0, 1, 0);
  const world = new THREE.Vector3();
  let progress = 0, last = 0;

  whileVisible(section, time => {
    const dt = Math.min(0.05, (time - last) / 1000 || 0.016); last = time;
    progress += ((calm ? 0 : pinned(section)) - progress) * 0.14;
    const p = progress;
    eased.x += (mouse.x - eased.x) * 0.07; eased.y += (mouse.y - eased.y) * 0.07;
    const apart = smooth(0.08, 0.36, p) * (1 - smooth(0.80, 0.95, p));

    for (const part of parts) part.node.position.copy(part.home).addScaledVector(part.local, apart);
    if (cage) {                                        // struts fan outwards
      const s = 1 + 0.45 * apart;
      cage.node.scale.set(cage.scale.x * s, cage.scale.y, cage.scale.z * s);
      cage.node.position.set(cage.home.x * s, cage.home.y, cage.home.z * s);
    }
    for (const v of vanes) {                           // same mixing as the flight model
      const pair = v.i % 2 ? eased.y : eased.x, sign = v.i % 2 ? -1 : 1;
      v.node.quaternion.copy(v.base).multiply(q.setFromAxisAngle(VANE_AXIS, sign * pair * 0.49));
    }
    if (prop) {
      prop.angle += dt * (calm ? 0 : 2 + 30 * smooth(0.86, 1, p));
      prop.node.quaternion.copy(prop.base).multiply(q.setFromAxisAngle(UP, prop.angle));
    }

    rig.rotation.set(0, -0.6 + p * 4.2 + eased.x * 0.35, 0);
    const wide = width > 820;
    const tall = 2.35 + 1.8 * apart;
    const distance = tall * Math.max(1, 0.85 / camera.aspect);
    const elevation = 0.34 + eased.y * 0.18 - 0.14 * apart;
    camera.position.set(0, Math.sin(elevation) * distance, Math.cos(elevation) * distance);
    camera.lookAt(0, 0, 0);
    // keep the drawing clear of the title, then centre it for the exploded view
    const shiftX = wide ? -width * (0.2 - 0.09 * smooth(0.04, 0.2, p)) : width * 0.1 * smooth(0.04, 0.2, p);
    const shiftY = wide ? 0 : height * 0.17 * (1 - smooth(0.04, 0.2, p));
    camera.setViewOffset(width, height, shiftX, shiftY, width, height);
    renderer.render(scene, camera);

    title.style.opacity = 1 - smooth(0.02, 0.13, p);
    title.style.transform = `translateY(${-90 * smooth(0.02, 0.13, p)}px)`;
    cue.style.opacity = 1 - smooth(0.01, 0.06, p);
    const stage = p < 0.14 ? -1 : p < 0.42 ? 0 : p < 0.64 ? 1 : p < 0.82 ? 2 : 3;
    captions.forEach((li, i) => li.classList.toggle('on', i === stage));

    for (const { label, node, local } of anchors) {
      const shown = clamp((p - label.at) * 14) * (1 - smooth(0.74, 0.8, p));
      label.span.style.opacity = label.line.style.opacity = label.dot.style.opacity = shown;
      if (!shown) continue;
      node.updateWorldMatrix(true, false);
      world.copy(local).applyMatrix4(node.matrixWorld).project(camera);
      const x = (world.x + 1) / 2 * width, y = (1 - world.y) / 2 * height;
      const w = label.span.offsetWidth, edge = wide ? width * 0.16 : 8;
      const left = label.side < 0 ? edge : width - edge - w;
      const top = clamp(y, 74, height - (wide ? 40 : 150));
      label.span.style.left = `${left}px`;
      label.span.style.top = `${top}px`;
      const from = label.side < 0 ? left + w : left;
      label.line.setAttribute('d', `M${from} ${top} H${from - label.side * 24} L${x} ${y}`);
      label.dot.setAttribute('cx', x);
      label.dot.setAttribute('cy', y);
    }
  });
}
