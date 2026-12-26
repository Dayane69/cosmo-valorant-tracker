import { useState } from 'react';
import { SEASONS, TIER_BY_NUM, actWindowOf, tierFr, tierNumOf, tierShort } from './core/assets.js';
import { goalPlan, goalTierOptions } from './core/goals.js';
import { api, local, pull, useStore } from './data.js';
import { Figures, Rank, Section, dec, pct, plural } from './ui/bits.jsx';
import { AskCode } from './ui/AskCode.jsx';

export const GOAL_STATE = { reached: ['Atteint', 'up'], ontrack: ['Dans les temps', 'up'], behind: ['En retard', 'dn'], unknown: ['Trop tôt pour dire', ''] };
export const planOf = (p, goal) => goal && goalPlan({ series: p.series, matches: p.matches, goal, act: actWindowOf(SEASONS, Date.now()), now: Date.now(), byNum: TIER_BY_NUM, offset: p.offset });

export function GoalBar({ plan }) {
  const span = Math.max(1, plan.targetElo - plan.startElo);
  return <div className="goalbar"><i style={{ width: plan.progress * 100 + '%' }} />{plan.steps.filter((s) => s.elo > plan.startElo && s.elo < plan.targetElo).map((s) => <s key={s.elo} style={{ left: ((s.elo - plan.startElo) / span) * 100 + '%' }}><small>{tierShort(s.name)}</small></s>)}</div>;
}

export function Goal({ p, act }) {
  const goals = useStore((s) => s.squad.goals), [edit, setEdit] = useState(false), [ask, setAsk] = useState(null), [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  if (!act || p.member.guest || p.member.outside) return null;
  const g = goals[p.key], mine = g && g.act === act ? g : null, plan = planOf(p, mine);
  const last = p.series.at(-1), cur = last && last.tier ? last.tier.name : '';
  const save = async (tier, note) => {
    if (!local.code()) return setAsk({ tier, note });
    setBusy(true); setErr(null);
    try { const d = await api('goals', { method: 'POST', body: { name: p.member.name, tag: p.member.tag, act, tier, note } }); await pull(d.v); setEdit(false); }
    catch (e) { if (e.status === 401) { local.setCode(''); setAsk({ tier, note }); } else setErr(e.message); }
    setBusy(false);
  };
  const opts = goalTierOptions(cur);
  return (
    <Section title="Objectif de l'acte" right={<button type="button" className="btn small" onClick={() => setEdit(!edit)}>{edit ? 'Fermer' : mine ? 'Modifier' : 'Fixer'}</button>}>
      {edit && <form className="goalform" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save(f.get('tier'), f.get('note')); }}>
        <div className="picks">{opts.map((t, i) => <label key={t} title={tierFr(t)}><input type="radio" name="tier" value={t} defaultChecked={mine ? mine.tier.toLowerCase() === t.toLowerCase() : i === 0} /><Rank id={tierNumOf(t, TIER_BY_NUM)} name={t} size={34} /><span>{tierShort(t)}</span></label>)}</div>
        <input name="note" className="field" maxLength="140" placeholder="Un mot (facultatif)" defaultValue={mine ? mine.note : ''} aria-label="Note" />
        <button className="btn main" disabled={busy}>Enregistrer</button>
        {mine && <button type="button" className="btn" disabled={busy} onClick={() => save('', '')}>Retirer</button>}
        {err && <p className="err">{err}</p>}
      </form>}
      {plan && !edit && <>
        <div className="goalhead"><Rank name={plan.curTier} size={34} text /><GoalBar plan={plan} /><Rank name={plan.tier} size={34} text /></div>
        <Figures items={[
          ['Reste', plan.remaining > 0 ? `${Math.round(plan.remaining)} RR` : 'Atteint', plan.status !== 'reached' && <span key="s" className={GOAL_STATE[plan.status][1]}>{GOAL_STATE[plan.status][0]}</span>],
          plan.daysLeft != null && ['Fin de l\'acte', plural(Math.ceil(plan.daysLeft), 'jour'), plan.rrPerDay ? `${dec(plan.rrPerDay, 1)} RR par jour` : null],
          plan.enough && ['Rythme', `${dec(plan.pace, 1)} / jour`, `${plan.netPer >= 0 ? '+' : '−'}${dec(Math.abs(plan.netPer), 1)} RR par partie`],
          plan.reqWr != null && ['Winrate requis', plan.reqWr > 1 ? '> 100 %' : pct(Math.max(0, plan.reqWr) * 100), `actuel ${pct(plan.wr * 100)}`],
          plan.enough && plan.netPer > 0 && plan.projTier && ['Projection', tierShort(plan.projTier), `${plan.projRR} RR`],
          plan.next && plan.next.wins && [tierShort(plan.next.name), plural(plan.next.wins, 'victoire'), `${Math.round(plan.next.rr)} RR`],
        ]} />
        {(plan.picks.bestAgent || plan.picks.bestMap || plan.picks.worstMap || plan.picks.worstAgent) && <ul className="tags">{[['bestAgent', 'up'], ['bestMap', 'up'], ['worstAgent', 'dn'], ['worstMap', 'dn']].filter(([k]) => plan.picks[k]).map(([k, c]) => <li key={k}><b>{plan.picks[k].k}</b> <span className={c}>{plan.picks[k].per > 0 ? '+' : '−'}{dec(Math.abs(plan.picks[k].per), 1)} RR</span> par partie</li>)}</ul>}
        {plan.levers.length > 0 && <ul className="tags">{plan.levers.map((l) => <li key={l.k}><b>{l.lab}</b> <span className="up">{dec(l.w, l.dec)}{l.unit}</span> en victoire, <span className="dn">{dec(l.l, l.dec)}{l.unit}</span> en défaite</li>)}</ul>}
        {plan.note && <blockquote>{plan.note}</blockquote>}
      </>}
      {ask && <AskCode onClose={() => setAsk(null)} onDone={() => { const a = ask; setAsk(null); save(a.tier, a.note); }} />}
    </Section>
  );
}
