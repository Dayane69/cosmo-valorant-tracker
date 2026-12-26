import { useEffect, useRef, useState } from 'react';
import { TRIB_PERF_HIGH, TRIB_PERF_LOW, computeVerdict } from '../core/stats.js';
import { members, useStore } from '../data.js';
import { calm } from '../router.js';
import { cardStats } from '../Home.jsx';
import { Card, Face } from '../ui/Card.jsx';
import { Tabs, cx } from '../ui/bits.jsx';

export function Picker({ value, onChange, other }) {
  return <div className="picker" role="radiogroup">{members().map((p) => <button key={p.key} type="button" role="radio" aria-checked={value === p.key} disabled={other === p.key} className={cx(value === p.key && 'on')} onClick={() => onChange(p.key)}><Face member={p.member} size={40} /><span>{p.member.name}</span></button>)}</div>;
}

const R = 130, pt = (v, r = R) => { const a = Math.PI * (1 - v / 100); return `${(150 + r * Math.cos(a)).toFixed(1)} ${(150 - r * Math.sin(a)).toFixed(1)}`; };
const arc = (a, b) => `M${pt(a)}A${R} ${R} 0 0 1 ${pt(b)}`;

export function Tribunal() {
  useStore((s) => s.squad);
  const list = members(), [key, setKey] = useState(list[0].key), [n, setN] = useState(10), [v, setV] = useState(null), [busy, setBusy] = useState(false);
  const needle = useRef(null), raf = useRef(0), p = list.find((x) => x.key === key) || list[0];
  const point = (x) => needle.current && needle.current.setAttribute('transform', `rotate(${(x - 50) * 1.8} 150 150)`);
  const reset = () => { cancelAnimationFrame(raf.current); setV(null); setBusy(false); point(50); };
  useEffect(() => { reset(); return () => cancelAnimationFrame(raf.current); }, [key, n]);
  const judge = () => {
    const out = computeVerdict(p.matches, n), end = Math.max(2, Math.min(98, out.avg));
    if (calm()) { point(end); return setV(out); }
    setV(null); setBusy(true);
    // L'aiguille hésite, puis un ressort amorti la pose sur la note.
    const t0 = performance.now(); let x = 50, vel = 0, last = t0;
    const step = (now) => {
      const t = (now - t0) / 1000, dt = Math.min(0.032, (now - last) / 1000); last = now;
      const goal = t < 1.7 ? 50 + Math.sin(t * 7.3) * 34 * Math.sin(t * 2.1) : end, damp = t < 1.7 ? 6 : 7.5;
      vel += ((goal - x) * 70 - vel * damp) * dt; x += vel * dt; point(Math.max(0, Math.min(100, x)));
      if (t > 1.7 && Math.abs(goal - x) < 0.25 && Math.abs(vel) < 1.5) { point(end); setV(out); setBusy(false); } else raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  return <>
    <Picker value={key} onChange={setKey} />
    <div className="court" style={v ? { '--v': v.color } : undefined}>
      <div className={cx('accused', v && 'judged')}><Card key={key} p={p} stats={cardStats(p)} />{v && <strong className="stamp">{v.tier}</strong>}</div>
      <div className="bench">
        <svg viewBox="0 0 300 172" className="gauge" role="img" aria-label={v ? `Indice ${v.avg}` : 'Jauge'}>
          <path d={arc(1, TRIB_PERF_LOW - 1)} stroke="var(--loss)" /><path d={arc(TRIB_PERF_LOW + 1, TRIB_PERF_HIGH - 1)} stroke="var(--mute)" /><path d={arc(TRIB_PERF_HIGH + 1, 99)} stroke="var(--ice)" />
          <g ref={needle}><path d="M150 40L154.5 150L145.5 150Z" fill="var(--text)" /></g><circle cx="150" cy="150" r="9" fill="var(--text)" />
        </svg>
        {v ? <div className="verdict"><h2>{v.line}</h2><p>{v.pct}</p></div> : <Tabs value={n} onChange={setN} items={[[5, '5 parties'], [10, '10'], [20, '20'], [50, '50']]} />}
        <button type="button" className="btn main xl" disabled={busy} onClick={v ? reset : judge}>{v ? 'Rejuger' : busy ? '…' : 'Juger'}</button>
      </div>
    </div>
  </>;
}
