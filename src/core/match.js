import { TIERS } from './assets.js';
import { FULL_ROUNDS, kastByPuuid, perfDetail, perfParts } from './score.js';
import { STATE, num, ordinalFr } from './util.js';

// Identifiant / horodatage stables d'un match brut, quel que soit le format
// (matches v3/v4 -> metadata ; stored-matches v1 -> meta).
export function matchID(m){ const md=(m&&(m.metadata||m.meta))||{}; return md.match_id||md.matchid||md.matchId||md.id||null; }
// Horodatage (ms) tolérant : ISO (started_at / game_start_iso) ou epoch (game_start,
// en secondes OU millisecondes selon la version de l'API).
export function tsMs(md){
  if(!md) return 0;
  const iso=md.started_at||md.game_start_iso;
  if(iso){ const t=new Date(iso).getTime(); if(!isNaN(t)) return t; }
  if(typeof md.game_start==='number') return md.game_start<1e12 ? md.game_start*1000 : md.game_start;
  return 0;
}
export function matchTime(m){ return tsMs((m&&(m.metadata||m.meta))||{}); }
export function msToIso(ms){ return ms ? new Date(ms).toISOString() : ''; }

// Durée d'une partie, en ms. Les versions de l'API divergent :
// v4 -> game_length_in_ms, stored v1 -> game_length (parfois en SECONDES).
// Une partie ne dépasse jamais ~1h : au-dessus de 1e5 la valeur est en ms.
export function durMs(md){
  if(!md) return 0;
  const a=md.game_length_in_ms;
  if(typeof a==='number' && a>0) return a;
  const g=md.game_length;
  if(typeof g==='number' && g>0) return g<1e5 ? g*1000 : g;
  return 0;
}
// Repli quand l'API ne donne pas la durée : ~100 s par round joué.
export const MS_PER_ROUND = 100000;
export function matchDuration(M){
  if(!M) return 0;
  if(M.durMs>0) return M.durMs;
  return Math.max(1, num(M.rounds, 24)) * MS_PER_ROUND;
}

// Fusionne plusieurs listes de matchs bruts en dédoublonnant par matchid.
export function rrTs(e){
  if(!e) return 0;
  if(e.ts!=null && !isNaN(e.ts)) return Number(e.ts);
  const iso=e.date||e.date_raw;
  if(iso){ const t=new Date(iso).getTime(); if(!isNaN(t)) return t; }
  if(typeof e.date_raw==='number') return e.date_raw<1e12 ? e.date_raw*1000 : e.date_raw;
  return 0;
}
export function normRRclient(h){
  const id=h.match_id||h.matchid||h.matchId||h.id||null;
  const elo=(h.elo!=null && !isNaN(h.elo))?Number(h.elo):null;
  const rr=h.ranking_in_tier!=null?Number(h.ranking_in_tier):(h.rr!=null?Number(h.rr):null);
  const change=h.last_change!=null?Number(h.last_change):(h.mmr_change_to_last_game!=null?Number(h.mmr_change_to_last_game):null);
  const tier=h.tier?{id:(h.tier.id!=null?h.tier.id:null),name:h.tier.name||''}:(h.currenttier!=null?{id:h.currenttier,name:h.currenttierpatched||''}:null);
  const season=(h.season&&(h.season.short||h.season.id))||h.season_id||null;
  const e={id,elo,rr,change,tier,season,map:(h.map&&h.map.name)||(h.map||''),date:h.date||h.date_raw||null};
  e.ts=rrTs({...e,date_raw:h.date_raw});
  return e;
}
// Fusionne la série RR accumulée (blob) et le live, dédoublonné par match_id/date, tri chronologique.
export function mergeRRclient(...lists){
  const byKey=new Map();
  lists.forEach(list=>(list||[]).forEach(e=>{ const k=e&&(e.id||(e.ts?'t:'+e.ts:null)); if(k && !byKey.has(k)) byKey.set(k,e); }));
  return [...byKey.values()].sort((a,b)=>rrTs(a)-rrTs(b));
}

