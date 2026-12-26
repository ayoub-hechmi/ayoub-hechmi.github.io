// Entry point: page-wide behaviour, then the interactive pieces.
import './hero.js';
import './sim.js';
import './hand.js';
import './attendance.js';
import './hall.js';
import './pendulum.js';
import { calm, clamp, pinned } from './util.js';

const $ = id => document.getElementById(id);

// ── email: works with or without a mail app. The address is assembled here so scrapers miss it.
const address = ['ayoub.hechmi', 'insat.ucar.tn'].join('@');
const subject = encodeURIComponent('Internship opportunity');
const mail = $('maildlg');
$('mail-addr').textContent = address;
$('mail-gmail').href = `https://mail.google.com/mail/?view=cm&fs=1&to=${address}&su=${subject}`;
$('mail-app').href = `mailto:${address}?subject=${subject}`;
document.querySelectorAll('[data-mail]').forEach(b => b.addEventListener('click', () => mail.showModal()));
$('mail-copy').addEventListener('click', async e => {
  const button = e.currentTarget;
  try {
    await navigator.clipboard.writeText(address);
    button.textContent = 'Copied ✓';
  } catch (err) {                                   // clipboard blocked: select it instead
    getSelection().selectAllChildren($('mail-addr'));
    button.textContent = 'Press Ctrl+C';
  }
  setTimeout(() => button.textContent = 'Copy address', 2500);
});
mail.addEventListener('click', e => { if (e.target === mail || e.target.classList.contains('x')) mail.close(); });

// ── tabs and lightbox
const tabs = [...document.querySelectorAll('[data-tab]')];
tabs.forEach(tab => tab.addEventListener('click', () => tabs.forEach(t => {
  t.setAttribute('aria-selected', t === tab);
  $(t.dataset.tab).hidden = t !== tab;
})));
const box = $('lightbox');
document.querySelectorAll('.shots img, .hall-shots img, .track img').forEach(img => img.addEventListener('click', () => {
  box.querySelector('img').src = img.src;
  box.querySelector('img').alt = img.alt;
  box.showModal();
}));
box.addEventListener('click', () => box.close());

// ── clay / final render wipe: follows the mouse, drags on touch, arrows on a keyboard
document.querySelectorAll('.wipe').forEach(wipe => {
  const slider = wipe.querySelector('input');
  const show = () => wipe.style.setProperty('--x', `${slider.value}%`);
  slider.addEventListener('input', show);
  slider.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const r = wipe.getBoundingClientRect();
    slider.value = clamp((e.clientX - r.left) / r.width) * 100;
    show();
  });
});

// ── the teaser has sound, so it never starts by itself and stops once scrolled away
const sound = new IntersectionObserver(entries => entries.forEach(e => { if (!e.isIntersecting) e.target.pause(); }));
document.querySelectorAll('video:not([data-auto])').forEach(v => sound.observe(v));

// ── videos play only while on screen
if (!calm) {
  const videos = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting) e.target.play().catch(() => {});
    else e.target.pause();
  }), { threshold: 0.5 });
  document.querySelectorAll('video[data-auto]').forEach(v => videos.observe(v));
}

// ── reveal on scroll, numbers count up
document.documentElement.classList.add('js');
const counters = [...document.querySelectorAll('[data-count]')];
const reveal = new IntersectionObserver(entries => entries.forEach(e => {
  if (!e.isIntersecting) return;
  e.target.classList.add('in');
  reveal.unobserve(e.target);
}), { rootMargin: '0px 0px -8% 0px' });
document.querySelectorAll('[data-reveal]').forEach(el => reveal.observe(el));

const count = new IntersectionObserver(entries => entries.forEach(e => {
  if (!e.isIntersecting) return;
  count.unobserve(e.target);
  if (calm) return;
  const el = e.target, end = +el.dataset.count, start = performance.now();
  const tick = now => {
    const t = clamp((now - start) / 900);
    el.textContent = `${el.dataset.pre || ''}${Math.round(end * t)}${el.dataset.suf || ''}`;
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}), { threshold: 0.8 });
counters.forEach(el => count.observe(el));

// ── scroll-linked: nav colour, flow diagrams, sideways gallery
const nav = $('nav'), scrub = document.querySelector('#art .scrub'), track = $('track');
const sections = [...document.querySelectorAll('[data-nav]')];
const flows = [...document.querySelectorAll('[data-flow]')];
let travel = 0, queued = false;

function onScroll() {
  queued = false;
  const under = sections.findLast(s => s.getBoundingClientRect().top <= 40) || sections[0];
  const [bg, fg] = under.dataset.nav.split(',');
  nav.style.setProperty('--nav-bg', bg);
  nav.style.setProperty('--nav-fg', fg);
  for (const flow of flows) {
    const p = clamp((innerHeight * 0.92 - flow.getBoundingClientRect().top) / (innerHeight * 0.45));
    flow.style.setProperty('--p', p);
    [...flow.children].forEach((step, i) => step.classList.toggle('on', p > i / flow.children.length + 0.02));
  }
  if (!calm) track.style.transform = `translateX(${-pinned(scrub) * travel}px)`;
}
function measure() {
  if (!calm) {
    travel = Math.max(0, track.scrollWidth - document.documentElement.clientWidth);
    scrub.style.height = `calc(100vh + ${travel}px)`;
  }
  onScroll();
}
const queue = () => { if (!queued) { queued = true; requestAnimationFrame(onScroll); } };
addEventListener('scroll', queue, { passive: true });
addEventListener('resize', measure);
addEventListener('load', measure);
track.querySelectorAll('img').forEach(img => img.addEventListener('load', measure));
measure();

// ── gallery pieces lean towards the pointer
track.querySelectorAll('figure').forEach(figure => {
  figure.addEventListener('pointermove', e => {
    if (calm || e.pointerType === 'touch') return;
    const r = figure.getBoundingClientRect();
    figure.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 16}deg`);
    figure.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 16}deg`);
  });
  figure.addEventListener('pointerleave', () => { figure.style.removeProperty('--rx'); figure.style.removeProperty('--ry'); });
});
