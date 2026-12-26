// Illustrative 60-seat room: scrolling sweeps the scan across it.
import { calm, clamp, whileVisible } from './util.js';

const grid = document.getElementById('seats');
const line = document.getElementById('scanline');
const count = document.getElementById('present');
const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="5.2"/><path d="M2.5 23c0-5.8 4.3-8.6 9.5-8.6s9.5 2.8 9.5 8.6z"/></svg>';

const seats = Array.from({ length: 60 }, (_, i) => {
  const seat = document.createElement('button');
  seat.type = 'button';
  seat.className = 'seat';
  seat.tabIndex = -1;
  seat.dataset.id = `#${i + 1}`;
  seat.innerHTML = PERSON;
  grid.appendChild(seat);
  return seat;
});

let sweep = 0;
whileVisible(grid, () => {
  const r = grid.getBoundingClientRect();
  const target = calm ? 1 : clamp((innerHeight * 0.92 - r.top) / (innerHeight * 0.55));
  sweep += (target - sweep) * 0.1;
  line.style.left = `${sweep * 100}%`;
  line.style.opacity = sweep > 0.01 && sweep < 0.99 ? 1 : 0;
  let n = 0;
  seats.forEach((seat, i) => {
    const on = (i % 10 + 0.5) / 10 < sweep;
    seat.classList.toggle('on', on);
    n += on;
  });
  count.textContent = n;
});
