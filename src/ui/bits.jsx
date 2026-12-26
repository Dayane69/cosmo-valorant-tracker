import { useEffect, useRef, useState } from 'react';
import { tierOf } from '../core/score.js';
import { AGENTS, WEAPONS, MAPS, tierIconFor, tierFr } from '../core/assets.js';
import { rrBonusLabel } from '../core/match.js';
import { relTime, signed } from '../core/util.js';

export const cx = (...a) => a.filter(Boolean).join(' ');
export const pct = (v) => (v == null || Number.isNaN(v) ? '—' : Math.round(v) + ' %');
export const dec = (v, d = 2) => (v == null || Number.isNaN(v) ? '—' : Number(v).toFixed(d).replace('.', ','));
export const int = (v) => (v == null || Number.isNaN(v) ? '—' : String(Math.round(v)));
export const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
export const minus = (v) => String(signed(v)).replace('-', '−');

/* L'indice COSMO. La lettre du palier donne la couleur. */
export function Score({ v, big, onClick }) {
  if (v == null) return <span className="score none">—</span>;
  const t = tierOf(v), C = onClick ? 'button' : 'span';
  return <C className={cx('score', 't' + t.t, big && 'big')} title={t.label} onClick={onClick} {...(onClick ? { type: 'button' } : {})}>{Math.round(v)}</C>;
}
export function RR({ rr, unit = false }) {
  if (!rr || rr.change == null) return <span className="rr none">—</span>;
  return <span className={cx('rr', rr.change > 0 ? 'up' : rr.change < 0 ? 'dn' : '')}>{minus(rr.change)}{unit && ' RR'}{rr.bonus ? <sup title={rrBonusLabel(rr.bonus, rr.promo)}>{minus(rr.bonus)}</sup> : null}</span>;
}
export const Net = ({ v, unit = ' RR', d = 0 }) => (v == null ? <span className="rr none">—</span> : <span className={cx('rr', v > 0 ? 'up' : v < 0 ? 'dn' : '')}>{v > 0 ? '+' : v < 0 ? '−' : ''}{d ? dec(Math.abs(v), d) : Math.abs(Math.round(v))}{unit}</span>);
export function Rank({ id, name, size = 26, text = false }) {
  const icon = tierIconFor(id, name);
  return <span className="rank" title={tierFr(name)}>{icon && <img src={icon} width={size} height={size} alt={text ? '' : tierFr(name)} loading="lazy" />}{text && tierFr(name)}</span>;
}
export function Agent({ name, size = 34 }) {
  const a = AGENTS[String(name || '').toLowerCase()];
  return <span className="agent" style={{ width: size, height: size }} title={name}>{a ? <img src={a.icon} alt={name} loading="lazy" /> : String(name || '?').slice(0, 2)}</span>;
}
export function Weapon({ name }) {
  const w = WEAPONS[String(name || '').toLowerCase()];
  return w ? <img className="weapon" src={w} alt={name} title={name} loading="lazy" /> : <span className="weapon">{name || '—'}</span>;
}
export const mapBg = (map) => { const u = MAPS[String(map || '').toLowerCase()]; return u ? { '--map': `url(${u})` } : undefined; };

export function Tabs({ value, onChange, items, small }) {
  return <div className={cx('tabs', small && 'small')} role="tablist">{items.map(([k, label]) => (
    <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{label}</button>))}</div>;
}
export function Select({ value, onChange, items, label }) {
  return <label className="select"><select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>;
}
export function Section({ title, right, children, className }) {
  return <section className={cx('sec', className)}>{(title || right) && <header><h2>{title}</h2>{right && <div className="right">{right}</div>}</header>}{children}</section>;
}
/* Une suite de chiffres sur une ligne : [libellé, valeur, précision]. */
export function Figures({ items }) {
  return <dl className="figs">{items.filter(Boolean).map(([label, value, sub]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>{sub != null && sub !== false && <small>{sub}</small>}</div>)}</dl>;
}

export function Modal({ onClose, children, className, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d.open) d.showModal();
    document.documentElement.classList.add('locked');
    return () => { if (!document.querySelector('dialog[open] ~ dialog[open], dialog dialog[open]')) document.documentElement.classList.remove('locked'); };
  }, []);
  return (
    <dialog ref={ref} className={cx('modal', className)} aria-label={label} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <button className="close" type="button" onClick={onClose} aria-label="Fermer"><Icon d="M5 5l14 14M19 5L5 19" /></button>
      <div className="body">{children}</div>
    </dialog>
  );
}
export const Icon = ({ d, size = 18 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true"><path d={d} /></svg>;
export const Empty = ({ children }) => <p className="empty">{children}</p>;
export const Loading = () => <div className="loading" role="status" aria-label="Chargement"><img src="/star.webp" alt="" /></div>;

/* Horodatage qui avance tout seul. */
export function Ago({ ms }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);
  return <time dateTime={new Date(ms).toISOString()} title={new Date(ms).toLocaleString('fr-FR')}>{relTime(new Date(ms).toISOString())}</time>;
}
/* Réglage d'affichage retenu sur l'appareil. */
export function usePref(name, initial) {
  const k = 'cosmo-pref-' + name;
  const [v, set] = useState(() => { try { const s = localStorage.getItem(k); return s == null ? initial : JSON.parse(s); } catch { return initial; } });
  return [v, (n) => { set(n); try { localStorage.setItem(k, JSON.stringify(n)); } catch { /* tant pis */ } }];
}
