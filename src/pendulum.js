// Draws the cart-pole and lets the pointer flick it.
import { H, lqrGain, makePole, stepPole } from './cartpole.js';
import { whileVisible } from './util.js';

const canvas = document.getElementById('pendulum');
const ctx = canvas.getContext('2d');
const info = document.getElementById('pend-info');
const buttons = [...document.querySelectorAll('[data-ctrl]')];
const SCALE = 420, FLOOR = canvas.height - 60, POLE = 0.5 * SCALE;
const TEXT = {
  lqr: 'full state feedback: stays upright and comes home',
  pid: 'stays upright, but nothing tells the cart where to stop',
  off: 'gravity wins',
};
let K, mode = 'lqr', s = makePole(), lastX = null, acc = 0, last = 0, fallen = 0;

const set = next => {
  mode = next;
  buttons.forEach(b => {
    const on = b.dataset.ctrl === next;
    b.setAttribute('aria-pressed', on);
    b.classList.toggle('solid', on);
  });
  info.textContent = TEXT[next];
  if (Math.abs(s.th) > 0.9 || next !== 'off') s = makePole();
  if (next === 'off') s.th = 0.05;
};
buttons.forEach(b => b.addEventListener('click', () => set(b.dataset.ctrl)));

canvas.addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width * canvas.width, y = (e.clientY - r.top) / r.height * canvas.height;
  const cart = cartX(), near = y < FLOOR && Math.abs(x - cart) < POLE + 30;
  if (near && lastX !== null) {
    const height = FLOOR - 34 - y;
    const poleAt = cart + Math.tan(s.th) * height;
    if (height > 0 && height < POLE && (lastX - poleAt) * (x - poleAt) < 0) {   // the pointer crossed the pole
      s.w += Math.max(-4.5, Math.min(4.5, (x - lastX) * 0.09));
      fallen = 0;
    }
  }
  lastX = x;
});
canvas.addEventListener('pointerleave', () => lastX = null);

const span = canvas.width + 120;
const cartX = () => ((canvas.width / 2 + s.x * SCALE + 60) % span + span) % span - 60;   // wraps around

function draw(u) {
  const w = canvas.width, x = cartX(), top = FLOOR - 34;
  ctx.clearRect(0, 0, w, canvas.height);
  ctx.strokeStyle = ctx.fillStyle = '#111114';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(0, FLOOR + 16); ctx.lineTo(w, FLOOR + 16); ctx.stroke();
  ctx.setLineDash([4, 10]);                                    // home position
  ctx.beginPath(); ctx.moveTo(w / 2, 20); ctx.lineTo(w / 2, FLOOR + 16); ctx.lineWidth = 1; ctx.stroke();
  ctx.setLineDash([]);
  const tx = x + Math.sin(s.th) * POLE, ty = top - Math.cos(s.th) * POLE;
  ctx.lineWidth = 12; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.fillStyle = '#e2482d';
  ctx.beginPath(); ctx.arc(tx, ty, 24, 0, 7); ctx.fill();
  ctx.fillStyle = '#1b34c4';
  ctx.fillRect(x - 60, top - 6, 120, 30);
  ctx.fillStyle = '#111114';
  for (const d of [-36, 36]) {
    ctx.beginPath(); ctx.arc(x + d, FLOOR, 16, 0, 7); ctx.fill();
  }
  ctx.lineWidth = 7; ctx.strokeStyle = '#17793d';             // motor effort
  ctx.beginPath(); ctx.moveTo(x, FLOOR + 36); ctx.lineTo(x + u * 9, FLOOR + 36); ctx.stroke();
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#111114';
  ctx.fillText(`tilt ${(s.th * 57.3).toFixed(1)}°   offset ${s.x.toFixed(2)} m`, 20, 34);
}

set('lqr');
whileVisible(canvas, time => {
  K ||= lqrGain();
  acc += Math.min(0.05, (time - last) / 1000 || 0);
  last = time;
  let u = 0;
  for (; acc >= H; acc -= H) u = stepPole(s, mode, K);
  if (Math.abs(s.th) > 1.3 && mode !== 'off') {                // stand it back up
    fallen += 1;
    if (fallen > 100) { s = makePole(); fallen = 0; }
  }
  draw(u);
});
