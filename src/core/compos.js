import { AGENT_LIST, ROLES } from './assets.js';
import { isRanked } from './sessions.js';

/* ===================== COMPOS PAR MAP =====================
   Quelles compositions gagnent, map par map.

   D'où viennent les données. Les blobs d'historique ne contiennent qu'UN
   joueur par partie (c'est tout ce que renvoie stored-matches) : on n'y voit
   jamais de compo. Le jeu `COMPS` vient d'un autre endpoint, rejoué partie par
   partie, qui donne les 10 joueurs. Chaque partie fournit donc DEUX compos
   réelles avec leur résultat : la nôtre et celle d'en face.

   Les deux échelles :
   - « Observé »  : les deux camps de toutes les parties connues. C'est la
     population la plus large qu'on puisse mesurer honnêtement. Ce n'est PAS un
     winrate mondial — aucune API publique ne donne ça — et l'écran le dit.
   - « COSMO »    : seulement le camp où un membre jouait.

   Toutes les statistiques affichées sont mesurées. Rien n'est estimé. */


// En dessous, un « winrate » ne veut plus rien dire : 2 parties sur 2 gagnées
// ne fait pas une bonne compo. Les seuils diffèrent car les populations n'ont
// pas du tout la même taille (une compo exacte est bien plus rare qu'un rôle).
// Pas de « compo exacte à 5 » : mesuré sur l'historique complet, UNE seule
// atteignait 4 parties sur 13 maps. Un classement qui reste vide n'est pas un
// classement. Le noyau à 3, lui, se répète vraiment (227 trios sur 10 maps).
export const COMPO_MIN = { roles: 8, trio: 6, agent: 10, duo: 6 };

// Borne basse de l'intervalle de Wilson (95 %). C'est ELLE qui classe, jamais
// le winrate brut : sinon un 3/3 à 100 % passerait devant un 42/60 à 70 %.
// Plus l'échantillon est petit, plus la borne est prudente.
export function wilsonLower(w, n){
  if(!n) return 0;
  const z=1.96, p=w/n, z2=z*z;
  return (p + z2/(2*n) - z*Math.sqrt((p*(1-p) + z2/(4*n))/n)) / (1 + z2/n);
}

// Rôle d'un agent, d'après la liste chargée depuis valorant-api.
export function roleOf(agent){
  const a = AGENT_LIST.find(x=>x.name===agent);
  return (a && a.role) || null;
}

// Signature de rôles d'une compo : « 2-1-1-1 » dans l'ordre fixe de ROLES.
// Renvoie null si un agent n'a pas de rôle connu — une signature incomplète
// serait rangée avec les autres et fausserait le décompte.
export function roleSig(agents){
  const c={}; ROLES.forEach(r=>c[r]=0);
  for(const a of (agents||[])){
    const r = roleOf(a);
    if(!r) return null;
    c[r]++;
  }
  return ROLES.map(r=>c[r]).join('-');
}

// « 2-1-1-1 » -> « 2 Duellistes · 1 Initiateur · 1 Contrôleur · 1 Sentinelle ».
// Les quatre rôles prennent un simple « s » au pluriel.
export function roleSigLabel(sig){
  return String(sig||'').split('-').map((n,i)=>{
    n=Number(n)||0;
    return n ? `${n} ${ROLES[i]||'?'}${n>1?'s':''}` : null;
  }).filter(Boolean).join(' · ');
}

/* Toutes les lignes « une équipe dans une partie », selon l'échelle demandée.
   scope 'cosmo' : on ne garde que le camp d'un membre COSMO, retrouvé via
   l'index d'escouade (match_id -> membres, avec leur camp). */
