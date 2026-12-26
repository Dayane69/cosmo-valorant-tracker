import { useEffect, useMemo, useState } from 'react';
import { STACK_LABEL, analyzeSession, rankedOnly, sessionBaseline, sessionComposition, sessionSquadReport } from './core/sessions.js';
import { modeFr, perfAgg, perfVal } from './core/match.js';
import { fmtDay, fmtDur, fmtHM } from './core/util.js';
import { loadMatch, squadIndex, getState } from './data.js';
import { go, profilePath } from './router.js';
import { Agent, Figures, Modal, Net, RR, Score, cx, dec, int, minus, pct } from './ui/bits.jsx';
import { MatchModal } from './ui/MatchModal.jsx';

export const compOf = (p, s) => sessionComposition(s.matches, getState().squad ? squadIndex() : {}, p.key);
export const compLabel = (c) => c.label + (c.mates.length ? ' avec ' + c.mates.map((m) => m.name).join(', ') : '');
export const shareLink = (p, s, gap = 120) => `${window.location.origin}/?s=${encodeURIComponent(`${p.member.name}#${p.member.tag}`)}&t=${s.startMs}&g=${gap}`;

/* Écart avec l'habitude du joueur, dit en un mot court. */
const vs = (v, b, d = 0) => { if (v == null || b == null) return null; const x = v - b; if (!Number(Math.abs(x).toFixed(d))) return 'comme d\'habitude'; return <span className={x > 0 ? 'up' : 'dn'}>{x > 0 ? '+' : '−'}{d ? dec(Math.abs(x), d) : Math.round(Math.abs(x))}</span>; };

export function SessionModal({ p, s, gap, onClose }) {
  const [full, setFull] = useState({}), [open, setOpen] = useState(null), [copied, setCopied] = useState(false);
  // Le détail des parties (clutchs, éco, first bloods) enrichit l'analyse dès qu'il arrive.
  useEffect(() => {
    let on = true;
    (async () => { for (const M of s.matches.slice(-12)) { const d = await loadMatch(M.id, M.region || p.region, p.member).catch(() => null); if (!on) return; if (d && d.me) setFull((f) => ({ ...f, [M.id]: { ...M, facts: d.facts, party: d.party, durMs: d.durMs } })); } })();
    return () => { on = false; };
  }, [s.key]);
  const rich = useMemo(() => ({ ...s, matches: s.matches.map((M) => full[M.id] || M) }), [s, full]);
  const base = useMemo(() => sessionBaseline(s, rankedOnly(p.matches)), [s, p]);
  const A = useMemo(() => analyzeSession(rich, { baseline: base }), [rich, base]);
  const st = A.st, comp = compOf(p, s), squad = sessionSquadReport(rich, getState().squad ? squadIndex() : {}, p.key, p.member);
  const url = shareLink(p, s, gap), games = s.matches.filter((M) => M.me), pa = perfAgg(st);
  const share = async () => {
    try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ url }); else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1600); } } catch { /* annulé */ }
  };
  return (
    <Modal onClose={onClose} label={'Session, ' + fmtDay(s.startMs)} className="session">
      <div className="shead">
        <Score v={st.index} big />
        <div><h2>{A.verdict.word.charAt(0) + A.verdict.word.slice(1).toLowerCase()}</h2><p>{fmtDay(s.startMs)}, {fmtHM(s.startMs)} – {fmtHM(s.endMs)} · {fmtDur(s.durationMs)} · {compLabel(comp)}</p></div>
        <button type="button" className="btn" onClick={share}>{copied ? 'Lien copié' : 'Partager'}</button>
      </div>
      <div className="flow">{games.map((M) => <button key={M.id} type="button" className={M.result} onClick={() => setOpen(M)} title={`${M.map} ${M.myScore}–${M.oppScore}`}><b>{M.me.score100}</b><i style={{ height: Math.max(6, M.me.score100) + '%' }} /></button>)}</div>
      <Figures items={[
        ['Bilan', `${st.wins}–${st.losses}`, st.winrate != null && pct(st.winrate)],
        ['RR', <Net key="n" v={st.rrNet} unit="" />, st.rrBonus ? `dont ${minus(st.rrBonus)} de palier` : null],
        [pa.ps ? 'Perf' : 'ACS', int(pa.v), base && (pa.ps ? base.psN : true) ? vs(pa.v, pa.ps ? base.ps : base.acs) : null],
        ['K/D', dec(st.kd), base && vs(st.kd, base.kd, 2)], ['ADR', int(st.adr), base && vs(st.adr, base.adr)], ['HS', pct(st.hs), base && vs(st.hs, base.hs)],
        st.kast != null && ['KAST', pct(st.kast), base && vs(st.kast, base.kast)],
      ]} />
      <div className="points">
        {[['Points forts', A.good, 'good'], ['Points faibles', A.bad, 'bad'], ['À travailler', A.tips, 'todo']].filter(([, l]) => l.length).map(([t, l, c]) => <div key={t} className={c}><h3>{t}</h3><ul>{l.map((x) => <li key={x.title}><b>{x.title}</b><span>{x.text}</span></li>)}</ul></div>)}
      </div>
      {squad.length > 1 && <div className="scroll"><table className="board">
        <thead><tr><th /><th>Indice</th><th>Parties</th><th>V–D</th><th>Perf</th><th>K/D</th><th>RR</th></tr></thead>
        <tbody>{squad.map((r) => { const v = perfAgg(r.st); return <tr key={r.key} className={cx(r.self && 'me')}><th scope="row">{r.self || r.guest ? <span className="name">{r.name}</span> : <button type="button" className="name" onClick={() => go(profilePath(r))}>{r.name}</button>}</th>
          <td><Score v={r.st.index} /></td><td>{r.n}</td><td>{r.st.wins}–{r.st.losses}</td><td>{int(v.v)}</td><td>{dec(r.st.kd)}</td><td><Net v={r.st.rrNet} unit="" /></td></tr>; })}</tbody>
      </table></div>}
      <div className="scroll"><table className="board games">
        <thead><tr><th /><th>Score</th><th>K/D/A</th><th>Perf</th><th>Indice</th><th>RR</th></tr></thead>
        <tbody>{games.map((M) => <tr key={M.id} onClick={() => setOpen(M)}><th scope="row"><span className="who"><Agent name={M.me.agent} size={30} /><button type="button" className="name">{M.map}<small>{fmtHM(M.startedMs)}</small></button></span></th>
          <td className={M.result === 'w' ? 'up' : 'dn'}>{M.myScore}–{M.oppScore}</td><td>{M.me.k}/{M.me.d}/{M.me.a}</td><td>{perfVal(M.me).v}</td><td><Score v={M.me.score100} /></td><td><RR rr={M.rr} /></td></tr>)}</tbody>
      </table></div>
      {open && <MatchModal p={p} M={open} onClose={() => setOpen(null)} />}
    </Modal>
  );
}
