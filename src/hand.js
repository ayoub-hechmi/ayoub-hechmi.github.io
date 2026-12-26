// The hand render as an image sequence that scrolling (or dragging) plays, plus a toy EMG trace.
import { calm, clamp, pinned, whileVisible } from './util.js';

const section = document.getElementById('hand');
const canvas = document.getElementById('hand-canvas');
const ctx = canvas.getContext('2d');
const steps = [...document.querySelectorAll('#hand-steps li')];
const COUNT = 72;
let frames = null, shown = -1, offset = 0, drag = null;

function load() {
  frames = Array.from({ length: COUNT }, (_, i) => {
    const img = new Image();
    img.src = `assets/img/hand/${String(i).padStart(2, '0')}.jpg`;
    img.onload = () => { shown = -1; };
    return img;
  });
}

canvas.addEventListener('pointerdown', e => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (drag === null) return;
  offset += (e.clientX - drag) / canvas.clientWidth * 0.8;
  drag = e.clientX;
});
for (const ev of ['pointerup', 'pointercancel']) canvas.addEventListener(ev, () => drag = null);

whileVisible(section, () => {
  if (!frames) load();
  const p = calm ? 0.45 : pinned(section.querySelector('.scrub'));
  const i = Math.round(clamp(p + offset) * (COUNT - 1));
  if (i !== shown && frames[i].complete && frames[i].naturalWidth) {
    ctx.drawImage(frames[i], 0, 0, canvas.width, canvas.height);
    shown = i;
  }
  const step = Math.min(3, Math.floor(p * 4));
  steps.forEach((li, k) => li.classList.toggle('on', k <= step));
}, '800px');

// ── muscle trace: pointer movement becomes "activity" ──
const emg = document.getElementById('emg');
const e2 = emg.getContext('2d');
const samples = new Array(350).fill(0);
let effort = 0, previous = null;
emg.addEventListener('pointermove', e => {
  if (previous) effort = Math.min(1, effort + Math.hypot(e.clientX - previous.x, e.clientY - previous.y) / 90);
  previous = { x: e.clientX, y: e.clientY };
});
emg.addEventListener('pointerleave', () => previous = null);

let beat = 0;
whileVisible(emg, () => {
  beat++;
  const idle = beat % 240 < 40 ? 0.35 : 0.05;       // a small twitch now and then
  const level = Math.max(effort, calm ? 0.05 : idle);
  for (let k = 0; k < 3; k++) { samples.shift(); samples.push((Math.random() - 0.5) * 2 * level); }
  effort *= 0.93;
  const w = emg.width, h = emg.height;
  e2.clearRect(0, 0, w, h);
  e2.strokeStyle = level > 0.55 ? '#e2482d' : '#59d68a';
  e2.lineWidth = 2;
  e2.beginPath();
  samples.forEach((v, i) => {
    const x = i / (samples.length - 1) * w, y = h / 2 + v * h * 0.44;
    i ? e2.lineTo(x, y) : e2.moveTo(x, y);
  });
  e2.stroke();
  e2.fillStyle = '#fff';
  e2.font = '600 20px "IBM Plex Mono", monospace';
  e2.fillText(level > 0.55 ? 'FIST' : level > 0.22 ? 'PINCH' : 'RELAXED', 16, 30);
});