// Sauvegarde l'historique de CE joueur dans le blob, à l'ouverture de son profil.
// Réparti les écritures (1 joueur à la fois) : les membres jamais visités par le
// refresh massif (coupé par le rate limit) finissent par être enregistrés ici.
// Stats brutes d'un joueur sur une partie (avant calcul de l'indice).
export function rawLine(p,rounds,kastMap){
  const st=p.stats||{};
  const k=num(st.kills),d=num(st.deaths),a=num(st.assists),score=num(st.score);
  const hsT=num(st.headshots)+num(st.bodyshots)+num(st.legshots);
  const hs=hsT?Math.round(num(st.headshots)/hsT*100):0;
  const dmg=num(st.damage&&st.damage.dealt, num(st.damage_made));
  const rec=num(st.damage&&st.damage.received);
  const acs=rounds?Math.round(score/rounds):0, adr=rounds?Math.round(dmg/rounds):0;
  const dd=rounds?Math.round((dmg-rec)/rounds):0, kd=k/Math.max(d,1);
  const ag=p.agent||{};
  const kast=(kastMap && p.puuid!=null && kastMap[p.puuid]!=null)?kastMap[p.puuid]:null;
  // Rang du joueur DANS CETTE PARTIE (v4 : tier{id,name} ; v2/v3 : currenttier*).
  const tr=(p.tier && typeof p.tier==='object') ? p.tier : null;
  const tierId=(tr && tr.id!=null && !isNaN(tr.id)) ? Number(tr.id)
             : (p.currenttier!=null && !isNaN(p.currenttier) ? Number(p.currenttier) : null);
  const tierName=String((tr && tr.name) || p.currenttier_patched || '').trim();
  // Performance Score (patch 13.06) : la note Riot sur 500, sa mention et
  // l'appréciation par axe. Absent des parties d'avant le patch : null.
  const pf=p.performance||null;
  const ps=(pf && pf.score!=null && !isNaN(pf.score)) ? Math.round(Number(pf.score)) : null;
  const rt=pf && pf.ratings ? pf.ratings : null;
  return {k,d,a,hs,acs,adr,dd,kd,rounds,kast,shots:hsT,name:p.name||'?',tag:p.tag||'',team:p.team_id,
    agent:ag.name||(typeof p.agent==='string'?p.agent:'?'),
    agentId:ag.id||ag.uuid||'', tierId, tierName,
    ps, psGrade:(rt && rt.grade)||null, psR: rt ? Object.assign({}, rt.combat||{}, rt.utility||{}) : null};
}

// Note TOUS les joueurs d'une partie d'un coup : nécessaire pour connaître le
// classement de chacun dans le lobby. ctx : { rounds, forfeit, winByTeam }
export function applyScores(lines, ctx){
  ctx = ctx || {};
  const bases = lines.map(o => perfParts(o).reduce((s,p) => s + p.n * p.w, 0));
  const rank = {};                                    // index -> rang (1 = meilleur)
  bases.map((b,i)=>({b,i})).sort((x,y)=>y.b-x.b).forEach((e,idx)=>{ rank[e.i]=idx+1; });
  const n = lines.length, useLobby = n >= 6;          // pas de classement fiable à 1 joueur
  lines.forEach((o,i)=>{
    const d = perfDetail(o, {
      rounds: ctx.rounds != null ? ctx.rounds : o.rounds,
      forfeit: ctx.forfeit,
      win: ctx.winByTeam ? ctx.winByTeam[o.team] : undefined,
      rel: useLobby ? (n - rank[i]) / (n - 1) * 100 : null,
      rank: useLobby ? rank[i] : null,
      lobbyN: useLobby ? n : null,
    });
    o.score100 = d.score; o.detail = d;
    o.ctx = { rounds: ctx.rounds != null ? ctx.rounds : o.rounds, forfeit: !!ctx.forfeit,
              win: ctx.winByTeam ? ctx.winByTeam[o.team] : undefined,
              rel: useLobby ? (n - rank[i]) / (n - 1) * 100 : null,
              rank: useLobby ? rank[i] : null, lobbyN: useLobby ? n : null };
  });
  return lines;
}

// Ligne unique (format compact du blob) : pas de contexte de lobby.
export function statline(p,rounds,ctx,kast){
  const o=rawLine(p,rounds);
  if(kast!=null) o.kast=kast;
  const c=Object.assign({rounds}, ctx||{});
  const d=perfDetail(o, c);
  o.score100=d.score; o.detail=d; o.ctx=c;
  return o;
}
/* ============ DÉTAIL D'UNE PARTIE (timeline, faits d'armes, duels) ============
   Tout est extrait des données de round DÉJÀ téléchargées avec la partie.
   On ne garde que le résultat (compact, ~3 Ko) et pas les tableaux bruts, qui
   pèsent des centaines de Ko par match. */
