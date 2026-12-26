import { useEffect, useMemo, useState } from 'react';
import { TIER_BY_NUM, actWindowOf, SEASONS, tierFr } from './core/assets.js';
import { bestStreak, buildSessions, findSessionAt, sessionRecords, sessionStats } from './core/sessions.js';
import { filterByMode, groupStats } from './core/stats.js';
import { perfAgg } from './core/match.js';
import { fmtDay, fmtHM, seasonLabel } from './core/util.js';
import { findPerson, getState, loadOutside, local, members, player, squadIndex, useStore } from './data.js';
import { keyOf } from './core/pack.js';
import { mark, profilePath, link } from './router.js';
import { Card, rankOf } from './ui/Card.jsx';
import { cardStats } from './Home.jsx';
import { Chart } from './ui/Chart.jsx';
import { MatchList } from './ui/MatchList.jsx';
import { MatchModal } from './ui/MatchModal.jsx';
import { Goal } from './Goal.jsx';
import { SessionModal, compLabel, compOf } from './Session.jsx';
import { Empty, Figures, Loading, Net, Rank, Score, Section, Select, Tabs, dec, int, pct, plural, usePref } from './ui/bits.jsx';

export const lineOf = (p, color, act = 'all', n = 0) => {
  let s = p.series.filter((e) => e.elo != null && (act === 'all' || e.season === act));
  if (n) s = s.slice(-n);
  return { key: p.key, name: p.member.name, color, pts: s.map((e) => { const M = p.byId(e.id); return { t: e.ts, elo: e.elo, rr: e.rr, change: e.change, tier: e.tier.name, id: e.id, label: M ? `${M.map} ${M.myScore}–${M.oppScore}` : '' }; }) };
};

