// Cart-and-pole model with a real LQR (Riccati iteration) and a tilt-only PID. No DOM.
export const M = 0.5, m = 0.3, L = 0.3, G = 9.81, FMAX = 14, H = 0.005;

const mul = (a, b) => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const T = a => a[0].map((_, j) => a.map(r => r[j]));

export function lqrGain(q = [3, 1, 10, 1], R = 0.1) {
  const A = [[1, H, 0, 0], [0, 1, -m * G / M * H, 0], [0, 0, 1, H], [0, 0, (M + m) * G / (M * L) * H, 1]];
  const B = [[0], [H / M], [0], [-H / (M * L)]];
  const Q = q.map((v, i) => q.map((_, j) => i === j ? v * H : 0));
  let P = Q, K;
  for (let it = 0; it < 6000; it++) {
    const AtP = mul(T(A), P), BtP = mul(T(B), P);
    const s = R * H + mul(BtP, B)[0][0];
    K = [mul(BtP, A)[0].map(v => v / s)];
    const AtPBK = mul(mul(AtP, B), K), AtPA = mul(AtP, A);
    P = Q.map((r, i) => r.map((v, j) => v + AtPA[i][j] - AtPBK[i][j]));
  }
  return K[0];
}

export const makePole = () => ({ x: 0, v: 0, th: 0.12, w: 0, integral: 0 });

export function control(s, mode, K) {
  if (mode === 'off' || Math.abs(s.th) > 1.1) return 0;
  const u = mode === 'lqr'
    ? -(K[0] * s.x + K[1] * s.v + K[2] * s.th + K[3] * s.w)
    : 28 * s.th + 12 * s.integral + 3.5 * s.w;
  return Math.max(-FMAX, Math.min(FMAX, u));
}

export function stepPole(s, mode, K) {
  const u = control(s, mode, K);
  s.integral = mode === 'pid' ? Math.max(-0.5, Math.min(0.5, s.integral + s.th * H)) : 0;
  const sin = Math.sin(s.th), cos = Math.cos(s.th);
  const temp = (u + m * L * s.w * s.w * sin) / (M + m);
  const alpha = (G * sin - cos * temp) / (L * (1 - m * cos * cos / (M + m))) - 0.08 * s.w;
  const acc = temp - m * L * alpha * cos / (M + m) - 0.25 * s.v;
  s.w += alpha * H; s.th += s.w * H;
  s.v += acc * H; s.x += s.v * H;
  if (Math.abs(s.th) > 1.5) { s.th = Math.sign(s.th) * 1.5; s.w = 0; s.v *= 0.98; }   // resting on its side
  return u;
}