export function matchFacts(m, roundsCount, me){
  const rs = Array.isArray(m && m.rounds) ? m.rounds : [];
  const kills = Array.isArray(m && m.kills) ? m.kills : [];
  const players = Array.isArray(m && m.players) ? m.players : [];
  if(!rs.length || !me) return null;
  const mp = me.puuid, myTeam = me.team_id;

  // Kills groupés par round, triés chronologiquement.
  const byRound = new Map();
  kills.forEach(k=>{ const r=num(k.round); if(!byRound.has(r)) byRound.set(r,[]); byRound.get(r).push(k); });
  byRound.forEach(list=>list.sort((a,b)=>num(a.time_in_round_in_ms)-num(b.time_in_round_in_ms)));

  const mates = players.filter(p=>p.team_id===myTeam && p.puuid!==mp).length;
  const foes  = players.filter(p=>p.team_id!==myTeam).length;
  // Plusieurs équipes : un round ne m'oppose qu'à UNE partie du lobby. Compter
  // les quatorze autres comme « ennemis vivants » fabriquerait des clutchs 1v13,
  // et le premier kill du lobby n'est pas forcément celui de mon duel.
  const multiTeam = !!multiTeamOf(players, m && m.teams);
  const teamSize = {};
  players.forEach(p=>{ teamSize[p.team_id]=(teamSize[p.team_id]||0)+1; });

  let firstBloods=0, firstDeaths=0, clutches=0, plants=0, defuses=0;
  const multi={}, clutchKinds=[];
  const dealt={}, received={};

  const timeline = rs.map((r,i)=>{
    const all = byRound.get(i) || [];
    const touchesMe = k => (k.killer&&k.killer.team===myTeam) || (k.victim&&k.victim.team===myTeam);
    const ks = multiTeam ? all.filter(touchesMe) : all;
    // Adversaires réels de ce round : les équipes croisées dans MON duel.
    let roundFoes = foes;
    if(multiTeam){
      const opp = new Set();
      ks.forEach(k=>{ [k.killer,k.victim].forEach(x=>{ if(x && x.team!=null && x.team!==myTeam) opp.add(x.team); }); });
      roundFoes = [...opp].reduce((n,t)=>n+(teamSize[t]||0), 0);
    }
    const mine = ks.filter(k=>k.killer&&k.killer.puuid===mp);
    const won = r.winning_team===myTeam;

    if(ks.length){
      if(ks[0].killer&&ks[0].killer.puuid===mp) firstBloods++;
      if(ks[0].victim&&ks[0].victim.puuid===mp) firstDeaths++;
    }
    if(mine.length>=2) multi[mine.length]=(multi[mine.length]||0)+1;

    // Ma ligne de stats sur ce round (arme, armure, dégâts, AFK…)
    const mst = (r.stats||[]).find(s=>s.player&&s.player.puuid===mp) || {};
    const eco = mst.economy||{}, st = mst.stats||{};
    let myDmg=0;
    (mst.damage_events||[]).forEach(d=>{
      myDmg += num(d.damage);
      const n=(d.player&&d.player.name)||'?';
      dealt[n]=(dealt[n]||0)+num(d.damage);
    });
    // Dégâts subis : ce que les autres m'ont infligé sur ce round.
    (r.stats||[]).forEach(s=>{
      if(!s.player || s.player.puuid===mp) return;
      (s.damage_events||[]).forEach(d=>{
        if(d.player && d.player.puuid===mp) received[s.player.name]=(received[s.player.name]||0)+num(d.damage);
      });
    });

    const pl=r.plant, df=r.defuse;
    if(pl && pl.player && pl.player.puuid===mp) plants++;
    if(df && df.player && df.player.puuid===mp) defuses++;

    // Clutch : je survis, tous mes coéquipiers sont morts, il restait des
    // ennemis à ce moment-là, et je conclus le round.
    const iDied = ks.some(k=>k.victim&&k.victim.puuid===mp);
    if(won && !iDied && mates>0){
      const mateDeaths = ks.filter(k=>k.victim&&k.victim.team===myTeam&&k.victim.puuid!==mp);
      if(mateDeaths.length>=mates){
        const tLast = num(mateDeaths[mateDeaths.length-1].time_in_round_in_ms);
        const foesDeadBefore = ks.filter(k=>k.victim&&k.victim.team!==myTeam&&num(k.time_in_round_in_ms)<=tLast).length;
        const alive = roundFoes - foesDeadBefore;
        const after = mine.filter(k=>num(k.time_in_round_in_ms)>tLast).length;
        if(alive>=1 && after>=1){ clutches++; clutchKinds.push(`1v${alive}`); }
      }
    }

    return { n:i+1, won, result:r.result||'', ceremony:(r.ceremony||'').replace(/^Ceremony/,''),
      myKills:mine.length, myDmg, myScore:num(st.score),
      weapon:(eco.weapon&&eco.weapon.name)||'', armor:(eco.armor&&eco.armor.name)||'',
      loadout:num(eco.loadout_value), afk:!!mst.was_afk,
      plant: pl?{ site:pl.site||'', by:(pl.player&&pl.player.name)||'', mine:!!(pl.player&&pl.player.puuid===mp) }:null,
      defuse: df?{ by:(df.player&&df.player.name)||'', mine:!!(df.player&&df.player.puuid===mp) }:null,
      // Le CAMP de chacun, pas seulement son nom : sans lui, le fil des
      // éliminations est une liste de pseudos où on ne sait pas qui tue qui.
      kills: ks.map(k=>({ killer:(k.killer&&k.killer.name)||'?', victim:(k.victim&&k.victim.name)||'?',
        weapon:(k.weapon&&k.weapon.name)||'', t:num(k.time_in_round_in_ms),
        mine:!!(k.killer&&k.killer.puuid===mp), onMe:!!(k.victim&&k.victim.puuid===mp),
        killerAlly:!!(k.killer&&k.killer.team===myTeam), victimAlly:!!(k.victim&&k.victim.team===myTeam),
        assists:(k.assistants||[]).map(a=>a&&a.name).filter(Boolean) })),
    };
  });

  // --- Armes : kills par arme (exact, depuis kills[]).
  //     Note : l'API ne fournit PAS le HS% par arme (aucun flag headshot sur un
  //     kill ni sur un damage_event), on ne l'invente donc pas.
  const wc={};
  kills.forEach(k=>{ if(k.killer&&k.killer.puuid===mp){ const w=(k.weapon&&k.weapon.name)||'—'; wc[w]=(wc[w]||0)+1; } });
  const weapons=Object.entries(wc).map(([name,n])=>({name,kills:n})).sort((a,b)=>b.kills-a.kills);

  // --- Précision : répartition exacte des tirs touchés (niveau match).
  const ms=me.stats||{};
  const head=num(ms.headshots), body=num(ms.bodyshots), leg=num(ms.legshots);
  const shotsTot=head+body+leg;
  const precision={ head, body, leg, total:shotsTot, hsPct: shotsTot?Math.round(head/shotsTot*100):0 };

  // --- Économie : achat moyen + répartition eco / demi-achat / full-buy avec le
  //     taux de victoire de chaque tranche.
  const ecoM=me.economy||{};
  const buckets={ eco:{n:0,won:0,label:'Eco (<2000)'}, half:{n:0,won:0,label:'Demi-achat'}, full:{n:0,won:0,label:'Full buy (≥3900)'} };
  timeline.forEach(r=>{ const b=r.loadout<2000?'eco':(r.loadout<3900?'half':'full'); buckets[b].n++; if(r.won) buckets[b].won++; });
  const avgFromTl = timeline.length ? Math.round(timeline.reduce((s,r)=>s+r.loadout,0)/timeline.length) : 0;
  const economy={
    avgLoadout: Math.round(num(ecoM.loadout_value&&ecoM.loadout_value.average)) || avgFromTl,
    avgSpent: Math.round(num(ecoM.spent&&ecoM.spent.average)),
    buckets,
  };

  // --- Utilitaire : casts de compétences (les clés varient selon les versions).
  const ac=me.ability_casts||{};
  const pick=(...k)=>{ for(const x of k){ if(ac[x]!=null) return num(ac[x]); } return 0; };
  const abilities={ grenade:pick('grenade','c_cast'), a1:pick('ability1','ability_1','q_cast'),
    a2:pick('ability2','ability_2','e_cast'), ult:pick('ultimate','x_cast') };
  abilities.total=abilities.grenade+abilities.a1+abilities.a2+abilities.ult;
  abilities.perRound=roundsCount?Math.round(abilities.total/roundsCount*10)/10:0;

  const duels = players.filter(p=>p.team_id!==myTeam).map(p=>({
    name:p.name, tag:p.tag, dealt:num(dealt[p.name]), received:num(received[p.name]),
  })).sort((a,b)=>(b.dealt+b.received)-(a.dealt+a.received));

  const lobby = players.map(p=>({
    name:p.name, tag:p.tag, team:p.team_id, mine:p.team_id===myTeam, isMe:p.puuid===mp,
    tier:(p.tier&&p.tier.name)||p.currenttier_patched||'',
    tierId:(p.tier&&p.tier.id!=null)?Number(p.tier.id):(p.currenttier!=null?Number(p.currenttier):null),
    party:p.party_id||'', agent:(p.agent&&p.agent.name)||'',
  }));
  // Groupes : on ne numérote que les party_id partagés par au moins 2 joueurs.
  const counts={}; lobby.forEach(p=>{ if(p.party) counts[p.party]=(counts[p.party]||0)+1; });
  const groups={}; let g=0;
  Object.keys(counts).forEach(id=>{ if(counts[id]>1) groups[id]=++g; });
  lobby.forEach(p=>{ p.group=groups[p.party]||0; });

  return { timeline, firstBloods, firstDeaths, multi, clutches, clutchKinds, plants, defuses,
           weapons, precision, economy, abilities, duels, lobby };
}

