import { matchDuration, rrGain } from './match.js';
import { SESSION_GAP_MIN, bestStreak, isActId, memberKey, rankedOnly, sessionStats } from './sessions.js';
import { num } from './util.js';

/* ===================== DASHBOARD : CALCULS ===================== */
/* Tout ce qui suit est PUR (aucun DOM, aucun réseau) : le rendu vient après,
   et les tests attaquent ces fonctions directement.

   Source : les blobs déjà chargés par ensureSquadHistories (parties ET série
   RR de chaque membre). Le dashboard ne fait donc AUCUN appel HenrikDev — il
   peut s'ouvrir dix fois de suite sans toucher au rate limit.

   Périmètre : les parties CLASSÉES uniquement. Le RR n'existe que là, et un
   HS% de deathmatch à côté d'un HS% de ranked ne se compare pas. */

// Palette catégorielle validée (fond #121b24, mode sombre : ΔE CVD adjacent
// ≥ 8.4, vision normale ≥ 19.3). Les couleurs du roster ne passent pas : quatre
// membres sont orange, indiscernables même sans daltonisme. L'ordre est celui
// du roster — la couleur suit le MEMBRE, jamais son rang, et ne change pas
// quand on en masque un. Jamais de 9e teinte inventée.
export const DASH_PALETTE = ['#3987e5','#d95926','#199e70','#c98500','#d55181','#008300','#9085e9','#e66767'];
export const DASH_DAY = 86400000;

export function dashColors(roster){
  const out={};
  (roster||[]).forEach((m,i)=>{ out[memberKey(m)] = i<DASH_PALETTE.length ? DASH_PALETTE[i] : null; });
  return out;
}

// Jour local "AAAA-MM-JJ" d'un horodatage.
export function dashDayKey(ms){
  const d=new Date(ms);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}

/* Acte le plus récent vu dans les séries RR, et celui d'avant (ordre de première
   apparition). null si aucune série ne porte d'acte. */
export function dashActs(rrByKey){
  const first={};
  Object.values(rrByKey||{}).forEach(s=>(s||[]).forEach(e=>{
    if(!e || !isActId(e.season)) return;               // « Unknown » n'est pas un acte
    const t=num(e.ts);
    if(first[e.season]==null || t<first[e.season]) first[e.season]=t;
  }));
  const order=Object.keys(first).sort((a,b)=>first[a]-first[b]);
  return { act:order[order.length-1]||null, prev:order[order.length-2]||null };
}

/* Période choisie -> deux prédicats (période et période précédente de même
   longueur) qui s'appliquent aux parties ET aux points RR.
   '7' / '30' : fenêtres glissantes. 'act' : l'acte en cours, comparé au
   précédent. 'all' : tout, sans comparaison (il n'y a pas d'« avant »). */
export function dashRange(period, now, acts){
  const tOf=x=>num(x && (x.startedMs!=null ? x.startedMs : x.ts));
  if(period==='act' && acts && acts.act){
    const act=acts.act, prev=acts.prev;
    return { kind:'act', label:'acte en cours', act, prevAct:prev,
      has:x=>!!x && x.season===act,
      hasPrev: prev ? (x=>!!x && x.season===prev) : null };
  }
  if(period==='all' || period==='act')        // acte inconnu : on dit « tout »
    return { kind:'all', label:'tout l\'historique', from:0, to:now, has:x=>!!x, hasPrev:null };
  const days=Number(period)||30, from=now-days*DASH_DAY, pFrom=from-days*DASH_DAY;
  return { kind:'time', label:days+' derniers jours', days, from, to:now,
    has:x=>{ const t=tOf(x); return t>=from && t<=now; },
    hasPrev:x=>{ const t=tOf(x); return t>=pFrom && t<from; } };
}

/* Courbes RR. L'axe est l'elo ABSOLU (palier × 100 + RR dans le palier) : le
   seul qui se compare d'un joueur à l'autre et qui ne retombe pas à 0 à chaque
   montée de rang. view 'game' : un point par partie ; 'day' : le niveau de fin
   de journée. Sur une fenêtre de temps, la courbe part du niveau qu'avait le
   joueur AU DÉBUT de la période (dernier point connu avant), sinon toutes les
   courbes démarreraient en l'air à leur première partie. */
