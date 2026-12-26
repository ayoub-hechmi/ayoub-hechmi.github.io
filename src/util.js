export const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 0 → 1 while a tall section scrolls past its pinned (sticky) content. */
export function pinned(section) {
  const r = section.getBoundingClientRect();
  return clamp(-r.top / Math.max(1, r.height - innerHeight));
}

/** Runs tick(time) every frame, only while the element is on screen. */
export function whileVisible(element, tick, margin = '0px') {
  let visible = false;
  const loop = t => { if (!visible) return; tick(t); requestAnimationFrame(loop); };
  new IntersectionObserver(entries => {
    const was = visible;
    visible = entries[entries.length - 1].isIntersecting;
    if (visible && !was) requestAnimationFrame(loop);
  }, { rootMargin: margin }).observe(element);
}
