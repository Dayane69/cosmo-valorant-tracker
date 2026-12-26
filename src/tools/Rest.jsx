import { useEffect, useMemo, useRef, useState } from 'react';
import { computeMemberStats } from '../core/stats.js';

import { compMaps, mapReport, roleSigLabel } from '../core/compos.js';
import { agentPlayCounts, agentsForRole, compoSlots, pickOne, rollComposition } from '../core/roulette.js';
import { AGENT_LIST, ROLES } from '../core/assets.js';
import { loadComps, members, player, squadIndex, useStore } from '../data.js';
import { calm, link, profilePath } from '../router.js';
import { cardStats } from '../Home.jsx';
import { Card, Face, rankOf } from '../ui/Card.jsx';
import { Agent, Empty, Loading, Rank, Score, Section, Tabs, cx, dec, mapBg, usePref } from '../ui/bits.jsx';
import { Picker } from './Tribunal.jsx';

const N = [[10, '10 parties'], [20, '20'], [50, '50'], [100, '100']];
const std = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

/* ---- Classement ---- */
export function Ranking() {
  const squad = useStore((s) => s.squad), [n, setN] = usePref('lb', 20);
  useStore((s) => s.meta);
  const rows = useMemo(() => members().map((p) => { const list = p.ranked.slice(0, n), s = computeMemberStats(p.member, list, n); return { p, s, sd: list.length >= 5 ? std(list.map((M) => M.me.score100)) : null, night: list.filter((M) => { const h = new Date(M.startedMs).getHours(); return h >= 22 || h < 5; }).length }; }).filter((r) => r.s.count).sort((a, b) => b.s.avg - a.s.avg), [squad, n]);
  const ok = rows.filter((r) => r.s.count >= 3), top = (f, list = ok) => list.length ? list.reduce((a, b) => (f(b) > f(a) ? b : a)) : null;
  const badges = ok.length ? [['Bourreau', top((r) => r.s.kd), (r) => `${dec(r.s.kd)} K/D`], ['Headhunter', top((r) => r.s.hs), (r) => `${r.s.hs} % HS`], ['Le Tank', top((r) => r.s.dd), (r) => `${r.s.dd >= 0 ? '+' : ''}${r.s.dd} dégâts / round`],
    ok.every((r) => r.s.psN >= 3) ? ['Perf King', top((r) => r.s.ps), (r) => `${r.s.ps} de perf`] : ['ACS King', top((r) => r.s.acs), (r) => `${r.s.acs} ACS`],
    ['Le plus konstant', top((r) => -r.sd, ok.filter((r) => r.sd != null)), (r) => `± ${Math.round(r.sd)} points`], ['Late night warrior', top((r) => r.night, ok.filter((r) => r.night)), (r) => `${r.night} parties après 22 h`]].filter(([, r]) => r) : [];
  if (!rows.length) return <Empty>Aucune partie classée.</Empty>;
  const pod = rows.length >= 3 ? [rows[1], rows[0], rows[2]] : [];
  return <>
    <Tabs value={n} onChange={setN} items={N} />
    {pod.length > 0 && <div className="podium">{pod.map((r, i) => <a key={r.p.key} className={'p' + [2, 1, 3][i]} {...link(profilePath(r.p.member))}><Card p={r.p} stats={{ ...cardStats(r.p), index: r.s.avg }} /><b>{[2, 1, 3][i]}</b></a>)}</div>}
    <div className="scroll"><table className="board"><thead><tr><th /><th>Indice</th><th>Victoires</th><th>K/D</th><th>HS</th><th>Parties</th></tr></thead>
      <tbody>{rows.map((r, i) => { const k = rankOf(r.p); return <tr key={r.p.key}><th scope="row"><a className="who" {...link(profilePath(r.p.member))}><em>{i + 1}</em><Face member={r.p.member} size={34} />{k && <Rank id={k.id} name={k.name} size={26} />}<span className="name">{r.p.member.name}</span></a></th><td><Score v={r.s.avg} /></td><td>{r.s.wr} %</td><td>{dec(r.s.kd)}</td><td>{r.s.hs} %</td><td>{r.s.count}</td></tr>; })}</tbody></table></div>
    {badges.length > 0 && <Section title="Titres"><div className="badges">{badges.map(([t, r, f]) => <div key={t}><Face member={r.p.member} size={44} /><div><b>{t}</b><span>{r.p.member.name}</span><small>{f(r)}</small></div></div>)}</div></Section>}
  </>;
}