export function dashCurves(rrByKey, range, view){
  const out={};
  Object.keys(rrByKey||{}).forEach(key=>{
    const s=(rrByKey[key]||[]).filter(e=>e && e.elo!=null && num(e.ts)>0)
      .slice().sort((a,b)=>a.ts-b.ts);
    let pts=s.filter(range.has).map(e=>({ t:e.ts, elo:Number(e.elo), change:e.change, id:e.id||null,
      tier:(e.tier&&e.tier.name)||'', rr:e.rr }));
    if(range.kind==='time'){
      const before=s.filter(e=>e.ts<range.from).pop();
      if(before && pts.length) pts.unshift({ t:range.from, elo:Number(before.elo), change:null, id:null,
        tier:(before.tier&&before.tier.name)||'', rr:before.rr, start:true });
    }
    if(view==='day'){
      /* Le ±RR d'une journée = son niveau de FIN moins le niveau de fin de la
         journée jouée précédente — exactement ce que la courbe montre entre
         deux points. On additionnait les ±RR annoncés partie par partie : il
         suffit d'une partie absente de l'historique ou d'un ±RR faux côté API
         pour que le chiffre contredise la courbe (« −6 » sur une journée où
         le niveau monte de 19). */
      const byDay=new Map(), firstOfDay={};
      pts.forEach(p=>{
        const d=p.start?'start':dashDayKey(p.t);
        byDay.set(d, p);                                   // le dernier du jour gagne
        if(!p.start && !(d in firstOfDay)) firstOfDay[d]=p;
      });
      let prev=null;                                       // niveau de fin de la journée précédente
      pts=[...byDay.entries()].map(([d,p])=>{
        if(d==='start'){ prev=p.elo; return Object.assign({}, p); }
        let before=prev;
        if(before==null){
          // Première journée affichée, sans point de départ : le dernier niveau
          // connu AVANT sa première partie (historique complet), sinon le niveau
          // d'avant cette partie (elo − son ±RR), sinon on ne sait pas.
          const f=firstOfDay[d], b=s.filter(e=>e.ts<f.t).pop();
          before = b ? Number(b.elo)
                 : (f.change!=null && !isNaN(f.change) ? f.elo-Number(f.change) : null);
        }
        prev=p.elo;
        return Object.assign({}, p, { day:d, change: before==null ? null : p.elo-before });
      });
    }
    if(pts.length) out[key]=pts;
  });
  return out;
}

/* Parties classées d'un membre, avec la clé du membre — la base de tout le reste. */
export function dashEntries(perMember, has){
  const out=[];
  (perMember||[]).forEach(p=>rankedOnly(p.matches).forEach(M=>{
    if(M && M.me && M.startedMs>0 && (!has || has(M))) out.push({ key:p.key, M });
  }));
  return out.sort((a,b)=>a.M.startedMs-b.M.startedMs);
}

/* Qui jouait avec qui sur une partie : les membres qui partagent l'id de la
   partie ET l'équipe. Deux membres face à face dans le même lobby ne sont pas
   « ensemble ». */
export function dashTogether(entries){
  const byMatch={};
  entries.forEach(e=>{
    if(!e.M.id) return;
    const k=e.M.id+'|'+e.M.myTeamId;
    (byMatch[k]=byMatch[k]||[]).push(e);
  });
  return byMatch;
}

/* Sessions de la SQUAD : les parties classées de tout le monde, mises bout à
   bout et coupées au même écart que les sessions d'un profil. Pour chacune :
   le RR net de chaque participant, et les groupes qui ont joué ensemble. C'est
   ce qui répond à « qui est monté / descendu ensemble ». */
