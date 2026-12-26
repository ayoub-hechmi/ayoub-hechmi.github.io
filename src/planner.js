// Theta*: A* on a grid, but a node may keep its grand-parent as parent when the
// straight line between them is clear, which gives short any-angle routes.

export const AREA = 12;          // map spans [-AREA, AREA] metres
const RES = 0.25, N = Math.round(2 * AREA / RES) + 1;
const MARGIN = 0.48;             // copter radius + clearance

/** Footprints of the obstacles that block flight at altitude z. */
export function footprints(obstacles, z) {
  return obstacles
    .filter(o => o.z - o.hh - 0.45 < z && o.z + o.hh + 0.45 > z)
    .map(o => ({ x0: o.x - o.hw - MARGIN, x1: o.x + o.hw + MARGIN, y0: o.y - o.hd - MARGIN, y1: o.y + o.hd + MARGIN }));
}

const inside = (rects, x, y) => rects.some(r => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);

function lineClear(rects, ax, ay, bx, by) {     // slab test against every footprint
  const dx = bx - ax, dy = by - ay;
  return !rects.some(r => {
    let t0 = 0, t1 = 1;
    for (const [p, d, lo, hi] of [[ax, dx, r.x0, r.x1], [ay, dy, r.y0, r.y1]]) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
      let a = (lo - p) / d, b = (hi - p) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 >= t1) return false;
    }
    return true;
  });
}

/** Returns waypoints [{x,y}, ...] from start to goal (start excluded), or null. */
export function plan(start, goal, rects) {
  const cell = v => Math.max(0, Math.min(N - 1, Math.round((v + AREA) / RES)));
  const pos = k => ({ x: (k % N) * RES - AREA, y: Math.floor(k / N) * RES - AREA });
  if (inside(rects, goal.x, goal.y)) return null;
  const s = cell(start.y) * N + cell(start.x), t = cell(goal.y) * N + cell(goal.x);
  const g = new Float64Array(N * N).fill(Infinity), parent = new Int32Array(N * N).fill(-1);
  const closed = new Uint8Array(N * N), open = [];
  const h = k => Math.hypot(pos(k).x - goal.x, pos(k).y - goal.y);
  const push = (f, k) => {                       // binary heap
    open.push([f, k]);
    for (let i = open.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (open[p][0] <= open[i][0]) break;
      [open[p], open[i]] = [open[i], open[p]]; i = p;
    }
  };
  const pop = () => {
    const top = open[0], last = open.pop();
    if (open.length) {
      open[0] = last;
      for (let i = 0; ;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < open.length && open[c][0] < open[m][0]) m = c;
        if (m === i) break;
        [open[m], open[i]] = [open[i], open[m]]; i = m;
      }
    }
    return top[1];
  };
  g[s] = 0; parent[s] = s; push(h(s), s);
  while (open.length) {
    const k = pop();
    if (closed[k]) continue;
    closed[k] = 1;
    if (k === t) {
      const path = [];
      for (let c = t; c !== s; c = parent[c]) path.unshift(pos(c));
      if (path.length) path[path.length - 1] = { x: goal.x, y: goal.y };
      return path;
    }
    const ix = k % N, iy = Math.floor(k / N), here = pos(k), par = pos(parent[k]);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = ix + dx, y = iy + dy;
      if ((!dx && !dy) || x < 0 || y < 0 || x >= N || y >= N) continue;
      const m = y * N + x, q = pos(m);
      if (closed[m] || inside(rects, q.x, q.y) || !lineClear(rects, here.x, here.y, q.x, q.y)) continue;
      let from = k, base = here;
      if (lineClear(rects, par.x, par.y, q.x, q.y)) { from = parent[k]; base = par; }
      const cost = g[from] + Math.hypot(q.x - base.x, q.y - base.y);
      if (cost < g[m]) { g[m] = cost; parent[m] = from; push(cost + h(m), m); }
    }
  }
  return null;
}
