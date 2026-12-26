import { useMemo, useState } from 'react';
import { dashActivity, dashActs, dashColors, dashCurves, dashForm, dashKpis, dashPairs, dashRange, dashRecords, dashTable, squadSessions } from '../core/dash.js';
import { tierShort } from '../core/assets.js';
import { fmtDay, fmtHM } from '../core/util.js';
import { members, useStore } from '../data.js';
import { link, profilePath } from '../router.js';
import { GOAL_STATE, GoalBar, planOf } from '../Goal.jsx';
import { Chart } from '../ui/Chart.jsx';
import { Empty, Figures, Net, Score, Section, Tabs, cx, dec, int, pct, usePref } from '../ui/bits.jsx';

const GREY = '#7f92a6';
export function Dashboard() {
  const squad = useStore((s) => s.squad), [period, setPeriod] = usePref('periode', 'act'), [off, setOff] = useState([]), [focus, setFocus] = useState(null), [sort, setSort] = useState('index');
  useStore((s) => s.meta);
  const base = useMemo(() => { const ps = members(); return { ps, per: ps.map((p) => ({ key: p.key, name: p.member.name, matches: p.matches })), rrBy: Object.fromEntries(ps.map((p) => [p.key, p.series])), colors: dashColors(ps.map((p) => p.member)), by: Object.fromEntries(ps.map((p) => [p.key, p])) }; }, [squad]);
  const D = useMemo(() => {
    const now = Date.now(), acts = dashActs(base.rrBy), range = dashRange(period, now, acts), table = dashTable(base.per, range), sessions = squadSessions(base.per, range);
    return { acts, table, sessions, kpis: dashKpis(table), curves: dashCurves(base.rrBy, range, 'day'), pairs: dashPairs(base.per, range), rec: dashRecords(base.per, sessions, range), activity: dashActivity(base.per, range, now), form: Object.fromEntries(dashForm(base.per, acts.act).map((f) => [f.key, f])) };
  }, [base, period]);
  const color = (k) => base.colors[k] || GREY, name = (k) => base.by[k].member.name;
  const Who = ({ k }) => <a className="tag" {...link(profilePath(base.by[k].member))}><i style={{ background: color(k) }} />{name(k)}</a>;
  const series = useMemo(() => base.ps.filter((p) => D.curves[p.key] && !off.includes(p.key)).map((p) => ({ key: p.key, name: p.member.name, color: color(p.key), pts: D.curves[p.key] })), [D, off]);
  const goals = base.ps.map((p) => { const g = squad.goals[p.key]; return g && g.act === D.acts.act ? { p, plan: planOf(p, g) } : null; }).filter((x) => x && x.plan);
  const cols = [['index', 'Indice', (r) => <Score v={r.index} />], ['n', 'Parties', (r) => r.n], ['winrate', 'Victoires', (r) => pct(r.winrate)], ['rrNet', 'RR', (r) => <Net v={r.rrNet} unit="" />], ['ps', 'Perf', (r) => int(r.ps)], ['kd', 'K/D', (r) => dec(r.kd)], ['adr', 'ADR', (r) => int(r.adr)], ['hs', 'HS', (r) => pct(r.hs)]];
  const rows = D.table.filter((r) => r.n).sort((a, b) => (b[sort] ?? -1e9) - (a[sort] ?? -1e9));
  const R = D.rec, records = [['Meilleure session', R.bestSession, (v) => `+${v} RR`], ['Pire session', R.worstSession, (v) => `−${Math.abs(v)} RR`], ['Série de victoires', R.streak, (v) => v], ['Perf', R.ps, (v) => v], ['ACS', R.acs, (v) => v], ['HS', R.hs, (v) => `${v} %`], ['Parties en un jour', R.marathon, (v) => v]].filter(([, r]) => r);

  return <>
    <Tabs value={period} onChange={setPeriod} items={[['7', '7 jours'], ['30', '30 jours'], ['act', 'Acte'], ['all', 'Tout']]} />
    {!rows.length ? <Empty>Aucune partie classée sur cette période.</Empty> : <>
      <Figures items={[['Parties', D.kpis.games], ['Victoires', pct(D.kpis.winrate)], ['RR de la squad', <Net key="n" v={D.kpis.rrNet} unit="" />], D.kpis.best && ['Meilleure montée', <Net key="b" v={D.kpis.best.rrNet} unit="" />, D.kpis.best.name]]} />
      <Section title="Rangs">
        <div className="legend pick">{base.ps.filter((p) => D.curves[p.key]).map((p) => <button key={p.key} type="button" aria-pressed={!off.includes(p.key)} className={cx(off.includes(p.key) && 'off')} onPointerEnter={() => setFocus(p.key)} onPointerLeave={() => setFocus(null)} onClick={() => setOff(off.includes(p.key) ? off.filter((k) => k !== p.key) : [...off, p.key])}><i style={{ background: color(p.key) }} />{p.member.name}</button>)}</div>
        {series.length > 0 && <Chart series={series} focus={off.includes(focus) ? null : focus} height={360} />}
      </Section>
      <Section title="Joueurs"><div className="scroll"><table className="board sortable">
        <thead><tr><th />{cols.map(([k, l]) => <th key={k} aria-sort={sort === k ? 'descending' : undefined}><button type="button" onClick={() => setSort(k)}>{l}</button></th>)}<th>Forme</th></tr></thead>
        <tbody>{rows.map((r) => { const f = D.form[r.key]; return <tr key={r.key}><th scope="row"><Who k={r.key} /></th>{cols.map(([k, , v]) => <td key={k} className={cx(sort === k && 'on')}>{v(r)}</td>)}<td>{f && f.state !== 'na' ? <Net v={f.delta} unit="" /> : '—'}</td></tr>; })}</tbody></table></div></Section>
      {goals.length > 0 && <Section title="Objectifs"><div className="goalrows">{goals.map(({ p, plan }) => <div key={p.key}><Who k={p.key} /><span>{tierShort(plan.curTier)}</span><GoalBar plan={{ ...plan, steps: [] }} /><span>{tierShort(plan.tier)}</span><span className={GOAL_STATE[plan.status][1]}>{GOAL_STATE[plan.status][0]}</span></div>)}</div></Section>}
      <Activity a={D.activity} ps={base.ps} Who={Who} />
      <div className="two">
        {D.pairs.length > 0 && <Section title="Duos"><div className="scroll"><table className="board plain"><thead><tr><th /><th>Parties</th><th>Victoires</th><th title="RR moyen par partie ensemble">RR / partie</th><th title="Écart avec leurs parties séparées">Écart</th></tr></thead><tbody>{D.pairs.slice(0, 10).map((d) => <tr key={d.a + d.b}><th scope="row"><span className="duo"><Who k={d.a} /><Who k={d.b} /></span></th><td>{d.n}</td><td>{pct(d.winrate)}</td><td><Net v={d.rrTogether} unit="" d={1} /></td><td><Net v={d.gain} unit="" d={1} /></td></tr>)}</tbody></table></div></Section>}
        {records.length > 0 && <Section title="Records"><div className="scroll"><table className="board plain"><tbody>{records.map(([l, r, f]) => <tr key={l}><th scope="row">{l}</th><td><b>{f(r.value)}</b></td><td><Who k={r.key} /></td><td>{r.t ? fmtDay(r.t) : fmtDay(new Date(r.day + 'T12:00').getTime())}</td></tr>)}</tbody></table></div></Section>}
      </div>
      <Section title="Sessions"><SquadSessions list={D.sessions} Who={Who} /></Section>
    </>}
  </>;
}