export function squadSessions(perMember, range, gapMs){
  const gap=gapMs!=null?gapMs:SESSION_GAP_MIN*60000;
  const entries=dashEntries(perMember, range.has);
  const out=[]; let cur=null;
  entries.forEach(e=>{
    const M=e.M;
    if(!cur || M.startedMs-cur.endMs>gap){
      cur={ startMs:M.startedMs, endMs:0, entries:[] };
      out.push(cur);
    }
    cur.entries.push(e);
    cur.endMs=Math.max(cur.endMs, M.startedMs+matchDuration(M));
  });
  return out.map(s=>{
    const members={};
    s.entries.forEach(({key,M})=>{
      const r=members[key]||(members[key]={ key, n:0, wins:0, losses:0, rr:0, rrGames:0 });
      r.n++; if(M.result==='w') r.wins++; else if(M.result==='l') r.losses++;
      if(M.rr && M.rr.change!=null){ r.rr+=rrGain(M.rr); r.bonus=(r.bonus||0)+num(M.rr.bonus); r.rrGames++; }
    });
    // Groupes « ensemble » : par partie, les membres de la même équipe.
    const groups={};
    Object.values(dashTogether(s.entries)).forEach(list=>{
      const keys=[...new Set(list.map(x=>x.key))].sort();
      if(keys.length<2) return;
      const g=keys.join('+');
      groups[g]=groups[g]||{ keys, n:0, wins:0 };
      groups[g].n++; if(list[0].M.result==='w') groups[g].wins++;
    });
    const ids=new Set(s.entries.map(x=>x.M.id||x.M.startedMs));
    return { startMs:s.startMs, endMs:s.endMs, games:ids.size,
      members:Object.values(members).sort((a,b)=>b.rr-a.rr),
      groups:Object.values(groups).sort((a,b)=>b.n-a.n||b.keys.length-a.keys.length) };
  }).reverse();                                   // plus récente en premier
}

/* Tableau des membres : chaque indicateur sur la période, et l'écart à la
   période précédente de même longueur (quand elle existe ET qu'elle a assez de
   parties pour qu'un écart veuille dire quelque chose). */
export const DASH_MIN_PREV = 3;
export function dashTable(perMember, range){
  return (perMember||[]).map(p=>{
    const ranked=rankedOnly(p.matches).filter(M=>M && M.me);
    const cur=sessionStats(ranked.filter(range.has));
    const prevList=range.hasPrev ? ranked.filter(range.hasPrev) : [];
    const prev=prevList.length>=DASH_MIN_PREV ? sessionStats(prevList) : null;
    const d=(a,b)=>(prev && cur.n && a!=null && b!=null) ? a-b : null;
    return { key:p.key, name:p.name, n:cur.n, wins:cur.wins, winrate:cur.winrate, rrNet:cur.rrNet,
      hs:cur.hs, acs:cur.acs, adr:cur.adr, kd:cur.n?cur.kd:null, index:cur.index,
      ps:cur.psN?cur.ps:null, psN:cur.psN,
      delta:{ winrate:d(cur.winrate, prev&&prev.winrate), hs:d(cur.hs, prev&&prev.hs), acs:d(cur.acs, prev&&prev.acs),
              ps:(cur.psN && prev && prev.psN>=DASH_MIN_PREV) ? cur.ps-prev.ps : null,
              adr:d(cur.adr, prev&&prev.adr), kd:d(cur.kd, prev&&prev.kd), index:d(cur.index, prev&&prev.index) } };
  });
}

/* Duos rentables : pour chaque paire, le RR moyen par partie ENSEMBLE (même
   équipe) contre le RR moyen par partie SÉPARÉS — sur les parties de ces deux
   membres uniquement. Une moyenne par partie, pas un total : sinon le duo qui
   joue le plus « gagne » toujours. */
export const DASH_PAIR_MIN = 3, DASH_PAIR_SOLID = 6;
export function dashPairs(perMember, range){
  const entries=dashEntries(perMember, range.has);
  const together=dashTogether(entries);
  const mates={};                                 // "id|clé" -> coéquipiers membres sur cette partie
  Object.values(together).forEach(list=>{
    const keys=list.map(x=>x.key);
    list.forEach(x=>{ mates[x.M.id+'|'+x.key]=new Set(keys.filter(k=>k!==x.key)); });
  });
  const keys=(perMember||[]).map(p=>p.key), out=[];
  for(let i=0;i<keys.length;i++) for(let j=i+1;j<keys.length;j++){
    const a=keys[i], b=keys[j];
    const tog={ n:0, wins:0, rr:0, rrN:0 }, apart={ n:0, wins:0, rr:0, rrN:0 };
    const seen=new Set();
    entries.forEach(({key,M})=>{
      if(key!==a && key!==b) return;
      const other=key===a?b:a;
      const m=mates[M.id+'|'+key];
      const isTog=!!(m && m.has(other));
      const rc=(M.rr && M.rr.change!=null) ? rrGain(M.rr) : null;
      if(isTog){
        if(!seen.has(M.id)){ seen.add(M.id); tog.n++; if(M.result==='w') tog.wins++; }
        if(rc!=null){ tog.rr+=rc; tog.rrN++; }
      }else{
        apart.n++; if(M.result==='w') apart.wins++;
        if(rc!=null){ apart.rr+=rc; apart.rrN++; }
      }
    });
    if(tog.n<DASH_PAIR_MIN) continue;
    const per=x=>x.rrN?x.rr/x.rrN:null;
    out.push({ a, b, n:tog.n, wins:tog.wins, winrate:tog.wins/tog.n*100,
      winrateApart: apart.n ? apart.wins/apart.n*100 : null,
      rrTogether:per(tog), rrApart:per(apart), apartN:apart.rrN,
      gain:(per(tog)!=null && per(apart)!=null) ? per(tog)-per(apart) : null });
  }
  // Un écart sur 3 parties ne vaut pas un écart sur 15 : les duos établis
  // (DASH_PAIR_SOLID parties ensemble) passent devant, puis le reste.
  return out.sort((x,y)=>(y.n>=DASH_PAIR_SOLID)-(x.n>=DASH_PAIR_SOLID)
    || (y.gain==null?-1e9:y.gain)-(x.gain==null?-1e9:x.gain) || y.n-x.n);
}

