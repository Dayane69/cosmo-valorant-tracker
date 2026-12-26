import { ALERT_TILT, buildSessions, rankedOnly, sessionStats, sessionTrend } from './sessions.js';

export function filterByMode(matches, mode){
  const mainModes = ['competitive', 'unrated', 'deathmatch'];
  if(mode === 'all') return matches;
  if(mode === 'other') return matches.filter(m => !mainModes.includes((m.mode||'').toLowerCase()));
  return matches.filter(m => (m.mode||'').toLowerCase() === mode);
}

export function groupStats(matches, keyFn){
  const groups = {};
  matches.forEach(M => {
    if(!M.me) return;
    const k = keyFn(M);
    if(!k || k === '—' || k === '?') return;
    if(!groups[k]) groups[k] = {count:0, wins:0, scoreSum:0, kSum:0, dSum:0};
    const g = groups[k];
    g.count++;
    if(M.result === 'w') g.wins++;
    g.scoreSum += M.me.score100;
    g.kSum += M.me.k;
    g.dSum += M.me.d;
  });
  return Object.entries(groups).map(([name, g]) => ({
    name,
    count: g.count,
    wr: Math.round(g.wins / g.count * 100),
    avgIndice: Math.round(g.scoreSum / g.count),
    kd: g.kSum / Math.max(g.dSum, 1),
  })).sort((a, b) => b.count - a.count || b.avgIndice - a.avgIndice);
}
/* ===================== LOGIQUE TRIBUNAL & JAUGE ===================== */
// Seuils de PERFORMANCE. L'arc de la jauge en découle directement, pour que la
// position de l'aiguille corresponde toujours à la zone annoncée.
export const TRIB_PERF_HIGH = 72;   // nettement au-dessus de la moyenne (~64 avec la courbe)
export const TRIB_PERF_LOW  = 60;   // nettement en dessous
export const TRIB_STEADY    = 10;   // écart-type au-delà duquel c'est en dents de scie

// L'arc mesure la PERF, pas le verdict : le verdict, lui, croise perf et
export const VERDICTS = {
  CRACKED: { color:'var(--cracked)', line:()=>"Tu es juste trop fort pour ce lobby." },
  UNLUCKY: { color:'var(--unlucky)', line:()=>"Tu as fait ta part. C'est ailleurs que ça a lâché." },
  MOYEN:   { color:'var(--muted)',   line:(good,bad)=> bad
              ? "Tu as fait le taf, sans réussir à renverser quoi que ce soit."
              : (good ? "Correct sans plus — mais le bilan est bon."
                      : "Ni bon ni mauvais. Une fenêtre parfaitement quelconque.") },
  PORTÉ:   { color:'var(--muted)',   line:()=>"Les résultats sont là. Pas grâce à toi." },
  BAD:     { color:'var(--bad)',     line:()=>"Soyons honnêtes : le problème, c'était toi." },
};

export function computeVerdict(matches, n) {
  const gs = rankedOnly((matches||[]).filter(m => m && m.me)).slice(0, n);
  if(!gs.length) return { tier:'?', avg:0, line:'Pas de parties classées trouvées.',
                          pct:'Lance quelques ranked !', color:'var(--muted)' };

  const st = sessionStats(gs);                       // pondéré par les rounds
  const avg = Math.round(st.index || 0);
  const idx = gs.map(g => g.me.score100);
  const m0 = idx.reduce((a,v)=>a+v,0)/idx.length;
  const sd = Math.sqrt(idx.reduce((a,v)=>a+(v-m0)*(v-m0),0)/idx.length);

  // Sessions récentes reconstruites sur la fenêtre analysée : combien sont
  // parties en vrille ? C'est la « régularité » à l'échelle d'une soirée.
  const sessions = buildSessions(gs);
  const tilted = sessions.filter(s => { const t = sessionTrend(s.matches); return t && t.delta <= ALERT_TILT; }).length;

  const resGood = st.rrNet != null ? st.rrNet > 0 : (st.winrate != null && st.winrate >= 55);
  const resBad  = st.rrNet != null ? st.rrNet < 0 : (st.winrate != null && st.winrate <= 45);
  const perfHigh = avg >= TRIB_PERF_HIGH, perfLow = avg < TRIB_PERF_LOW;

  // BAD est réservé à une perf réellement basse : au-dessus de TRIB_PERF_LOW,
  // perdre ne suffit pas à faire de toi le problème.
  let tier;
  if(perfHigh && resBad)      tier = 'UNLUCKY';
  else if(perfHigh)           tier = 'CRACKED';
  else if(perfLow && resGood) tier = 'PORTÉ';
  else if(perfLow)            tier = 'BAD';
  else                        tier = 'MOYEN';

  // Détail : les chiffres qui JUSTIFIENT le verdict, pas une redite.
  const bits = [`indice ${avg}/100`];
  if(st.rrNet != null) bits.push(`${st.rrNet >= 0 ? '+' : ''}${st.rrNet} RR sur ${st.rrGames} partie${st.rrGames>1?'s':''}`);
  else if(st.winrate != null) bits.push(`${Math.round(st.winrate)}% de victoires (${st.wins}V-${st.losses}D)`);
  bits.push(sd <= TRIB_STEADY ? `régulier (σ ${sd.toFixed(0)})` : `en dents de scie (σ ${sd.toFixed(0)})`);
  if(tilted) bits.push(`${tilted} session${tilted>1?'s':''} partie${tilted>1?'s':''} en vrille`);

  const v = VERDICTS[tier];
  return { tier, avg, line: v.line(resGood, resBad), pct: bits.join(' · '), color: v.color,
           rrNet: st.rrNet, winrate: st.winrate, stdev: sd, tilted, sessions: sessions.length };
}
export function computeMemberStats(member, normMatches, n) {
  const gs = normMatches.filter(m => m.me).slice(0, n);
  if (!gs.length) return { member, count:0, avg:0, wr:0, wins:0, kd:0, hs:0, acs:0, dd:0 };
  const wins = gs.filter(g => g.result === 'w').length;
  const avg = Math.round(gs.reduce((s, g) => s + g.me.score100, 0) / gs.length);
  const wr = Math.round(wins / gs.length * 100);
  const kSum = gs.reduce((s, g) => s + g.me.k, 0);
  const dSum = gs.reduce((s, g) => s + g.me.d, 0);
  return {
    member, count: gs.length, avg, wr, wins,
    kd: kSum / Math.max(dSum, 1),
    hs: Math.round(gs.reduce((s, g) => s + g.me.hs, 0) / gs.length),
    acs: Math.round(gs.reduce((s, g) => s + g.me.acs, 0) / gs.length),
    ...(()=>{ const n=gs.filter(g=>g.me.ps!=null); return { ps: n.length ? Math.round(n.reduce((s,g)=>s+g.me.ps,0)/n.length) : null, psN:n.length }; })(),
    dd: Math.round(gs.reduce((s, g) => s + g.me.dd, 0) / gs.length),
  };
}