function SquadSessions({ list, Who }) {
  const [n, setN] = useState(6);
  return <><div className="ssessions">{list.slice(0, n).map((s) => <div key={s.startMs}><span className="what"><b>{fmtDay(s.startMs)}</b><small>{fmtHM(s.startMs)} – {fmtHM(s.endMs)} · {s.games} partie{s.games > 1 ? 's' : ''}</small></span>
    <span className="crew">{s.members.map((m) => <span key={m.key}><Who k={m.key} />{m.wins}–{m.losses} <Net v={m.rrGames ? m.rr : null} unit="" /></span>)}</span></div>)}</div>
    {list.length > n && <button type="button" className="btn wide" onClick={() => setN(n + 12)}>Plus de sessions</button>}</>;
}

/* Une case par jour. L'intensité compte les parties, la teinte ne change pas. */
function Activity({ a, ps, Who }) {
  const [tip, setTip] = useState(null), rows = ps.filter((p) => a.days.some((d) => a.cells[p.key + '|' + d]));
  if (!rows.length) return null;
  return <Section title="Activité" right={<small className="tipline">{tip}</small>}><div className="scroll"><div className="heat" style={{ '--n': a.days.length }} onPointerLeave={() => setTip(null)}>
    {rows.map((p) => <div key={p.key}><Who k={p.key} />{a.days.map((d) => { const c = a.cells[p.key + '|' + d]; return <i key={d} style={c ? { '--v': 0.18 + 0.82 * (c.n / a.max) } : undefined} className={c ? 'on' : ''} onPointerEnter={() => setTip(c ? `${p.member.name}, ${fmtDay(new Date(d + 'T12:00').getTime())} : ${c.n} partie${c.n > 1 ? 's' : ''}, ${c.rr >= 0 ? '+' : '−'}${Math.abs(c.rr)} RR` : null)} />; })}</div>)}
  </div></div></Section>;
}