export function compRows(comps, scope, squadIndex, opts){
  const o = opts||{};
  const out=[];
  for(const c of (comps||[])){
    if(!c || !Array.isArray(c.t) || c.w == null) continue;
    if(o.map && c.map !== o.map) continue;
    if(o.mode !== 'all' && !isRanked({ mode:c.mode })) continue;
    if(o.since && (c.at||0) < o.since) continue;

    if(scope==='cosmo'){
      const mates = (squadIndex && squadIndex[c.id]) || [];
      // On exige un camp connu : un membre sans camp ne permet pas de savoir
      // LAQUELLE des deux compos était la nôtre.
      // Deux membres peuvent en théorie tomber dans des camps opposés (file
      // solo). Mesuré sur l'historique : 0 cas sur 376 parties à 2+ membres —
      // ils jouent toujours ensemble. On prend quand même le camp majoritaire
      // plutôt que le premier venu, et on renonce en cas d'égalité : mieux vaut
      // écarter une partie que compter la compo adverse comme la nôtre.
      const bySide = {};
      mates.forEach(m=>{ if(m && m.team) bySide[m.team]=(bySide[m.team]||0)+1; });
      const ranked = Object.entries(bySide).sort((a,b)=>b[1]-a[1]);
      if(!ranked.length) continue;
      if(ranked.length > 1 && ranked[0][1] === ranked[1][1]) continue;
      const side = ranked[0][0];
      const i = (c.sides||[]).indexOf(side);
      if(i < 0 || !c.t[i]) continue;
      out.push({ id:c.id, map:c.map, at:c.at, agents:c.t[i], won:c.w===i,
                 draw:c.w<0, rounds:(c.r||[])[i], mates:mates.length });
    } else {
      (c.t||[]).forEach((agents,i)=>{
        if(!agents || !agents.length) return;
        out.push({ id:c.id, map:c.map, at:c.at, agents, won:c.w===i,
                   draw:c.w<0, rounds:(c.r||[])[i] });
      });
    }
  }
  return out;
}

// Agrège des lignes par clé, et classe par borne de Wilson.
// `keys(row)` renvoie 0..n clés : un agent apparaît dans 5 clés, une compo
// dans une seule.
export function tally(rows, keys, min){
  const acc={};
  for(const r of rows||[]){
    if(r.draw) continue;                       // une égalité ne tranche rien
    for(const k of keys(r)){
      const e = acc[k] || (acc[k] = { key:k, n:0, w:0 });
      e.n++; if(r.won) e.w++;
    }
  }
  return Object.values(acc)
    .filter(e=>e.n >= (min||1))
    .map(e=>({ ...e, wr:e.w/e.n, score:wilsonLower(e.w,e.n) }))
    .sort((a,b)=> b.score-a.score || b.n-a.n);
}

// Les paires d'agents d'une compo (10 paires pour 5 agents), en clé stable.
export function agentPairs(agents){
  const a=(agents||[]).slice().sort(), out=[];
  for(let i=0;i<a.length;i++) for(let j=i+1;j<a.length;j++) out.push(a[i]+' + '+a[j]);
  return out;
}

// Les trios (10 pour 5 agents). C'est le bon grain : une compo entière ne se
// rejoue presque jamais, un noyau à 3 si.
export function agentTrios(agents){
  const a=(agents||[]).slice().sort(), out=[];
  for(let i=0;i<a.length;i++) for(let j=i+1;j<a.length;j++) for(let k=j+1;k<a.length;k++)
    out.push(a[i]+' + '+a[j]+' + '+a[k]);
  return out;
}

/* Le tableau complet d'une map, pour une échelle donnée. */
export function mapReport(comps, scope, squadIndex, opts){
  const rows = compRows(comps, scope, squadIndex, opts);
  const played = rows.length;
  const won = rows.filter(r=>r.won).length;
  const decided = rows.filter(r=>!r.draw).length;
  return {
    scope, played, won, decided,
    wr: decided ? won/decided : null,
    from: rows.length ? Math.min(...rows.map(r=>r.at||0)) : 0,
    to:   rows.length ? Math.max(...rows.map(r=>r.at||0)) : 0,
    roles:  tally(rows, r=>{ const s=roleSig(r.agents); return s?[s]:[]; }, COMPO_MIN.roles),
    trios:  tally(rows, r=>agentTrios(r.agents), COMPO_MIN.trio),
    agents: tally(rows, r=>r.agents, COMPO_MIN.agent),
    duos:   tally(rows, r=>agentPairs(r.agents), COMPO_MIN.duo),
  };
}

// Les maps disponibles, la plus jouée d'abord.
export function compMaps(comps, opts){
  const o=opts||{}, c={};
  (comps||[]).forEach(x=>{
    if(!x || !x.map) return;
    if(o.mode !== 'all' && !isRanked({ mode:x.mode })) return;
    // Même borne que le classement : sinon une map figurerait au menu grâce à
    // des parties que le classement, lui, écarte — et l'écran serait vide.
    if(o.since && (x.at||0) < o.since) return;
    c[x.map]=(c[x.map]||0)+1;
  });
  return Object.entries(c).sort((a,b)=>b[1]-a[1]).map(([map,n])=>({ map, n }));
}
