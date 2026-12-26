// Courbe d'elo : survol, comparaison, et mesure en glissant d'un point à l'autre.
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { TIER_BY_NUM, tierShort } from '../core/assets.js';
import { dashAt, rulerDur } from '../core/dash.js';
import { cx, minus } from './bits.jsx';

const PAD = { t: 14, r: 62, b: 26, l: 10 };
const day = (t) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/* series : [{ key, name, color, pts: [{ t, elo, change, tier, rr, label? }] }], chronologiques.
   byGame : l'axe horizontal compte les parties au lieu du temps (une seule série). */
export function Chart({ series, offset = 3, byGame = false, height = 300, onPick, focus }) {
  const box = useRef(null), [W, setW] = useState(0), [at, setAt] = useState(null), [drag, setDrag] = useState(null);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const list = series.filter((s) => s.pts.length), one = list.length === 1;
  const g = useMemo(() => {
    if (!list.length || !W) return null;
    const all = list.flatMap((s) => s.pts), xs = byGame ? [0, Math.max(1, list[0].pts.length - 1)] : [Math.min(...all.map((p) => p.t)), Math.max(...all.map((p) => p.t))];
    if (xs[0] === xs[1]) xs[1]++;
    const lo = Math.min(...all.map((p) => p.elo)), hi = Math.max(...all.map((p) => p.elo)), m = Math.max(14, (hi - lo) * 0.08);
    const y0 = lo - m, y1 = hi + m, iw = W - PAD.l - PAD.r, ih = height - PAD.t - PAD.b;
    const X = (v) => PAD.l + ((v - xs[0]) / (xs[1] - xs[0])) * iw, Y = (e) => PAD.t + (1 - (e - y0) / (y1 - y0)) * ih;
    const ticks = [], step = (y1 - y0) / 100 > 9 ? 300 : 100;
    for (let e = Math.ceil(y0 / step) * step; e < y1; e += step) ticks.push(e);
    const lines = list.map((s) => ({ ...s, xy: s.pts.map((p, i) => [X(byGame ? i : p.t), Y(p.elo)]) }));
    const n = Math.max(2, Math.min(7, Math.floor(iw / 110)));
    const xt = Array.from({ length: n }, (_, i) => { const v = xs[0] + ((xs[1] - xs[0]) * i) / (n - 1); return [X(v), day(byGame ? list[0].pts[Math.round(v)].t : v)]; });
    return { X, Y, ticks, lines, xt, xs, iw, ih, inv: (px) => xs[0] + ((px - PAD.l) / iw) * (xs[1] - xs[0]) };
  }, [series, W, height, byGame]);

  /* Le point le plus proche du pointeur, en abscisse. */
  const near = (ev) => {
    const r = box.current.getBoundingClientRect(), px = Math.max(PAD.l, Math.min(W - PAD.r, ev.clientX - r.left));
    let best = null;
    g.lines.forEach((l) => l.xy.forEach(([x], i) => { const d = Math.abs(x - px); if (!best || d < best.d) best = { d, x, i, t: l.pts[i].t }; }));
    return best;
  };
  const down = (e) => { if (e.button) return; const n = near(e); e.currentTarget.setPointerCapture(e.pointerId); setDrag({ a: n, b: n }); };
  const move = (e) => { const n = near(e); setAt(n); if (drag && drag.a && !drag.done) setDrag({ ...drag, b: n }); };
  const up = () => {
    if (!drag || drag.done) return;
    if (drag.a.x === drag.b.x) { if (onPick && one) onPick(list[0].pts[drag.a.i]); setDrag(null); } else setDrag({ ...drag, done: true });
  };
  const pathOf = (xy) => xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const measure = drag && drag.a.x !== drag.b.x && g && (() => {
    const [a, b] = drag.a.x < drag.b.x ? [drag.a, drag.b] : [drag.b, drag.a];
    const rows = list.map((s) => {
      const p = byGame ? s.pts[a.i] : dashAt(s.pts, a.t) || s.pts[0], q = byGame ? s.pts[b.i] : dashAt(s.pts, b.t);
      return p && q && p !== q ? { s, d: Math.round(q.elo - p.elo), n: s.pts.indexOf(q) - s.pts.indexOf(p) } : null;
    }).filter(Boolean).sort((x, y) => y.d - x.d);
    return { a, b, rows, dur: rulerDur(b.t - a.t) };
  })();
  const tip = at && !drag && g && list.map((s) => ({ s, p: byGame ? s.pts[at.i] : dashAt(s.pts, at.t) })).filter((r) => r.p).sort((a, b) => b.p.elo - a.p.elo);
  const side = (x) => (x > W / 2 ? { right: W - x + 14 } : { left: x + 14 });

  return (
    <div className="chart" ref={box} style={{ height }} onPointerDown={g ? down : undefined} onPointerMove={g ? move : undefined} onPointerUp={up} onPointerLeave={() => { if (!drag || drag.done) setAt(null); }}>
      {g && <svg width={W} height={height} role="img" aria-label="Évolution du rang">
        {g.ticks.map((e) => { const t = TIER_BY_NUM[Math.floor(e / 100) + offset], y = g.Y(e); return <g key={e}><line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} /><text x={W - PAD.r + 8} y={y + 4}>{t ? tierShort(t.name) : ''}</text></g>; })}
        {g.xt.map(([x, l], i) => <text key={i} x={x} y={height - 6} textAnchor={i === 0 ? 'start' : i === g.xt.length - 1 ? 'end' : 'middle'}>{l}</text>)}
        {measure && <rect className={cx('span', one && measure.rows[0] && (measure.rows[0].d >= 0 ? 'up' : 'dn'))} x={measure.a.x} width={measure.b.x - measure.a.x} y={PAD.t} height={g.ih} />}
        {one && <path className="area" d={`${pathOf(g.lines[0].xy)}L${g.lines[0].xy.at(-1)[0]} ${PAD.t + g.ih}L${g.lines[0].xy[0][0]} ${PAD.t + g.ih}Z`} fill={g.lines[0].color} />}
        {g.lines.map((l) => <path key={l.key} className="line" d={pathOf(l.xy)} stroke={l.color} opacity={focus && focus !== l.key ? 0.18 : 1} />)}
        {g.lines.map((l) => { const [x, y] = l.xy.at(-1); return <circle key={l.key} cx={x} cy={y} r="4.5" fill={l.color} className="dot" opacity={focus && focus !== l.key ? 0.18 : 1} />; })}
        {tip && <line className="cross" x1={at.x} x2={at.x} y1={PAD.t} y2={PAD.t + g.ih} />}
        {tip && tip.map(({ s, p }) => <circle key={s.key} cx={byGame ? at.x : g.X(p.t)} cy={g.Y(p.elo)} r="4.5" fill={s.color} className="dot" />)}
      </svg>}
      {tip && tip.length > 0 && <div className="tip" style={side(at.x)}>
        <small>{new Date(at.t).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}{one && tip[0].p.label ? ' · ' + tip[0].p.label : ''}</small>
        {tip.slice(0, 10).map(({ s, p }) => <div key={s.key}><i style={{ background: s.color }} /><span>{one ? tierShort(p.tier) : s.name}</span><b>{one ? `${p.rr} RR` : `${tierShort(p.tier)} ${p.rr ?? ''}`}</b>{one && p.change != null && <em className={p.change >= 0 ? 'up' : 'dn'}>{minus(p.change)}</em>}</div>)}
      </div>}
      {measure && <div className="tip" style={side((measure.a.x + measure.b.x) / 2)}>
        <small>{day(measure.a.t)} → {day(measure.b.t)} · {measure.dur}</small>
        {measure.rows.slice(0, 10).map((r) => <div key={r.s.key}><i style={{ background: r.s.color }} /><span>{one ? `${r.n} partie${r.n > 1 ? 's' : ''}` : r.s.name}</span><em className={r.d >= 0 ? 'up' : 'dn'}>{minus(r.d)} RR</em></div>)}
      </div>}
    </div>
  );
}