// Nom du mode de jeu, quel que soit le format renvoyé par l'API.
// Attention : queue peut être une chaîne, ou un objet dont "name" vaut null
// (ex. {id:"skirmish_2v2", name:null}) — il ne faut JAMAIS retomber sur l'objet.
export function modeName(meta){
  const q = meta && meta.queue;
  if(typeof q === 'string' && q) return q;
  if(q && typeof q === 'object') return q.name || q.id || q.mode_type || '';
  return (meta && (meta.mode || meta.mode_id)) || '';
}
export const modeKey = meta => String(modeName(meta)).toLowerCase();
/* Nom de mode affiché, en français (les noms du client Valorant FR). Les
   données gardent le nom anglais de l'API : les filtres et les tests de mode
   (classé, deathmatch…) s'appuient dessus. */
export const MODE_FR = { 'competitive':'Classé', 'unrated':'Non classé', 'deathmatch':'Combat à mort',
  'team deathmatch':'Combat à mort en équipe', 'custom game':'Partie perso', 'custom':'Partie perso',
  'swiftplay':'Vélocité', 'spike rush':'Spike Rush', 'escalation':'Escalade', 'replication':'Réplication',
  'snowball fight':'Bataille de boules de neige', 'premier':'Premier', 'unknown':'Partie perso',
  'all random one site':'Tout aléatoire, un site' };