/* ---- Duel ---- */
export function Duel() {
  useStore((s) => s.squad);
  const list = members(), [a, setA] = usePref('duel-a', list[0].key), [b, setB] = usePref('duel-b', (list[1] || list[0]).key), [n, setN] = usePref('lb', 20);
  const A = player(a) || list[0], B = player(b) || list[1] || list[0];
  if (list.length < 2) return <Empty>Il faut deux joueurs.</Empty>;
  const sa = computeMemberStats(A.member, A.ranked, n), sb = computeMemberStats(B.member, B.ranked, n);
  const rows = [['Indice', sa.avg, sb.avg], ['Victoires', sa.wr, sb.wr, (v) => v + ' %'], ['K/D', sa.kd, sb.kd, dec], sa.psN && sb.psN ? ['Perf', sa.ps, sb.ps] : ['ACS', sa.acs, sb.acs], ['HS', sa.hs, sb.hs, (v) => v + ' %'], ['Dégâts / round', sa.dd, sb.dd, (v) => (v > 0 ? '+' : '') + String(v).replace('-', '−')]];
  const win = rows.reduce((s, [, x, y]) => [s[0] + (x > y), s[1] + (y > x)], [0, 0]);
  return <>
    <div className="versus"><Picker value={A.key} onChange={setA} other={B.key} /><Picker value={B.key} onChange={setB} other={A.key} /></div>
    <Tabs value={n} onChange={setN} items={N} />
    {!sa.count || !sb.count ? <Empty>Pas assez de parties classées.</Empty> : <div className="duel">
      <div className={cx(win[0] > win[1] && 'won')}><Card key={A.key} p={A} stats={{ ...cardStats(A), index: sa.avg }} /></div>
      <div className="ring"><div className="tally"><b>{win[0]}</b><b>{win[1]}</b></div>{rows.map(([l, x, y, f = (v) => v]) => { const part = Math.min(x, y) < 0 ? Math.max(4, Math.min(96, 50 + (x - y) * 1.5)) : (x / (x + y || 1)) * 100; return <div key={l} className="cmp"><b className={cx(x > y && 'up')}>{f(x)}</b><span>{l}</span><b className={cx(y > x && 'up')}>{f(y)}</b><i><s style={{ width: part + '%' }} /></i></div>; })}</div>
      <div className={cx(win[1] > win[0] && 'won')}><Card key={B.key} p={B} stats={{ ...cardStats(B), index: sb.avg }} /></div>
    </div>}
  </>;
}

/* ---- Compos ---- */
export function Compos() {
  const squad = useStore((s) => s.squad), [comps, setComps] = useState(null), [err, setErr] = useState(null), [map, setMap] = useState(null), [scope, setScope] = usePref('compo-scope', 'global'), [tab, setTab] = usePref('compo-tab', 'roles'), [days, setDays] = usePref('compo-days', 365);
  useStore((s) => s.meta);
  useEffect(() => { loadComps().then(setComps, (e) => setErr(e.message)); }, [squad]);
  if (err) return <Empty>{err}</Empty>;
  if (!comps) return <Loading />;
  const since = days ? Date.now() - days * 864e5 : 0, maps = compMaps(comps, { mode: 'ranked', since }), cur = maps.some((m) => m.map === map) ? map : maps[0] && maps[0].map;
  if (!cur) return <Empty>Aucune compo sur cette période.</Empty>;
  const rep = mapReport(comps, scope, squadIndex(), { map: cur, mode: 'ranked', since }), list = rep[tab].slice(0, 14);
  return <>
    <div className="maps" role="radiogroup" aria-label="Map">{maps.map((m) => <button key={m.map} type="button" role="radio" aria-checked={m.map === cur} className={cx(m.map === cur && 'on')} style={mapBg(m.map)} onClick={() => setMap(m.map)}><b>{m.map}</b><small>{m.n}</small></button>)}</div>
    <Section title={scope === 'cosmo' && rep.wr != null ? `${cur} · ${Math.round(rep.wr * 100)} % de victoires` : cur} right={<><Tabs small value={scope} onChange={setScope} items={[['global', 'Tout le lobby'], ['cosmo', 'La squad']]} /><Tabs small value={days} onChange={setDays} items={[[90, '90 j'], [365, '1 an'], [0, 'Tout']]} /></>}>
      <Tabs small value={tab} onChange={setTab} items={[['roles', 'Rôles'], ['trios', 'Trios'], ['duos', 'Duos'], ['agents', 'Agents']]} />
      {list.length ? <ol className="compos">{list.map((e) => <li key={e.key}>{tab === 'roles' ? <span className="lab">{roleSigLabel(e.key)}</span> : <span className="lab">{e.key.split(' + ').map((x) => <span key={x}><Agent name={x} size={36} />{x}</span>)}</span>}<i><s style={{ width: e.wr * 100 + '%' }} className={e.wr >= 0.5 ? 'up' : 'dn'} /></i><b>{Math.round(e.wr * 100)} %</b><small>{e.w}–{e.n - e.w}</small></li>)}</ol> : <Empty>Pas assez de parties sur {cur}.</Empty>}
    </Section>
  </>;
}

/* ---- Roulette ----
   Chaque rouleau est une vraie bande qui défile : elle accélère, puis freine
   jusqu'à l'agent tiré. Aucun calcul par image, tout est confié au compositeur. */
