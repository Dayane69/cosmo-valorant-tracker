import { useEffect, useMemo, useState } from 'react';
import { isFFA, modeFr, perfVal, psGradeFr, PS_ARROW, PS_AXES, resultWord, scoreText } from '../core/match.js';
import { tierFr } from '../core/assets.js';
import { fmtDur } from '../core/util.js';
import { findPerson, loadMatch, player } from '../data.js';
import { keyOf } from '../core/pack.js';
import { go, profilePath } from '../router.js';
import { Agent, Ago, Empty, Figures, Loading, Modal, RR, Rank, Score, Tabs, Weapon, cx, dec, int, mapBg, pct } from './bits.jsx';

const CEREMONY = { Ace: 'Ace', TeamAce: 'Team ace', Clutch: 'Clutch', Flawless: 'Parfait', Closer: 'Closer', Thrifty: 'Thrifty' };
const ENDS = { Elimination: 'Élimination', Detonate: 'Spike explosée', Defuse: 'Spike désamorcée', 'Round timer expired': 'Temps écoulé', Surrendered: 'Abandon' };

export function MatchModal({ p, M, onClose }) {
  const [full, setFull] = useState(null), [error, setError] = useState(null), [tab, setTab] = useState('score'), [detail, setDetail] = useState(null);
  useEffect(() => {
    let on = true;
    loadMatch(M.id, M.region || p.region, p.member).then((d) => on && setFull(d), (e) => on && setError(e.message));
    return () => { on = false; };
  }, [M.id]);
  const m = full || M, f = full && full.facts;
  const tabs = [['score', 'Scores'], f && ['rounds', 'Rounds'], f && ['me', p.member.name], f && f.duels.length > 0 && ['duels', 'Duels']].filter(Boolean);
  return (
    <Modal onClose={onClose} label={`${M.map}, ${resultWord(M, true)}`} className="match-modal">
      <div className={cx('mhead', M.result)} style={mapBg(M.map)}>
        <div><h2>{M.map}</h2><p>{modeFr(M.mode)} · <Ago ms={M.startedMs} />{m.durMs ? ' · ' + fmtDur(m.durMs) : ''}</p></div>
        <div className="mscore">{isFFA(M) ? resultWord(m) : scoreText(M)}</div>
        <div className="mside"><RR rr={M.rr} unit /><Score v={(full && full.me ? full.me : M.me).score100} big onClick={() => setDetail(full && full.me ? full.me : M.me)} /></div>
      </div>
      {error && <Empty>{error}</Empty>}
      {!full && !error && <Loading />}
      {full && <>
        <Tabs value={tab} onChange={setTab} items={tabs} />
        {tab === 'score' && <Scoreboard M={full} p={p} onScore={setDetail} />}
        {tab === 'rounds' && <Rounds f={f} />}
        {tab === 'me' && <Mine M={full} f={f} />}
        {tab === 'duels' && <Duels f={f} />}
      </>}
      {detail && <ScoreModal line={detail} onClose={() => setDetail(null)} />}
    </Modal>
  );
}