export const modeFr = m => { const k=String(m||'').trim(); return MODE_FR[k.toLowerCase()] || k; };

/* Parties à PLUSIEURS équipes (Gauntlet: Glitched, patch 13.06 : 8 duos).
   Tout le reste du code suppose « ta team contre l'adverse » ; au-delà de deux
   équipes, « l'adverse » n'existe plus. On détecte la FORME de la partie, pas
   le nom du mode : le nom interne d'une file est souvent un nom de code (le
   Team Deathmatch s'appelait « hurm » dans l'API), il peut changer, et une
   règle sur la forme vaudra aussi pour le prochain mode du même genre.
   Plus de deux équipes ET des équipes de plusieurs joueurs : un chacun-pour-
   soi (deathmatch), quelle que soit la façon dont l'API l'encode, n'en est pas. */
export function multiTeamOf(players, teams){
  const size={};
  (players||[]).forEach(p=>{ if(p && p.team_id!=null) size[p.team_id]=(size[p.team_id]||0)+1; });
  (teams||[]).forEach(t=>{ if(t && t.team_id!=null && !(t.team_id in size)) size[t.team_id]=0; });
  const ids=Object.keys(size);
  if(ids.length<=2 || !ids.some(id=>size[id]>=2)) return null;
  return { count:ids.length };
}

// Libellé du résultat. À plusieurs équipes : sans verdict de l'API, « — »
// plutôt qu'une défaite supposée ; et le score est le bilan de rounds de mon
// équipe, qu'on nomme comme tel.
/* Performance Score à l'affichage. Partout où l'ACS était AFFICHÉ, on montre
   la note Riot quand la partie en a une, l'ACS sinon (parties d'avant le
   patch 13.06, qui n'ont pas de note). L'ACS reste la base de l'indice COSMO
   et des conseils de session : il existe pour toutes les parties, avant comme
   après le patch, et ses repères n'ont pas bougé. */
export const PS_GRADE = { pass:'Correct', merit:'Mérite', distinction:'Distinction', masterful:'Magistral' };
export const psGradeFr = g => g ? (PS_GRADE[String(g).toLowerCase()] || (String(g).charAt(0).toUpperCase()+String(g).slice(1))) : '';
export const perfVal = s => (s && s.ps!=null) ? { v:Math.round(s.ps), lab:'Perf.', ps:true }
                                       : { v:s && s.acs!=null ? Math.round(num(s.acs)) : null, lab:'ACS', ps:false };
export const perfAgg = st => (st && st.psN) ? { v:Math.round(st.ps), lab:'Perf.', ps:true, n:st.psN }
                                     : { v:st && st.acs!=null ? Math.round(num(st.acs)) : null, lab:'ACS', ps:false, n:0 };
export const PS_AXES = [['damage','Dégâts'],['kill_impact','Impact des kills'],['death_impact','Impact des morts'],['trades','Trades'],
  ['assists','Assists'],['utility_usage','Utilitaire'],['plants','Plants'],['defuses','Désamorçages']];
export const PS_ARROW = { double_up:['▲▲','up'], up:['▲','up'], neutral:['=','flat'], down:['▼','dn'], double_down:['▼▼','dn'] };

/* Deathmatch (chacun pour soi) : un seul gagnant sur 14, donc « DÉFAITE »
   s'affichait sur presque toutes les parties, même finies 2e. On affiche la
   place quand on la connaît (partie complète), « Deathmatch » sinon (format
   compact : un seul joueur, aucune place calculable). */
