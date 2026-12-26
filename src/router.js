// Navigation : une page à la fois, avec la carte qui se déplace d'un écran à l'autre.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

const read = () => window.location.pathname + window.location.search;
let path = read(), subs = new Set();
const scrolls = new Map();
history.scrollRestoration = 'manual';
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function show(next, y) {
  const apply = () => { path = next; flushSync(() => subs.forEach((f) => f())); window.scrollTo(0, y); };
  if (!document.startViewTransition || calm() || document.hidden) return apply();
  const t = document.startViewTransition(apply);
  t.ready.catch(() => {}); t.finished.catch(() => {});
}
export function go(next, { replace = false } = {}) {
  if (next === read()) return window.scrollTo({ top: 0, behavior: 'smooth' });
  scrolls.set(read(), window.scrollY);
  history[replace ? 'replaceState' : 'pushState'](null, '', next);
  show(next, 0);
}
/* Change l'adresse sans changer d'écran (onglets, filtres). */
export function mark(next) { history.replaceState(null, '', next); path = next; subs.forEach((f) => f()); }
window.addEventListener('popstate', () => { const next = read(); show(next, scrolls.get(next) || 0); });

export const usePath = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => path);
export const profilePath = (m) => `/joueur/${encodeURIComponent(m.name)}-${encodeURIComponent(m.tag)}`;
export function parseProfile(p) {
  const s = decodeURIComponent(p.replace(/^\/joueur\//, '')), i = s.lastIndexOf('-');
  return i > 0 ? { name: s.slice(0, i), tag: s.slice(i + 1) } : null;
}
export const link = (to) => ({ href: to, onClick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); go(to); } });