/* Records de la période. Chaque record a un seuil, sinon un 100 % HS sur deux
   balles ou une « session » d'une partie gagnent à tous les coups. */
export const DASH_HS_MIN_SHOTS = 40, DASH_SESSION_MIN = 2;
export function dashRecords(perMember, sessions, range){
  const entries=dashEntries(perMember, range.has);
  const rec={};
  sessions.forEach(s=>s.members.forEach(m=>{
    if(m.n<DASH_SESSION_MIN || !m.rrGames) return;
    if(!rec.bestSession || m.rr>rec.bestSession.value) rec.bestSession={ key:m.key, value:m.rr, n:m.n, t:s.startMs };
    if(!rec.worstSession || m.rr<rec.worstSession.value) rec.worstSession={ key:m.key, value:m.rr, n:m.n, t:s.startMs };
  }));
  if(rec.bestSession && rec.bestSession.value<=0) delete rec.bestSession;     // un « record » négatif n'en est pas un
  if(rec.worstSession && rec.worstSession.value>=0) delete rec.worstSession;
  (perMember||[]).forEach(p=>{
    const s=bestStreak(rankedOnly(p.matches).filter(range.has));
    if(s && (!rec.streak || s.n>rec.streak.value)) rec.streak={ key:p.key, value:s.n, t:s.to.startedMs };
  });
  entries.forEach(({key,M})=>{
    const me=M.me;
    if(num(me.shots)>=DASH_HS_MIN_SHOTS && (!rec.hs || me.hs>rec.hs.value)) rec.hs={ key, value:me.hs, t:M.startedMs, map:M.map };
    if(!rec.acs || me.acs>rec.acs.value) rec.acs={ key, value:me.acs, t:M.startedMs, map:M.map };
    if(me.ps!=null && (!rec.ps || me.ps>rec.ps.value)) rec.ps={ key, value:Math.round(me.ps), t:M.startedMs, map:M.map, grade:me.psGrade||null };
  });
  const perDay={};
  entries.forEach(({key,M})=>{ const k=key+'|'+dashDayKey(M.startedMs); perDay[k]=(perDay[k]||0)+1; });
  Object.keys(perDay).forEach(k=>{
    if(!rec.marathon || perDay[k]>rec.marathon.value){
      const [key,day]=k.split('|'); rec.marathon={ key, value:perDay[k], day };
    }
  });
  return rec;
}

/* Forme du moment : l'indice des DASH_FORM_N dernières classées contre la
   moyenne de l'acte (de tout le classé si l'acte est inconnu). Indépendant du
   filtre de période — « du moment » veut dire maintenant. */
export const DASH_FORM_N = 10, DASH_FORM_MIN = 5, DASH_FORM_STEP = 5;
export function dashForm(perMember, act){
  return (perMember||[]).map(p=>{
    const ranked=rankedOnly(p.matches).filter(M=>M && M.me && M.startedMs>0).sort((a,b)=>b.startedMs-a.startedMs);
    const recent=ranked.slice(0, DASH_FORM_N);
    const pool=act ? ranked.filter(M=>M.season===act) : ranked;
    if(recent.length<DASH_FORM_MIN || pool.length<DASH_FORM_MIN) return { key:p.key, n:recent.length, state:'na' };
    const now=sessionStats(recent).index, ref=sessionStats(pool).index;
    const delta=now-ref;
    return { key:p.key, n:recent.length, now, ref, delta, refLabel:act?'l\'acte':'tout le classé',
      state: delta>=DASH_FORM_STEP ? 'up' : (delta<=-DASH_FORM_STEP ? 'down' : 'flat') };
  }).sort((a,b)=>(b.delta==null?-1e9:b.delta)-(a.delta==null?-1e9:a.delta));
}