export function isFFA(M){ return !!(M && M.ffa); }
export function resultWord(M, low){
  let w;
  if(isFFA(M)) w = M.ffaPlace ? `${ordinalFr(M.ffaPlace)} / ${M.ffaN}` : 'Combat à mort';
  else w = M.result==='w' ? 'Victoire' : (M.result==='l' || !M.multi ? 'Défaite' : '—');
  return isFFA(M) ? w : (low ? w.toLowerCase() : w.toUpperCase());
}
export function scoreText(M){
  if(isFFA(M)) return '';
  return M.multi ? `${M.myScore}–${M.oppScore} en rounds` : `${M.myScore}–${M.oppScore}`;
}

/* Chacun pour soi : le mode le dit (« Deathmatch » tout court, pas « Team
   Deathmatch »), ou la forme : chaque joueur seul dans son « équipe ». */
export function ffaOf(players, meta){
  if(/^deathmatch$/i.test(String(modeName(meta)).trim())) return true;
  const ids=new Set((players||[]).map(p=>p && p.team_id));
  return (players||[]).length>=3 && ids.size===(players||[]).length;
}
// Place en chacun pour soi : au nombre de kills, puis au score.
export function ffaPlaceOf(players, me){
  const st=p=>p.stats||{};
  const sorted=[...players].sort((a,b)=>num(st(b).kills)-num(st(a).kills) || num(st(b).score)-num(st(a).score));
  const i=sorted.findIndex(p=>p===me || (p.puuid && p.puuid===me.puuid));
  return i>=0 ? i+1 : null;
}

// Normalise une partie au format "matches v4" (metadata + players[] + teams[]).
export function normMatch(m, targetState = STATE, opts){
  const meta=m.metadata||{};
  const players=Array.isArray(m.players)?m.players:[];
  const teams=Array.isArray(m.teams)?m.teams:[];
  const me=players.find(p=>p.puuid===targetState.puuid)
        || players.find(p=>(p.name||'').toLowerCase()===targetState.name.toLowerCase()&&(p.tag||'').toLowerCase()===targetState.tag.toLowerCase());

  const sorted = [...players].sort((a,b) => (num(b.stats?.score) - num(a.stats?.score)));
  const meIndex = me ? sorted.findIndex(p => p.puuid === me.puuid || ((p.name||'').toLowerCase()===(me.name||'').toLowerCase() && (p.tag||'').toLowerCase()===(me.tag||'').toLowerCase())) : -1;
  const placement = meIndex !== -1 ? meIndex + 1 : null;

  const T=id=>teams.find(t=>t.team_id===id);
  const rwon=t=>t&&t.rounds?num(t.rounds.won):0, rlost=t=>t&&t.rounds?num(t.rounds.lost):0;
  const multi=multiTeamOf(players, teams);
  const ffa=ffaOf(players, meta);
  const myTeam=me?T(me.team_id):null, oppTeam=teams.find(t=>myTeam&&t.team_id!==myTeam.team_id);
  let rounds=myTeam?rwon(myTeam)+rlost(myTeam):(rwon(T('Red'))+rwon(T('Blue')));
  if(!rounds) rounds=(Array.isArray(m.rounds)&&m.rounds.length)||24;
  let result='?';
  if(myTeam) result=(typeof myTeam.won==='boolean')?(myTeam.won?'w':'l')
    // À plusieurs équipes, comparer à « la première autre venue » n'a aucun
    // sens : sans verdict explicite de l'API, on ne sait pas, et on le dit.
    : (multi ? '?' : (rwon(myTeam)>=rwon(oppTeam)?'w':'l'));
  if(multi){
    // Le bilan de CHAQUE équipe, pour un scoreboard par équipe.
    multi.teams=teams.filter(t=>t && t.team_id!=null).map(t=>({ id:t.team_id, won:rwon(t), lost:rlost(t),
      winner: typeof t.won==='boolean' ? t.won : null }));
  }

  // Forfait : en compétitif/non classé il faut 13 rounds pour gagner. Si le
  // vainqueur en a moins, c'est que l'équipe adverse a déclaré forfait.
  const standard=/competitive|unrated|classé|compétitif/.test(modeKey(meta));
  const forfeit=standard && rounds>0 && rounds<FULL_ROUNDS*2 && Math.max(rwon(myTeam),rwon(oppTeam))<FULL_ROUNDS;

  // Indice de tous les joueurs (nécessaire pour le classement dans le lobby).
  const winByTeam={};
  teams.forEach(t=>{ if(t && t.team_id!=null && typeof t.won==='boolean') winByTeam[t.team_id]=t.won; });
  if(!Object.keys(winByTeam).length && myTeam) winByTeam[myTeam.team_id]=(result==='w');
  const kastMap=kastByPuuid(m, rounds);
  const lines=applyScores(players.map(p=>rawLine(p,rounds,kastMap)), {rounds, forfeit, winByTeam});
  const meIdx=me?players.indexOf(me):-1;
  const meStat=meIdx>=0?lines[meIdx]:null;
  if(meStat) meStat.placement = placement;
  // MVP désigné par Riot (patch 13.06) : le meilleur Performance Score.
  const mvpId = meta.mvp && meta.mvp.puuid;
  if(mvpId) players.forEach((p,i)=>{ if(lines[i]) lines[i].mvp = p.puuid===mvpId; });

  const startedMs=tsMs(meta);
  // Le détail par round (timeline, duels, éco) pèse ~28 Ko par partie et coûte
  // cher à extraire : on ne le calcule que si l'appelant va s'en servir.
  const wantFacts = !opts || opts.facts !== false;
  const facts = (me && wantFacts) ? matchFacts(m, rounds, me) : null;
  // Groupe de queue : les joueurs qui partagent MON party_id. Un party_id seul
  // (taille 1) = solo. Absent du format compact du blob -> null, pas 1.
  let party=null;
  if(me && me.party_id){
    const mates=players.filter(p=>p.party_id===me.party_id);
    party={ size:mates.length, names:mates.filter(p=>p.puuid!==me.puuid).map(p=>p.name||'?') };
  }
  return {players,rounds,lines,forfeit,facts,party,durMs:durMs(meta),
    map:(meta.map&&meta.map.name)||meta.map||'—',
    mode:modeName(meta)||'—',
    started: meta.started_at||meta.game_start_iso||msToIso(startedMs),
    startedMs,
    id: meta.match_id||meta.matchid||meta.matchId||null,
    region: meta.region||'',
    // À plusieurs équipes, le « score » est le bilan de rounds de MON équipe
    // (gagnés–perdus), pas un face-à-face avec une équipe prise au hasard.
    myScore:rwon(myTeam), oppScore:multi?rlost(myTeam):rwon(oppTeam), result,
    ...(multi ? { multi } : {}),
    ...(ffa ? { ffa:true, ffaN:players.length, ffaPlace:me?ffaPlaceOf(players, me):null } : {}),
    mvp: !!(meStat && meStat.mvp),
    me:meStat, myTeamId:me?me.team_id:'Blue'};
}