function Scoreboard({ M, p, onScore }) {
  const lines = M.lines, hasPS = lines.some((l) => l.ps != null);
  const groups = {};
  if (M.party || lines.length) M.players.forEach((x, i) => { if (x.party_id) (groups[x.party_id] ||= []).push(i); });
  const partyNo = {}; let n = 0;
  Object.values(groups).forEach((g) => { if (g.length > 1) { n++; g.forEach((i) => { partyNo[i] = n; }); } });
  const row = (l) => {
    const i = lines.indexOf(l), who = findPerson(l.name, l.tag), me = keyOf(l) === p.key, mate = who && !me ? player(keyOf(who)) : null, rr = me ? null : mate && mate.byId(M.id) && mate.byId(M.id).rr;
    const open = who && !who.guest && !me ? () => go(profilePath(who)) : null;
    return (
      <tr key={i} className={cx(me && 'me', who && 'ours')}>
        <th scope="row"><span className="who"><Agent name={l.agent} size={32} /><Rank id={l.tierId} name={l.tierName} size={24} />
          {open ? <button type="button" className="name" onClick={open}>{l.name}</button> : <span className="name">{l.name}<small>#{l.tag}</small></span>}
          {l.mvp && <span className="chip">MVP</span>}{partyNo[i] && <span className={'party p' + partyNo[i]} title={`Groupe ${partyNo[i]}`} />}{rr && <RR rr={rr} />}</span></th>
        <td><Score v={l.score100} onClick={() => onScore(l)} /></td>
        <td>{hasPS ? int(l.ps) : l.acs}</td><td className="k">{l.k}/{l.d}/{l.a}</td>
        <td className={l.k >= l.d ? 'up' : 'dn'}>{l.k > l.d ? '+' : ''}{String(l.k - l.d).replace('-', '−')}</td><td>{l.hs} %</td><td>{l.adr}</td><td>{l.kast != null ? l.kast + ' %' : '—'}</td>
      </tr>
    );
  };
  const by = (list) => [...list].sort((a, b) => b.score100 - a.score100);
  let teams;
  if (M.ffa) teams = [['', [...lines].sort((a, b) => b.k - a.k)]];
  else if (M.multi) teams = [...new Set(lines.map((l) => l.team))].sort((a, b) => (b === M.myTeamId) - (a === M.myTeamId)).map((id) => { const t = M.multi.teams.find((x) => x.id === id); return [`${id === M.myTeamId ? 'Ton équipe' : 'Équipe'}${t ? ` · ${t.won}–${t.lost}` : ''}`, by(lines.filter((l) => l.team === id))]; });
  else teams = [[`Ton équipe · ${M.myScore}`, by(lines.filter((l) => l.team === M.myTeamId))], [`En face · ${M.oppScore}`, by(lines.filter((l) => l.team !== M.myTeamId))]];
  return <div className="scroll"><table className="board">
    <thead><tr><th /><th>Indice</th><th>{hasPS ? 'Perf' : 'ACS'}</th><th>K/D/A</th><th>+/−</th><th>HS</th><th>ADR</th><th>KAST</th></tr></thead>
    {teams.map(([label, list], i) => <tbody key={i} className={i ? 'foe' : 'ally'}>{label && <tr className="team"><th colSpan="8">{label}</th></tr>}{list.map(row)}</tbody>)}
  </table></div>;
}

function Rounds({ f }) {
  const [n, setN] = useState(1), r = f.timeline.find((x) => x.n === n) || f.timeline[0];
  const most = Math.max(1, ...f.timeline.map((x) => x.myKills));
  return <>
    <div className="rounds" role="listbox" aria-label="Rounds">{f.timeline.map((x) => (
      <button key={x.n} type="button" role="option" aria-selected={x.n === r.n} className={cx(x.won ? 'w' : 'l', x.n === r.n && 'on', (x.n === 13 || x.n === 25) && 'half')} onClick={() => setN(x.n)} title={`Round ${x.n}`}>
        <i style={{ height: (x.myKills / most) * 100 + '%' }} /><b>{x.myKills || ''}</b><small>{x.n}</small></button>))}</div>
    <div className="round">
      <h3 className={r.won ? 'up' : 'dn'}>Round {r.n} · {ENDS[r.result] || r.result}{CEREMONY[r.ceremony] && <span className="chip">{CEREMONY[r.ceremony]}</span>}</h3>
      <p>{r.loadout} crédits{r.weapon && <> · <Weapon name={r.weapon} /></>} · {r.myDmg} dégâts{r.plant && ` · spike ${r.plant.site} par ${r.plant.by}`}{r.defuse && ` · désamorcée par ${r.defuse.by}`}{r.afk && ' · AFK'}</p>
      <ol className="kills">{r.kills.map((k, i) => <li key={i} className={cx(k.mine && 'mine', k.onMe && 'onme')}><time>{Math.round(k.t / 1000)} s</time><b className={k.killerAlly ? 'ally' : 'foe'}>{k.killer}</b><Weapon name={k.weapon} /><b className={k.victimAlly ? 'ally' : 'foe'}>{k.victim}</b></li>)}</ol>
    </div>
  </>;
}

function Mine({ M, f }) {
  const me = M.me, multi = Object.keys(f.multi).sort().reverse(), P = f.precision, axes = me.psR ? PS_AXES.filter(([k]) => me.psR[k]) : [];
  const half = (a, b) => { const r = f.timeline.slice(a, b); return r.length ? `${r.filter((x) => x.won).length}–${r.filter((x) => !x.won).length}` : null; };
  const eco = f.economy.buckets, cell = (b) => (b.n ? [`${b.won}/${b.n}`] : ['—']);
  return <div className="mine">
    {me.ps != null && <div className="ps"><div className="psn"><b>{me.ps}</b><small>/500</small>{me.psGrade && <span>{psGradeFr(me.psGrade)}</span>}</div>
      <ul>{axes.map(([k, label]) => { const [arrow, tone] = PS_ARROW[me.psR[k]] || ['·', 'flat']; return <li key={k} className={tone}><i>{arrow}</i>{label}</li>; })}</ul></div>}
    <Figures items={[['First bloods', f.firstBloods], ['First deaths', f.firstDeaths], ['Clutchs', f.clutches, f.clutchKinds.join(', ') || null], ['Multikills', multi.length ? multi.map((k) => `${f.multi[k]}×${k}K`).join(' ') : '—'], ['Spikes', f.plants, f.defuses ? `${f.defuses} désamorcée${f.defuses > 1 ? 's' : ''}` : null], ['1re mi-temps', half(0, 12) || '—'], half(12, 24) && ['2e mi-temps', half(12, 24)], half(24) && ['Prolongations', half(24)]]} />
    <div className="two">
      <div><h3>Armes</h3><ul className="bars">{f.weapons.map((w) => <li key={w.name}><Weapon name={w.name || 'Autre'} /><i><s style={{ width: (w.kills / f.weapons[0].kills) * 100 + '%' }} /></i><b>{w.kills}</b></li>)}</ul></div>
      <div><h3>Précision</h3>{P.total > 0 && <><div className="stack"><i className="h" style={{ flexGrow: P.head }} /><i className="b" style={{ flexGrow: P.body }} /><i className="g" style={{ flexGrow: P.leg }} /></div><p className="legend"><span><i className="h" />Tête {pct((P.head / P.total) * 100)}</span><span><i className="b" />Corps {pct((P.body / P.total) * 100)}</span><span><i className="g" />Jambes {pct((P.leg / P.total) * 100)}</span></p></>}
        <Figures items={[['Eco', ...cell(eco.eco)], ['Demi', ...cell(eco.half)], ['Full buy', ...cell(eco.full)], ['Util. / round', dec(f.abilities.perRound, 1)], ['Ultimes', f.abilities.ult]]} /></div>
    </div>
  </div>;
}

function Duels({ f }) {
  const max = Math.max(1, ...f.duels.flatMap((d) => [d.dealt, d.received]));
  return <table className="duels"><thead><tr><th /><th>Infligés</th><th>Subis</th></tr></thead><tbody>{f.duels.map((d) => <tr key={d.name + d.tag}><th scope="row">{d.name}</th>
    <td><i className="out" style={{ width: (d.dealt / max) * 78 + '%' }} />{d.dealt}</td><td><i className="in" style={{ width: (d.received / max) * 78 + '%' }} />{d.received}</td></tr>)}</tbody></table>;
}

/* D'où vient un indice : chaque critère, son poids, et ce qu'il rapporte. */
export function ScoreModal({ line, onClose }) {
  const d = line.detail;
  if (!d) return null;
  return <Modal onClose={onClose} label="Détail de l'indice" className="small">
    <div className="shead"><Score v={d.score} big /><div><h2>{line.name}</h2><p>{line.agent} · {line.k}/{line.d}/{line.a}</p></div></div>
    <table className="detail"><tbody>
      {d.parts.map((x) => <tr key={x.key} title={x.hint}><th scope="row">{x.label}</th><td>{x.fmt(x.raw)}</td><td className="bar"><i style={{ width: x.n + '%' }} /></td><td>{dec(x.n * x.w, 1)}</td></tr>)}
      {d.adj.map((a) => <tr key={a.label} className="adj" title={a.note}><th scope="row" colSpan="3">{a.label}</th><td className={a.delta >= 0 ? 'up' : 'dn'}>{a.delta >= 0 ? '+' : '−'}{dec(Math.abs(a.delta), 1)}</td></tr>)}
    </tbody></table>
  </Modal>;
}