export function Profile({ id, session }) {
  const squad = useStore((s) => s.squad), [out, setOut] = useState(null), [err, setErr] = useState(null);
  useStore((s) => s.meta);
  const who = squad && findPerson(id.name, id.tag), key = who ? keyOf(who) : keyOf(id);
  const p = (who && player(key)) || (out && out.key === key ? out : null);
  useEffect(() => {
    if (!squad || who || p) return;
    setErr(null);
    if (!local.ownKey()) return setErr('nokey');
    loadOutside(`${id.name}#${id.tag}`).then(setOut, (e) => setErr(e.message));
  }, [squad, key]);
  useEffect(() => { document.title = `${id.name} · Cosmo Tracker`; return () => { document.title = 'Cosmo Tracker'; }; }, [id.name]);
  if (err) return <main><Empty>{err === 'nokey' ? <>Ce joueur n'est pas dans la squad. <a {...link('/reglages')}>Ajoute ta clé HenrikDev</a> pour ouvrir son profil.</> : err}</Empty></main>;
  if (!p) return <main><Loading /></main>;
  return <Sheet key={p.key} p={p} session={session} />;
}

function Sheet({ p, session }) {
  const [tab, setTab] = useState(session ? 'sessions' : new URLSearchParams(window.location.search).get('vue') || 'apercu'), [flip, setFlip] = useState(false);
  const pick = (t) => { setTab(t); mark(profilePath(p.member) + (t === 'apercu' ? '' : '?vue=' + t)); };
  const acts = useMemo(() => { const f = {}; p.matches.forEach((M) => { if (M.season) f[M.season] = Math.max(f[M.season] || 0, M.startedMs); }); return Object.keys(f).sort((a, b) => f[b] - f[a]); }, [p]);
  const rank = rankOf(p), peak = p.info.peak, stats = cardStats(p);
  return (
    <main className="profile">
      <aside>
        <button type="button" className="hero" style={{ viewTransitionName: 'card' }} onClick={() => setFlip(!flip)} aria-label="Retourner la carte"><Card p={p} stats={stats} big flipped={flip} tilt={9} back={<Back p={p} />} /></button>
        <div className="ranks">
          {rank && <div><Rank id={rank.id} name={rank.name} size={46} /><div><b>{tierFr(rank.name)}</b><span className="meter"><i style={{ width: Math.min(100, rank.rr || 0) + '%' }} /></span><small>{rank.rr} RR{p.info.lb ? ` · n° ${p.info.lb}` : ''}</small></div></div>}
          {peak && <div><Rank id={peak.id} name={peak.name} size={46} /><div><b>{tierFr(peak.name)}</b><small>Meilleur rang{peak.act ? `, ${seasonLabel(peak.act)}` : ''}</small></div></div>}
        </div>
      </aside>
      <div className="sheet">
        <h1>{p.member.name}<small>#{p.member.tag}</small></h1>
        <Tabs value={tab} onChange={pick} items={[['apercu', 'Aperçu'], ['parties', 'Parties'], ['sessions', 'Sessions'], ['stats', 'Stats']]} />
        {!p.matches.length ? <Empty>Aucune partie pour l'instant.</Empty>
          : tab === 'parties' ? <Matches p={p} /> : tab === 'sessions' ? <Sessions p={p} open={session} /> : tab === 'stats' ? <Stats p={p} acts={acts} /> : <Overview p={p} acts={acts} onAll={() => pick('parties')} />}
      </div>
    </main>
  );
}

function Back({ p }) {
  const r = p.ranked, best = r.reduce((a, M) => (!a || M.me.score100 > a.me.score100 ? M : a), null), kills = p.matches.filter((M) => !M.ffa && /competitive|unrated/i.test(M.mode)).reduce((a, M) => (!a || M.me.k > a.me.k ? M : a), null), streak = bestStreak(r), agent = groupStats(r, (M) => M.me.agent)[0];
  const rows = [['Parties', r.length], agent && ['Agent', `${agent.name} · ${agent.count}`], best && ['Meilleur indice', best.me.score100], kills && ['Record de kills', kills.me.k], streak && ['Série', `${streak.n} victoires`], p.info.level && ['Niveau', p.info.level]].filter(Boolean);
  return <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

function Overview({ p, acts, onAll }) {
  const act = acts[0] || null, win = actWindowOf(SEASONS, Date.now());
  const st = useMemo(() => sessionStats(act ? p.ranked.filter((M) => M.season === act) : p.ranked), [p, act]), pa = perfAgg(st);
  return <>
    {st.n > 0 && <Section title={act ? seasonLabel(act) : 'Classé'} right={win && <small>{plural(Math.ceil((win.end - Date.now()) / 864e5), 'jour')} avant la fin</small>}>
      <Figures items={[['Indice', <Score key="s" v={st.index} />], ['Bilan', `${st.wins}–${st.losses}`, pct(st.winrate)], ['RR', <Net key="n" v={st.rrNet} unit="" />], [pa.ps ? 'Perf' : 'ACS', int(pa.v)], ['K/D', dec(st.kd)], ['HS', pct(st.hs)], st.kast != null && ['KAST', pct(st.kast)]]} />
    </Section>}
    <Curve p={p} acts={acts} />
    <Goal p={p} act={act} />
    <Section title="Dernières parties" right={<button type="button" className="btn small" onClick={onAll}>Toutes</button>}><MatchList p={p} list={(p.ranked.length ? p.ranked : p.matches).slice(0, 5)} /></Section>
  </>;
}

function Curve({ p, acts }) {
  const [span, setSpan] = usePref('span', '50'), [vs, setVs] = useState(''), [open, setOpen] = useState(null);
  const squad = getState().squad, rrActs = acts.filter((a) => p.series.some((e) => e.season === a));
  const series = useMemo(() => {
    const own = /^e\d/.test(span) ? lineOf(p, '#9fe0ea', span) : lineOf(p, '#9fe0ea', 'all', Number(span) || 0);
    if (!vs) return [own];
    const o = lineOf(player(vs), '#d98a5b'), t0 = own.pts.length ? own.pts[0].t : 0;
    return [own, { ...o, pts: o.pts.filter((x) => x.t >= t0) }];
  }, [p, span, vs]);
  if (p.series.length < 2) return null;
  return (
    <Section title="Progression" right={<>
      {squad && <Select label="Comparer" value={vs} onChange={setVs} items={[['', 'Comparer'], ...members().filter((m) => m.key !== p.key && m.series.length > 1).map((m) => [m.key, m.member.name])]} />}
      <Select label="Période" value={/^e\d/.test(span) && !rrActs.includes(span) ? 'all' : span} onChange={setSpan} items={[['20', '20 parties'], ['50', '50 parties'], ...rrActs.map((a) => [a, seasonLabel(a)]), ['all', 'Tout']]} /></>}>
      {vs && <p className="legend">{series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.name}</span>)}</p>}
      <Chart series={series} byGame={!vs} offset={p.offset} height={290} onPick={(pt) => { const M = p.byId(pt.id); if (M) setOpen(M); }} />
      {open && <MatchModal p={p} M={open} onClose={() => setOpen(null)} />}
    </Section>
  );
}

function Matches({ p }) {
  const [mode, setMode] = usePref('mode', 'competitive'), list = useMemo(() => filterByMode(p.matches, mode), [p, mode]);
  return <Section title={plural(list.length, 'partie')} right={<Tabs small value={mode} onChange={setMode} items={[['competitive', 'Classé'], ['unrated', 'Non classé'], ['deathmatch', 'Combat à mort'], ['other', 'Autres'], ['all', 'Tout']]} />}>
    {list.length ? <MatchList key={mode} p={p} list={list} /> : <Empty>Aucune partie dans ce mode.</Empty>}</Section>;
}

