import { TIER_BY_NUM, tierNumOf } from './assets.js';
import { rrGain } from './match.js';
import { isRanked, mean } from './sessions.js';
import { num } from './util.js';

/* ===================== OBJECTIFS D'ACTE : CALCULS =====================
   Un objectif = un palier à atteindre avant la fin de l'acte. Tout ce qui suit
   est PUR et ne lit que des données réelles : la série RR du joueur, ses
   parties de l'acte, les dates de l'acte (valorant-api). Aucun repère inventé :
   les « leviers » comparent le joueur à LUI-MÊME (ses victoires contre ses
   défaites), jamais à une moyenne de rang qu'on n'a pas. */
export const GOAL_MIN_GAMES = 5;          // en dessous, ni projection ni winrate requis
export const GOAL_PICK_MIN = 3;           // parties minimum pour juger un agent ou une map
/* Ce qui sépare les victoires des défaites, cet acte. C'est une corrélation,
   pas une cause : on le dit comme tel (« là où elles se séparent le plus »). */
export function goalLevers(matches, act){
  const M=(matches||[]).filter(x=>x && x.me && x.season===act && isRanked(x) && (x.result==='w' || x.result==='l'));
  const W=M.filter(x=>x.result==='w'), L=M.filter(x=>x.result==='l');
  if(W.length<3 || L.length<3) return [];
  const avg=(arr,f)=>{ const v=arr.map(f).filter(x=>x!=null && !isNaN(x)); return v.length>=3 ? mean(v) : null; };
  const defs=[
    { k:'ps',  lab:'Note de performance', dec:0, unit:'', f:x=>x.me.ps,                                      better:1 },
    { k:'dpr', lab:'Morts par round',     dec:2, unit:'', f:x=>x.me.rounds ? x.me.d/x.me.rounds : null,      better:-1 },
    { k:'adr', lab:'Dégâts par round',    dec:0, unit:'', f:x=>x.me.adr,                                     better:1 },
    { k:'hs',  lab:'HS%',                 dec:0, unit:'%', f:x=>x.me.hs,                                     better:1 },
    { k:'kd',  lab:'K/D',                 dec:2, unit:'', f:x=>x.me.d ? x.me.k/x.me.d : x.me.k,              better:1 },
  ];
  return defs.map(d=>{
    const w=avg(W,d.f), l=avg(L,d.f);
    if(w==null || l==null) return null;
    return Object.assign({}, d, { w, l, rel:(w-l)/Math.max(Math.abs(l),1e-6)*d.better, f:undefined });
  }).filter(x=>x && x.rel>0.04).sort((a,b)=>b.rel-a.rel).slice(0,2);
}

// Agents et maps qui rapportent (ou coûtent) le plus de RR par partie, cet acte.
export function goalPicks(matches, act){
  const M=(matches||[]).filter(x=>x && x.me && x.season===act && isRanked(x) && x.rr && x.rr.change!=null);
  const group=f=>{
    const g={};
    M.forEach(x=>{ const k=f(x); if(!k || k==='?' || k==='—') return; const r=g[k]||(g[k]={ k, n:0, rr:0 }); r.n++; r.rr+=rrGain(x.rr); });
    return Object.values(g).filter(r=>r.n>=GOAL_PICK_MIN).map(r=>Object.assign(r,{ per:r.rr/r.n })).sort((a,b)=>b.per-a.per);
  };
  const ag=group(x=>x.me.agent), mp=group(x=>x.map);
  // Le pire n'est nommé que s'il coûte vraiment (RR par partie < 0) — même
  // seul éligible : une map à −16 RR/partie se signale, qu'il y en ait d'autres ou non.
  const worst=a=>a.length && a[a.length-1].per<0 ? a[a.length-1] : null;
  return { bestAgent:ag[0] && ag[0].per>0 ? ag[0] : null, worstAgent:worst(ag),
           bestMap:mp[0] && mp[0].per>0 ? mp[0] : null, worstMap:worst(mp) };
}

/* Le plan complet. o = { series, matches, goal:{act,tier,note}, act:{start,end}|null,
   now, byNum (TIER_BY_NUM), offset (palier = floor(elo/100) + offset) }. */