// Normalise une partie au format "stored-matches v1" (meta + stats + teams:{red,blue}).
// Ce format est compact (uniquement le joueur interrogé), pas la liste complète.
// `ext` : ce que le serveur a relevé sur la partie complète (KAST, classement dans
// le lobby, taille du groupe, note Riot). Absent des vieilles parties.
export function normStored(entry, targetState = STATE, ext = null){
  const meta=entry.meta||{}, st=entry.stats||{}, tms=entry.teams||{};
  const teamKey=(st.team||'').toLowerCase();
  const myScore=num(tms[teamKey]);
  const oppScore=num(tms[teamKey==='red'?'blue':'red']);
  let rounds=myScore+oppScore; if(!rounds) rounds=24;
  // Chacun pour soi : l'« équipe » est le puuid du joueur et le score des
  // équipes (13-13) ne veut rien dire — ni victoire ni défaite à en tirer.
  const ffa = /^deathmatch$/i.test(String(modeName(meta)).trim()) || (teamKey && teamKey!=='red' && teamKey!=='blue');
  const result=ffa ? '?' : (myScore>oppScore?'w':(myScore<oppScore?'l':'?'));
  const ch=st.character||{}, shots=st.shots||{}, dmg=st.damage||{};
  // On reconstruit un "player" brut pour réutiliser statline (mêmes calculs partout).
  const player={ puuid:st.puuid, name:targetState.name||st.name||'?', tag:targetState.tag||'', team_id:st.team,
    agent:{ id:ch.id||ch.uuid||'', name:ch.name||'?' },
    stats:{ kills:num(st.kills), deaths:num(st.deaths), assists:num(st.assists), score:num(st.score),
      headshots:num(shots.head), bodyshots:num(shots.body), legshots:num(shots.leg),
      damage:{ dealt:num(dmg.made), received:num(dmg.received) } } };
  const standard2=/competitive|unrated|classé|compétitif/.test(modeKey(meta));
  const forfeit=standard2 && rounds>0 && rounds<FULL_ROUNDS*2 && Math.max(myScore,oppScore)<FULL_ROUNDS;
  const x=ext||{};
  const meStat=statline(player, rounds, { forfeit, win: result==='?'?undefined:(result==='w'),
    ...(x.ln && !ffa ? { rel:(x.ln-x.rk)/(x.ln-1)*100, rank:x.rk, lobbyN:x.ln } : {}) }, x.ka!=null ? x.ka : null);
  meStat.placement=x.pl||null;
  if(x.ps!=null){ meStat.ps=Math.round(x.ps); meStat.psGrade=x.g||null; meStat.psR=x.r||null; }
  const startedMs=tsMs(meta);
  return { players:[player], rounds, partial:true, forfeit, party:x.pz?{size:x.pz,names:[]}:null, durMs:x.dur||durMs(meta), ...(x.mvp?{mvp:true}:{}),   // format compact : 1 seul joueur, détail complet chargeable à la demande
    map:(meta.map&&meta.map.name)||meta.map||'—',
    mode:modeName(meta)||'—',
    started: meta.started_at||meta.game_start_iso||msToIso(startedMs),
    startedMs,
    id: meta.id||meta.match_id||null,
    region: meta.region||'',
    myScore, oppScore, result, ...(ffa ? { ffa:true, ffaN:x.fn||null, ffaPlace:x.fp||null } : {}), me:meStat, myTeamId:st.team||'Blue' };
}

