// Flight model ported from singlecopter_simulation.py (Blender, bpy).
// Coordinates are Blender's: Z up, +X is the copter's nose. No rendering here,
// so it can be tested with plain Node.

export const DT = 1 / 60;
export const P = {
  MAX_RAD: 28 * Math.PI / 180, TILT_STEP: 200 * Math.PI / 180 * DT, RET_STEP: 150 * Math.PI / 180 * DT,
  TILT_FACTOR: 0.025, TILT_MAX: 18 * Math.PI / 180, TILT_SMOOTH: 10, YAW_DEG: 22,
  PROP_MAX_SPEED: 720, PROP_ACCEL: 1500, PROP_DECEL: 120, AP_ACCEL: 1500, AP_DECEL: 400,
  RPM_MAX: 2300 * 12,
  MASS: 0.42, GRAVITY: 9.81, THRUST_MAX: 15,
  RESTITUTION_BASE: 0.12, RESTITUTION_SPEED: 0.07, RESTITUTION_MAX: 0.50,
  VANE_COEFF: 2 * 1.225 * 3.14159 * 0.15 ** 2,
  DRAG_LIN: 0.15, DRAG_QUAD: 0.037, GE_GAIN: 0.25, GE_HEIGHT_SCALE: 0.30,
  PROP_TORQUE_K: 0.004, YAW_INERTIA: 0.024, YAW_DRAG_K: 0.50,
  AUTOROT_GAIN: 20, AUTOROT_MAX_FR: 0.25, VANE_ARM: 0.13,
  OBSTACLE_COUNT: 14, OBSTACLE_CLEAR_ZONE: 2, OBSTACLE_SPAWN_RANGE: 10,
  DRONE_RADIUS: 0.26, OBSTACLE_RESTITUTION: 0.20,
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function rng(seed) {                       // mulberry32: repeatable layouts
  return () => {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeObstacles(seed) {
  const r = rng(seed), u = (a, b) => a + (b - a) * r(), out = [];
  for (let tries = 0; out.length < P.OBSTACLE_COUNT && tries < 400; tries++) {
    const hw = u(0.25, 0.80), hd = u(0.25, 0.80), hh = u(1, 4), elev = u(0, 4);
    const ang = u(0, 2 * Math.PI), rad = u(P.OBSTACLE_CLEAR_ZONE + Math.max(hw, hd), P.OBSTACLE_SPAWN_RANGE);
    const x = Math.cos(ang) * rad, y = Math.sin(ang) * rad, z = elev + hh;
    if (out.every(o => Math.abs(x - o.x) > hw + o.hw + 0.30 || Math.abs(y - o.y) > hd + o.hd + 0.30))
      out.push({ x, y, z, hw, hd, hh });
  }
  return out;
}

export function makeState(floor) {
  return {
    floor, pos: { x: 0, y: 0, z: floor }, vel: { x: 0, y: 0, z: 0 },
    yaw: 0, yawVel: 0, tiltX: 0, tiltY: 0, prop: 0, thrust: 0,
    cmd: { pitch: 0, roll: 0, yaw: 0 }, vanes: [0, 0, 0, 0],
  };
}

const groundEffect = s => 1 + P.GE_GAIN * Math.exp(-Math.max(0, s.pos.z - s.floor) / P.GE_HEIGHT_SCALE);

// Sideways force available from the vanes (same expression as the Blender script).
function lateralForce(s) {
  const T = P.THRUST_MAX * (s.prop / P.PROP_MAX_SPEED) ** 2 * groundEffect(s);
  const vInd = T > 0 ? Math.sqrt(T / P.VANE_COEFF) : 0;
  const vDesc = Math.max(0, -s.vel.z);
  return P.VANE_COEFF * (vInd * 2 + vDesc * 2);
}

// Pilot input -> vane angles and prop speed target.
//  input = { pitch, roll, yaw in [-1,1], throttle: bool } for raw/manual flight,
//  or { vanes: [ap, ar, ay] } / throttleFrac for assisted and autonomous flight.
function actuate(s, input) {
  if (input.vanes) {
    const [ap, ar, ay] = input.vanes;
    s.cmd.pitch = ap; s.cmd.roll = ar; s.cmd.yaw = ay;
  } else {
    const integrate = (c, axis, max) => Math.abs(axis) > 0.01
      ? clamp(c + axis * P.TILT_STEP, -max, max)
      : c - Math.sign(c) * Math.min(Math.abs(c), P.RET_STEP);
    s.cmd.pitch = integrate(s.cmd.pitch, input.pitch, P.MAX_RAD);
    s.cmd.roll = integrate(s.cmd.roll, input.roll, P.MAX_RAD);
    s.cmd.yaw = integrate(s.cmd.yaw, input.yaw, P.YAW_DEG * Math.PI / 180);
  }
  const { pitch: ap, roll: ar, yaw: ay } = s.cmd;
  s.vanes = [ap + ay, ar + ay, ap - ay, ar - ay];

  if (input.throttleFrac !== undefined) {
    const target = clamp(input.throttleFrac, 0, 1) * P.PROP_MAX_SPEED;
    s.prop = s.prop < target ? Math.min(target, s.prop + P.AP_ACCEL * DT)
                             : Math.max(target, s.prop - P.AP_DECEL * DT);
  } else if (input.throttle) {
    s.prop = Math.min(P.PROP_MAX_SPEED, s.prop + P.PROP_ACCEL * DT);
  } else {                                 // autorotation while falling
    const auto = Math.min(P.PROP_MAX_SPEED * P.AUTOROT_MAX_FR, Math.max(0, -s.vel.z) * P.AUTOROT_GAIN);
    s.prop = s.prop < auto ? Math.min(auto, s.prop + P.PROP_ACCEL * 0.25 * DT)
                           : Math.max(0, s.prop - P.PROP_DECEL * DT);
  }
}

function collideBoxes(s, obstacles) {
  const p = s.pos, v = s.vel, R = P.DRONE_RADIUS;
  for (const o of obstacles) {
    const dx = p.x - clamp(p.x, o.x - o.hw, o.x + o.hw);
    const dy = p.y - clamp(p.y, o.y - o.hd, o.y + o.hd);
    const dz = p.z - clamp(p.z, o.z - o.hh, o.z + o.hh);
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= R * R || d2 < 1e-9) continue;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, pen = R - d;
    p.x += nx * pen; p.y += ny * pen; p.z += nz * pen;
    const vn = v.x * nx + v.y * ny + v.z * nz;
    if (vn < 0) {
      v.x -= (1 + P.OBSTACLE_RESTITUTION) * vn * nx;
      v.y -= (1 + P.OBSTACLE_RESTITUTION) * vn * ny;
      v.z -= (1 + P.OBSTACLE_RESTITUTION) * vn * nz;
      v.x *= 0.82; v.y *= 0.82;
    }
  }
}

export function step(s, input, obstacles) {
  actuate(s, input);
  const [a1, a2, a3, a4] = s.vanes;
  const ap = 0.5 * (a1 + a3), ar = 0.5 * (a2 + a4);
  const T = P.THRUST_MAX * (s.prop / P.PROP_MAX_SPEED) ** 2 * groundEffect(s);
  s.thrust = T;
  const F = lateralForce(s);

  const fxb = -F * (Math.sin(a1) + Math.sin(a3)) * 0.5;
  const fyb = F * (Math.sin(a2) + Math.sin(a4)) * 0.5;
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), v = s.vel;
  let fx = fxb * c - fyb * n, fy = fxb * n + fyb * c;
  let fz = T * Math.cos(ap) * Math.cos(ar) - P.MASS * P.GRAVITY;
  fx -= (P.DRAG_LIN + P.DRAG_QUAD * Math.abs(v.x)) * v.x;
  fy -= (P.DRAG_LIN + P.DRAG_QUAD * Math.abs(v.y)) * v.y;
  fz -= (P.DRAG_LIN + P.DRAG_QUAD * Math.abs(v.z)) * v.z;

  v.x += fx / P.MASS * DT; v.y += fy / P.MASS * DT; v.z += fz / P.MASS * DT;   // semi-implicit Euler
  s.pos.x += v.x * DT; s.pos.y += v.y * DT; s.pos.z += v.z * DT;

  const qReact = -P.PROP_TORQUE_K * T;
  const qVane = P.VANE_ARM * F * ((Math.sin(a1) - Math.sin(a3)) + (Math.sin(a2) - Math.sin(a4)));
  s.yawVel += (qReact + qVane - P.YAW_DRAG_K * s.yawVel) / P.YAW_INERTIA * DT;
  s.yaw += s.yawVel * DT;

  if (s.pos.z <= s.floor) {
    s.pos.z = s.floor;
    if (v.z < 0) {
      const hit = -v.z;
      v.z = hit * Math.min(P.RESTITUTION_MAX, P.RESTITUTION_BASE + hit * P.RESTITUTION_SPEED);
    }
    v.x *= 0.82; v.y *= 0.82; s.yawVel = 0;
  }
  collideBoxes(s, obstacles);

  // visual lean into the direction of travel
  let tx = 0, ty = 0;
  if (Math.hypot(v.x, v.y) > 0.08) {
    const vxb = v.x * Math.cos(s.yaw) + v.y * Math.sin(s.yaw);
    const vyb = -v.x * Math.sin(s.yaw) + v.y * Math.cos(s.yaw);
    tx = clamp(-vyb * P.TILT_FACTOR, -P.TILT_MAX, P.TILT_MAX);
    ty = clamp(vxb * P.TILT_FACTOR, -P.TILT_MAX, P.TILT_MAX);
  }
  const k = Math.min(1, P.TILT_SMOOTH * DT);
  s.tiltX += (tx - s.tiltX) * k; s.tiltY += (ty - s.tiltY) * k;
}

// ── controllers ────────────────────────────────────────────────────────────

/** Throttle fraction that holds (or moves to) altitude zT. */
export function holdAltitude(s, zT) {
  const acc = clamp(5 * (zT - s.pos.z), -3, 4) - 3.2 * s.vel.z;
  const lean = Math.cos(s.cmd.pitch) * Math.cos(s.cmd.roll);
  const thrust = P.MASS * (P.GRAVITY + acc) / Math.max(0.5, lean) + P.DRAG_LIN * s.vel.z;
  return Math.sqrt(clamp(thrust / (P.THRUST_MAX * groundEffect(s)), 0, 1));
}

/** Vane angles [pitch, roll, yaw] that steer towards a world velocity and heading. */
export function steer(s, vx, vy, heading) {
  const F = Math.max(1.2, lateralForce(s));
  const need = (want, have) => P.MASS * 2.6 * (want - have) + (P.DRAG_LIN + P.DRAG_QUAD * Math.abs(have)) * have;
  const fx = need(vx, s.vel.x), fy = need(vy, s.vel.y);
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
  const fxb = fx * c + fy * n, fyb = -fx * n + fy * c;
  const lim = Math.sin(P.MAX_RAD);
  const ap = Math.asin(clamp(-fxb / F, -lim, lim));
  const ar = Math.asin(clamp(fyb / F, -lim, lim));
  const err = Math.atan2(Math.sin(heading - s.yaw), Math.cos(heading - s.yaw));
  const torque = P.YAW_INERTIA * (8 * err - 3 * s.yawVel) + P.YAW_DRAG_K * s.yawVel + P.PROP_TORQUE_K * s.thrust;
  const ay = Math.asin(clamp(torque / (4 * P.VANE_ARM * F), -0.37, 0.37));
  return [ap, ar, ay];
}