export function goalPlan(o){
  const DAY=86400000, now=o.now;
  const pts=(o.series||[]).filter(e=>e && e.elo!=null && num(e.ts)>0).slice().sort((a,b)=>a.ts-b.ts);
  const cur=pts[pts.length-1];
  const tNum=tierNumOf(o.goal && o.goal.tier, o.byNum);
  if(!cur || tNum==null) return null;
  const act=o.goal.act, offset=o.offset;
  const targetElo=(tNum-offset)*100, curElo=Number(cur.elo);
  const actPts=pts.filter(e=>e.season===act);
  const first=actPts[0];
  // Niveau au début de l'acte : AVANT la première partie de l'acte.
  // La partie d'avant si on l'a (exact, bonus compris), sinon elo − ±RR.
  const before = first ? pts[pts.indexOf(first)-1] : null;
  const startElo = !first ? curElo : (before ? Number(before.elo)
    : Number(first.elo)-(first.change!=null && !isNaN(first.change) ? Number(first.change) : 0));
  const remaining=targetElo-curElo, span=targetElo-startElo;
  const progress = remaining<=0 ? 1 : (span>0 ? Math.max(0, Math.min(1, (curElo-startElo)/span)) : 0);

  const ch=actPts.map(e=>e.change).filter(c=>c!=null && !isNaN(c)).map(Number);
  const W=ch.filter(c=>c>0), L=ch.filter(c=>c<0), n=ch.length;
  const avgWin=W.length?mean(W):null, avgLoss=L.length?-mean(L):null;
  const netPer=n ? ch.reduce((a,c)=>a+c,0)/n : null;
  const enough=n>=GOAL_MIN_GAMES;

  const startT=(o.act && o.act.start) || (first ? first.ts : now), endT=(o.act && o.act.end) || null;
  const daysElapsed=Math.max(1, (now-startT)/DAY);
  const daysLeft=endT!=null ? Math.max(0, (endT-now)/DAY) : null;
  const pace=n/daysElapsed;                                       // parties classées par jour, cet acte
  const gamesLeft=daysLeft!=null ? pace*daysLeft : null;          // à ce rythme, d'ici la fin de l'acte
  const projected=(enough && gamesLeft!=null) ? curElo+netPer*gamesLeft : null;

  let status='unknown';
  if(remaining<=0) status='reached';
  else if(projected!=null) status = projected>=targetElo ? 'ontrack' : 'behind';

  const gamesNeeded=(remaining>0 && enough && netPer>0) ? Math.ceil(remaining/netPer) : null;
  const neededPace=(gamesNeeded!=null && daysLeft) ? gamesNeeded/Math.max(daysLeft,1) : null;
  const rrPerDay=(remaining>0 && daysLeft!=null) ? remaining/Math.max(daysLeft,1) : null;
  // Winrate qui atteint l'objectif en jouant au rythme actuel d'ici la fin :
  // w·gainMoyen − (1−w)·perteMoyenne = RR restants / parties restantes.
  const reqWr=(remaining>0 && enough && avgWin && avgLoss && gamesLeft>=1)
    ? (remaining/gamesLeft+avgLoss)/(avgWin+avgLoss) : null;
  const winsOnly=(remaining>0 && avgWin) ? Math.ceil(remaining/avgWin) : null;

  // Prochain palier, et les bornes de paliers entre le départ et l'objectif.
  const nb=(Math.floor(curElo/100)+1)*100, nbNum=Math.floor(nb/100)+offset;
  const next=(remaining>0 && o.byNum && o.byNum[nbNum])
    ? { name:o.byNum[nbNum].name, rr:nb-curElo, wins:avgWin ? Math.ceil((nb-curElo)/avgWin) : null } : null;
  const steps=[];
  for(let e=Math.ceil(Math.min(startElo,curElo)/100)*100; e<=targetElo; e+=100){
    const tn=Math.floor(e/100)+offset;
    steps.push({ elo:e, name:(o.byNum && o.byNum[tn] && o.byNum[tn].name)||'', passed:curElo>=e });
  }
  const projTier = projected!=null && o.byNum ? (o.byNum[Math.floor(projected/100)+offset]||null) : null;

  return { act, tier:o.goal.tier, note:o.goal.note||'', curElo, curTier:(cur.tier && cur.tier.name)||'', curRR:cur.rr,
    startElo, targetElo, remaining, progress, steps,
    n, wins:W.length, losses:L.length, wr:n ? W.length/n : null, avgWin, avgLoss, netPer, enough,
    pace, daysLeft, daysElapsed, gamesLeft, projected, projTier:projTier && projTier.name, projRR: projected!=null ? ((Math.round(projected)%100)+100)%100 : null,
    status, gamesNeeded, neededPace, rrPerDay, reqWr, winsOnly, next,
    levers:goalLevers(o.matches, act), picks:goalPicks(o.matches, act) };
}
export function goalTierOptions(curName){
  const curNum=tierNumOf(curName, TIER_BY_NUM);
  return Object.keys(TIER_BY_NUM||{}).map(Number).sort((a,b)=>a-b)
    .filter(n=>/^(iron|bronze|silver|gold|platinum|diamond|ascendant|immortal) [1-3]$|^radiant$/i.test(String(TIER_BY_NUM[n].name||'').trim()))
    .filter(n=>curNum==null || n>curNum)
    .map(n=>TIER_BY_NUM[n].name.trim());
}