function Sessions({ p, open: target }) {
  const [gap, setGap] = usePref('gap', 120), [days, setDays] = useState(0), [crew, setCrew] = useState(false), [n, setN] = useState(12);
  const g = (target && target.gap) || gap, all = useMemo(() => buildSessions(p.ranked, g * 60000), [p, g]);
  const [open, setOpen] = useState(() => (target ? findSessionAt(all, target.ts) : null)), [lost] = useState(target && !open);
  const recs = useMemo(() => sessionRecords(all.filter((s) => !days || s.startMs > Date.now() - days * 864e5), { squadIndex: getState().squad ? squadIndex() : {}, selfKey: p.key }), [all, days]);
  const list = crew ? all.filter((s) => compOf(p, s).mates.length) : all;
  if (!all.length) return <Empty>Aucune partie classée.</Empty>;
  return <>
    {lost && <p className="err">Cette session n'est plus dans l'historique.</p>}
    {recs.length > 0 && <Section title="Records" right={<Tabs small value={days} onChange={setDays} items={[[30, '30 j'], [90, '90 j'], [0, 'Tout']]} />}>
      <div className="records">{recs.map((r) => <button key={r.key} type="button" onClick={() => setOpen(r.session)}><span>{r.label}</span><b>{String(r.value).replace('-', '−')}</b><small>{r.sub}</small></button>)}</div></Section>}
    <Section title={plural(list.length, 'session')} right={<><Select label="Pause qui sépare deux sessions" value={g} onChange={(v) => setGap(Number(v))} items={[[60, 'Pause d\'1 h'], [90, 'Pause d\'1 h 30'], [120, 'Pause de 2 h'], [180, 'Pause de 3 h'], [240, 'Pause de 4 h']]} /><Tabs small value={crew} onChange={setCrew} items={[[false, 'Toutes'], [true, 'En squad']]} /></>}>
      <div className="sessions">{list.slice(0, n).map((s) => { const st = sessionStats(s.matches), c = compOf(p, s); return (
        <button key={s.key} type="button" onClick={() => setOpen(s)}>
          <span className="what"><b>{fmtDay(s.startMs)}</b><small>{fmtHM(s.startMs)} – {fmtHM(s.endMs)} · {compLabel(c)}</small></span>
          <span className="pips">{s.matches.slice(-12).map((M) => <i key={M.id} className={M.result} />)}</span>
          <span className="res">{st.wins}–{st.losses}</span><Net v={st.rrNet} unit="" /><Score v={st.index} />
        </button>); })}</div>
      {list.length > n && <button type="button" className="btn wide" onClick={() => setN(n + 24)}>Plus de sessions</button>}
    </Section>
    {open && <SessionModal p={p} s={open} gap={g} onClose={() => { setOpen(null); if (target) mark(profilePath(p.member) + '?vue=sessions'); }} />}
  </>;
}

function Stats({ p, acts }) {
  const [act, setAct] = useState('all'), [mode, setMode] = usePref('mode', 'competitive');
  const list = useMemo(() => filterByMode(p.matches, mode).filter((M) => act === 'all' || M.season === act), [p, act, mode]);
  const peaks = useMemo(() => acts.map((a) => { const e = p.series.filter((x) => x.season === a && x.elo != null); return e.length ? { a, top: e.reduce((x, y) => (y.elo > x.elo ? y : x)), n: e.length } : null; }).filter(Boolean), [p, acts]);
  const Table = ({ label, rows }) => <div className="scroll"><table className="board plain"><thead><tr><th>{label}</th><th>Parties</th><th>Victoires</th><th>Indice</th><th>K/D</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.name}><th scope="row">{r.name}</th><td>{r.count}</td><td>{r.wr} %</td><td><Score v={r.avgIndice} /></td><td>{dec(r.kd)}</td></tr>)}</tbody></table></div>;
  return <>
    <Section title="Par agent et par map" right={<><Select label="Mode" value={mode} onChange={setMode} items={[['competitive', 'Classé'], ['unrated', 'Non classé'], ['all', 'Tous les modes']]} /><Select label="Acte" value={act} onChange={setAct} items={[['all', 'Tous les actes'], ...acts.map((a) => [a, seasonLabel(a)])]} /></>}>
      {list.length ? <div className="two"><Table label="Agent" rows={groupStats(list, (M) => M.me.agent)} /><Table label="Map" rows={groupStats(list, (M) => M.map)} /></div> : <Empty>Aucune partie avec ces filtres.</Empty>}</Section>
    {peaks.length > 0 && <Section title="Meilleur rang par acte"><div className="peaks">{peaks.map(({ a, top, n }) => <div key={a}><Rank id={top.tier.id} name={top.tier.name} size={44} /><b>{tierFr((TIER_BY_NUM[top.tier.id] || top.tier).name)}</b><small>{seasonLabel(a)} · {plural(n, 'partie')}</small></div>)}</div></Section>}
  </>;
}