// Détecte le format puis normalise. v4 = "metadata", stored v1 = "meta"+"stats".
export function normalizeAny(raw, targetState = STATE, opts){
  if(!raw || typeof raw!=='object') return null;
  if(raw.metadata) return normMatch(raw, targetState, opts);
  if(raw.meta && raw.stats) return normStored(raw, targetState);
  return normMatch(raw, targetState, opts); // repli défensif (guards en place)
}

/* RR « hors partie » : ce que Riot ajoute ou retient en dehors du ±RR annoncé
   par la partie. Deux cas réels :
   - bonus de montée : Gogemine, Platine 2 · 87, gagne une partie à +13 et se
     retrouve Platine 3 · 10 (pas · 0) : +10 offerts en passant le palier ;
   - protection de rang : à Platine 3 · 10, une défaite à −14 s'arrête à
     Platine 3 · 0 : +4 rendus.
   Additionner les ±RR des parties donnait +12 sur sa journée, alors que son
   niveau a monté de +26. On lit l'écart sur l'elo (niveau continu) entre la
   partie et la précédente, et on ne le retient que si l'un de ces deux cas
   s'est produit (palier changé, ou défaite arrêtée à 0) : un écart sans
   raison, c'est plutôt une partie manquante dans l'historique. */
export const RR_BONUS_MAX = 40;
export function rrBonus(prev, e){
  if(!prev || !e || prev.elo==null || e.elo==null || e.change==null) return 0;
  const pe=Number(prev.elo), ee=Number(e.elo), c=Number(e.change);
  if([pe,ee,c].some(isNaN)) return 0;
  const diff=(ee-pe)-c;
  if(!diff || Math.abs(diff)>RR_BONUS_MAX) return 0;
  const tid=x=>(x && x.tier && x.tier.id!=null && !isNaN(x.tier.id)) ? Number(x.tier.id) : null;
  const tp=tid(prev), te=tid(e);
  const tierMoved = tp!=null && te!=null && tp!==te;
  const shield = c<0 && diff>0 && e.rr!=null && Number(e.rr)===0;
  return (tierMoved || shield) ? diff : 0;
}
// Ce que la partie a vraiment fait bouger : son ±RR + le bonus éventuel.
export const rrGain = rr => rr ? num(rr.change)+num(rr.bonus) : 0;
export const rrBonusLabel = (b, promo) => b>0
  ? (promo>0 ? `+${b} RR de bonus en montant de palier` : `+${b} RR rendus par la protection de rang`)
  : `${b} RR en changeant de palier`;

// Index match_id -> infos RR/rang, depuis la série RR normalisée (blob + live).
// change = RR gagné/perdu sur la game, tierName/icon = rang du joueur à ce moment-là.
export function rrIndexFromSeries(series){
  const idx={};
  let prevTier=null, prevElo=null;
  (series||[]).forEach(e=>{
    const tid = (e && e.tier && e.tier.id!=null && !isNaN(e.tier.id)) ? Number(e.tier.id) : null;
    if(e && e.id){
      const tierName = (e.tier&&e.tier.name) || '';
      const icon = (tierName && TIERS) ? (TIERS[tierName.toLowerCase()]||null) : null;
      // Montée ou descente de palier : le palier de CETTE partie comparé à celui
      // de la précédente. La série est triée chronologiquement (mergeRRclient),
      // donc « précédente » veut bien dire quelque chose.
      const promo = (tid!=null && prevTier!=null && tid!==prevTier) ? (tid>prevTier ? 1 : -1) : 0;
      const bonus=rrBonus(prevElo, e);
      idx[e.id]={ change:e.change, tierName, icon, rr:e.rr, season:e.season||null, promo, bonus };
    }
    if(e && e.elo!=null) prevElo=e;
    // Hors du `if` : une entrée sans match_id fait quand même avancer le palier
    // de référence, sinon une comparaison sauterait par-dessus.
    if(tid!=null) prevTier=tid;
  });
  return idx;
}