/* Activité : parties classées par membre et par jour, sur la période (bornée
   à DASH_ACT_MAX jours : au-delà, une case ne fait plus que quelques pixels). */
export const DASH_ACT_MAX = 42;
export function dashActivity(perMember, range, now){
  const entries=dashEntries(perMember, range.has);
  let from;
  if(range.kind==='time') from=range.from;
  else from=entries.length ? entries[0].M.startedMs : now;
  from=Math.max(from, now-(DASH_ACT_MAX-1)*DASH_DAY);
  const days=[]; const d0=new Date(from); d0.setHours(12,0,0,0);
  for(let t=d0.getTime(); t<=now+DASH_DAY/2; t+=DASH_DAY) days.push(dashDayKey(t));
  const cells={}; let max=0;
  entries.forEach(({key,M})=>{
    const day=dashDayKey(M.startedMs);
    if(days.indexOf(day)<0) return;
    const c=cells[key+'|'+day]||(cells[key+'|'+day]={ n:0, rr:0 });
    c.n++; if(M.rr && M.rr.change!=null) c.rr+=rrGain(M.rr);
    if(c.n>max) max=c.n;
  });
  return { days:[...new Set(days)], cells, max };
}

/* Bandeau de tête : le bilan du roster sur la période. */
export function dashKpis(table){
  const act=table.filter(r=>r.n>0);
  const n=act.reduce((s,r)=>s+r.n,0), wins=act.reduce((s,r)=>s+r.wins,0);
  const rr=act.filter(r=>r.rrNet!=null);
  const best=rr.slice().sort((a,b)=>b.rrNet-a.rrNet)[0]||null;
  return { games:n, players:act.length, winrate:n?wins/n*100:null,
    rrNet:rr.length?rr.reduce((s,r)=>s+r.rrNet,0):null, best: best && best.rrNet>0 ? best : null };
}
export function dashAt(pts, t){
  let v=null; for(const p of pts){ if(p.t<=t) v=p; else break; } return v;
}
export function rulerDur(ms){
  const m=Math.round(Math.abs(num(ms))/60000);
  if(m<60) return m+' min';
  const h=Math.floor(m/60), mm=m%60;
  if(h<24) return h+' h'+(mm?' '+String(mm).padStart(2,'0'):'');
  const d=Math.floor(h/24), hh=h%24;
  return d+' j'+(hh?' '+hh+' h':'');
}
export function rulerProfileStats(series, pts, i, j){
  const a=Math.min(i,j), b=Math.max(i,j);
  let games=0, up=0, down=0;
  for(let k=a+1; k<=b; k++){
    games++;
    const c=series[k] && series[k].change;
    if(c!=null && !isNaN(c)){ if(c>0) up++; else if(c<0) down++; }
  }
  const tA=num(series[a] && series[a].ts), tB=num(series[b] && series[b].ts);
  return { from:a, to:b, games, up, down, dv:num(pts[b])-num(pts[a]), tA:tA||null, tB:tB||null };
}
export function rulerDashRows(curves, keys, tA, tB){
  const t0=Math.min(tA,tB), t1=Math.max(tA,tB);
  return (keys||[]).map(k=>{
    const pts=(curves && curves[k]) || [];
    const end=dashAt(pts, t1); if(!end) return null;
    const games=pts.filter(p=>!p.start && p.t>t0 && p.t<=t1).length;
    if(!games) return null;                        // n'a pas joué dans la fenêtre
    let base=dashAt(pts, t0), approx=false;
    let from = base ? base.elo : null;
    if(from==null){
      const first=pts.find(p=>p.t>t0 && p.t<=t1);
      if(first.change!=null && !isNaN(first.change)) from=first.elo-Number(first.change);
      else { from=first.elo; approx=true; }       // ±RR inconnu : on part d'après, et on le dit
    }
    return { key:k, d:end.elo-from, games, approx };
  }).filter(Boolean).sort((a,b)=>b.d-a.d);
}
