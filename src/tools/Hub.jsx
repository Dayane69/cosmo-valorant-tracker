import { lazy, useMemo } from 'react';
import { computeMemberStats, computeVerdict } from '../core/stats.js';
import { members, useStore } from '../data.js';
import { link } from '../router.js';
import { lineOf } from '../Profile.jsx';
import { DASH_PALETTE } from '../core/dash.js';
import { AGENT_LIST } from '../core/assets.js';
import { Loading, cx } from '../ui/bits.jsx';
import { Face } from '../ui/Card.jsx';

const rest = (k) => lazy(() => import('./Rest.jsx').then((m) => ({ default: m[k] })));
export const TOOLS = {
  dashboard: ['Dashboard', lazy(() => import('./Dashboard.jsx').then((m) => ({ default: m.Dashboard })))],
  classement: ['Classement', rest('Ranking')],
  tribunal: ['Tribunal', lazy(() => import('./Tribunal.jsx').then((m) => ({ default: m.Tribunal })))],
  duel: ['Duel', rest('Duel')],
  compos: ['Compos', rest('Compos')],
  roulette: ['Roulette', rest('Roulette')],
};

/* Le menu montre déjà quelque chose de chaque outil. */
export function Hub() {
  const squad = useStore((s) => s.squad), meta = useStore((s) => s.meta);
  const D = useMemo(() => {
    if (!squad) return null;
    const ps = members(), top = ps.map((p) => ({ p, s: computeMemberStats(p.member, p.ranked.slice(0, 20), 20) })).filter((r) => r.s.count).sort((a, b) => b.s.avg - a.s.avg);
    const lines = ps.slice(0, 5).map((p, i) => lineOf(p, DASH_PALETTE[i], 'all', 40)).filter((l) => l.pts.length > 2), all = lines.flatMap((l) => l.pts.map((x) => x.elo)), lo = Math.min(...all), hi = Math.max(...all);
    return { top, lines: lines.map((l) => ({ ...l, d: l.pts.map((x, i) => `${i ? 'L' : 'M'}${((i / (l.pts.length - 1)) * 300).toFixed(1)} ${(100 - ((x.elo - lo) / (hi - lo || 1)) * 92).toFixed(1)}`).join('') })), worst: top.length ? { p: top.at(-1).p, v: computeVerdict(top.at(-1).p.matches, 10) } : null };
  }, [squad]);
  if (!D) return <main><Loading /></main>;
  const Tile = ({ k, children }) => <a className={cx('tile', k)} {...link('/outils/' + k)}><div className="art" aria-hidden="true">{children}</div><h2>{TOOLS[k][0]}</h2></a>;
  const pick = AGENT_LIST.filter((_, i) => i % 5 === 1).slice(0, 5);
  return <main className="hub">
    <Tile k="dashboard"><svg viewBox="0 0 300 104" preserveAspectRatio="none">{D.lines.map((l) => <path key={l.key} d={l.d} stroke={l.color} />)}</svg></Tile>
    <Tile k="classement"><ol>{D.top.slice(0, 3).map((r) => <li key={r.p.key}><Face member={r.p.member} size={34} />{r.p.member.name}<b>{r.s.avg}</b></li>)}</ol></Tile>
    <Tile k="tribunal"><svg viewBox="0 0 200 110"><path d="M20 100A80 80 0 0 1 70 26" stroke="var(--loss)" /><path d="M78 23A80 80 0 0 1 122 23" stroke="var(--mute)" /><path d="M130 26A80 80 0 0 1 180 100" stroke="var(--ice)" /><path className="needle" d="M100 34L104 100L96 100Z" /></svg></Tile>
    <Tile k="duel">{D.top.slice(0, 2).map((r) => <Face key={r.p.key} member={r.p.member} size={96} />)}</Tile>
    <Tile k="compos">{meta && pick.map((a) => <img key={a.uuid} src={a.icon} alt="" />)}</Tile>
    <Tile k="roulette">{meta && pick.slice(0, 3).map((a) => <span key={a.uuid}><img src={a.icon} alt="" /></span>)}</Tile>
  </main>;
}