function Reel({ winner, pool, turn, wait }) {
  const ref = useRef(null), H = 168, strip = useMemo(() => { const p = pool.length ? pool : AGENT_LIST, out = []; for (let i = 0; i < 26 + wait * 7; i++) out.push(p[Math.floor(Math.random() * p.length)]); return turn ? [...out, winner] : [null]; }, [turn]);
  useEffect(() => {
    if (!turn || calm()) return;
    const el = ref.current, end = (strip.length - 1) * H;
    const a = el.animate([{ transform: `translateY(0)` }, { transform: `translateY(-${end}px)` }], { duration: 1900 + wait * 520, easing: 'cubic-bezier(.16,.68,.12,1)', fill: 'both' });
    return () => a.cancel();
  }, [turn]);
  return <div className="reel"><ul ref={ref} style={turn && calm() ? { transform: `translateY(-${(strip.length - 1) * H}px)` } : undefined}>{strip.map((a, i) => <li key={i}>{a ? <><img src={a.icon} alt="" /><b>{a.name}</b></> : <img className="idle" src="/star.webp" alt="" />}</li>)}</ul></div>;
}
export function Roulette() {
  const squad = useStore((s) => s.squad), [mode, setMode] = usePref('rou-mode', 'squad'), [who, setWho] = useState([]), [preset, setPreset] = usePref('rou-preset', 'mix'), [counts, setCounts] = usePref('rou-counts', {}), [fresh, setFresh] = usePref('rou-fresh', false), [role, setRole] = useState('all');
  const [out, setOut] = useState(null), [turn, setTurn] = useState(0), [busy, setBusy] = useState(false);
  useStore((s) => s.meta);
  const people = [...squad.members, ...squad.guests].map((m) => ({ ...m, key: `${m.name}#${m.tag}`.toLowerCase() })), team = people.filter((p) => who.includes(p.key));
  const asked = ROLES.reduce((a, r) => a + (counts[r] || 0), 0);
  const roll = () => {
    if (!AGENT_LIST.length) return;
    let picks;
    if (mode === 'solo') picks = [{ person: null, agent: pickOne(agentsForRole(role)), role: role === 'all' ? null : role }];
    else {
      const mix = {}; if (preset === 'mix') ROLES.slice(0, team.length).forEach((r) => { mix[r] = 1; });
      picks = rollComposition(team, { slots: compoSlots(preset === 'custom' ? counts : mix, team.length), fresh, counts: fresh ? Object.fromEntries(team.map((p) => [p.key, agentPlayCounts((player(p.key) || { matches: [] }).matches)])) : {} });
    }
    setOut(picks); setTurn(turn + 1); setBusy(true);
    setTimeout(() => setBusy(false), calm() ? 0 : 1900 + (picks.length - 1) * 520);
  };
  const toggle = (k) => { setWho(who.includes(k) ? who.filter((x) => x !== k) : who.length < 5 ? [...who, k] : who); setOut(null); };
  const slots = out || (mode === 'solo' ? [{}] : team.map((person) => ({ person })));
  return <>
    <Tabs value={mode} onChange={(m) => { setMode(m); setOut(null); }} items={[['squad', 'Une équipe'], ['solo', 'Un agent']]} />
    {mode === 'squad' ? <>
      <div className="picker">{people.map((p) => <button key={p.key} type="button" aria-pressed={who.includes(p.key)} className={cx(who.includes(p.key) && 'on')} disabled={busy || (!who.includes(p.key) && who.length >= 5)} onClick={() => toggle(p.key)}><Face member={p} size={40} /><span>{p.name}</span></button>)}</div>
      <div className="row"><Tabs small value={preset} onChange={setPreset} items={[['mix', 'Équilibrée'], ['free', 'Au hasard'], ['custom', 'Sur mesure']]} /><label className="check"><input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />Agents les moins joués</label></div>
      {preset === 'custom' && <div className="row steps">{ROLES.map((r) => <div key={r}><span>{r}</span><button type="button" aria-label={`Moins de ${r}`} disabled={!counts[r]} onClick={() => setCounts({ ...counts, [r]: counts[r] - 1 })}>−</button><b>{counts[r] || 0}</b><button type="button" aria-label={`Plus de ${r}`} disabled={asked >= 5} onClick={() => setCounts({ ...counts, [r]: (counts[r] || 0) + 1 })}>+</button></div>)}</div>}
    </> : <Tabs small value={role} onChange={(r) => { setRole(r); setOut(null); }} items={[['all', 'Tous'], ...ROLES.map((r) => [r, r])]} />}
    {slots.length > 0 ? <div className="reels">{slots.map((s, i) => <div key={i}>{s.person && <span>{s.person.name}</span>}<Reel winner={s.agent} pool={agentsForRole(s.role)} turn={out ? turn : 0} wait={i} /></div>)}</div> : <Empty>Choisis qui joue.</Empty>}
    <button type="button" className="btn main xl" disabled={busy || !slots.length} onClick={roll}>{out ? 'Relancer' : 'Lancer'}</button>
  </>;
}
