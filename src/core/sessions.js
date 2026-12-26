import { matchDuration, rrGain } from './match.js';
import { STATE, fmtDay, fmtDur, fmtSpan, num, signed } from './util.js';

/* ===================== SESSIONS =====================
   Une SESSION = une suite de parties séparées par moins de SESSION_GAP.
   Le découpage se fait sur l'ÉCART entre la FIN d'une partie et le DÉBUT de la
   suivante — jamais sur le jour calendaire. Conséquences voulues :
     - une session du samedi 23h au dimanche 2h reste UNE session ;
     - deux sessions le même jour (midi puis 21h) restent DEUX sessions.
*/
export let SESSION_GAP_MIN = 120;               // écart (minutes) qui coupe une session
export const BASELINE_MIN = 6;                  // parties hors session nécessaires pour comparer
export const ANALYSIS_MAX = 5;                  // constats gardés par rubrique, les plus lourds d'abord
export const STACK_LABEL = {1:'Solo', 2:'Duo', 3:'Trio', 4:'Quatuor', 5:'5-stack'};
export const RANKED_RE = /competitive|class[ée]|comp[ée]titif/;
export const isRanked = M => RANKED_RE.test(String((M&&M.mode)||'').toLowerCase());
// Les rapports de session ne portent QUE sur les parties classées : un
// deathmatch ou un swiftplay n'a ni le même format, ni le même enjeu, et
// polluerait aussi bien le découpage que les moyennes.
export const rankedOnly = list => (list||[]).filter(isRanked);
export const memberKey = m => String((m&&m.name)||'').toLowerCase()+'#'+String((m&&m.tag)||'').toLowerCase();
/* Un identifiant d'acte ressemble à « e11a6 ». L'API renvoie parfois autre
   chose (« Unknown » sur une seule partie de stxwyy7, le 15 octobre) : pris
   pour un acte, il devenait « l'acte en cours » — une seule partie dedans, et
   la forme du moment de TOUT le roster tombait à « pas assez de parties ». */
export const isActId = s => /^e\d+a\d+$/i.test(String(s||'').trim());

export const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;
// Moyenne pondérée : une partie de 24 rounds pèse plus qu'un stomp en 13.
export function wavg(items, val, weight){
  let s=0, w=0;
  items.forEach(it=>{
    const v=val(it); if(v==null||isNaN(v)) return;
    const k=Math.max(1, num(weight?weight(it):1, 1));
    s+=v*k; w+=k;
  });
  return w ? s/w : null;
}

// Découpe une liste de parties normalisées en sessions (plus récente en premier).
export function buildSessions(matches, gapMs){
  const gap = gapMs!=null ? gapMs : SESSION_GAP_MIN*60000;
  const chrono=(matches||[]).filter(M=>M && M.startedMs>0).slice().sort((a,b)=>a.startedMs-b.startedMs);
  const out=[]; let cur=null;
  chrono.forEach(M=>{
    if(!cur || (M.startedMs - cur.endMs) > gap){
      cur={ matches:[], startMs:M.startedMs, endMs:0 };
      out.push(cur);
    }
    cur.matches.push(M);
    cur.endMs=Math.max(cur.endMs, M.startedMs + matchDuration(M));
  });
  out.forEach(s=>{ s.durationMs=s.endMs-s.startMs; s.key='s'+s.startMs; });
  return out.reverse();
}

// Agrégat de stats sur un paquet de parties (session OU référence long terme).
export function sessionStats(list){
  const P=(list||[]).filter(M=>M && M.me);
  const rounds=M=>num(M.rounds,1);
  const st={
    n:P.length,
    wins:P.filter(M=>M.result==='w').length,
    losses:P.filter(M=>M.result==='l').length,
    forfeits:P.filter(M=>M.forfeit).length,
    roundsWon:P.reduce((s,M)=>s+num(M.myScore),0),
    roundsLost:P.reduce((s,M)=>s+num(M.oppScore),0),
    totalRounds:P.reduce((s,M)=>s+rounds(M),0),
    index:wavg(P, M=>M.me.score100, rounds),
    acs:wavg(P, M=>M.me.acs, rounds),
    adr:wavg(P, M=>M.me.adr, rounds),
    dd:wavg(P, M=>M.me.dd, rounds),
    hs:wavg(P, M=>M.me.hs, M=>num(M.me.shots,1)),          // pondéré par les tirs touchés
    kast:wavg(P.filter(M=>M.me.kast!=null), M=>M.me.kast, rounds),
    k:P.reduce((s,M)=>s+num(M.me.k),0),
    d:P.reduce((s,M)=>s+num(M.me.d),0),
    a:P.reduce((s,M)=>s+num(M.me.a),0),
  };
  // Performance Score : moyenne sur les SEULES parties notées (patch 13.06).
  // Mélanger des notes et des ACS dans une même moyenne n'aurait aucun sens.
  const PSd=P.filter(M=>M.me.ps!=null);
  st.psN=PSd.length;
  st.ps=PSd.length ? wavg(PSd, M=>M.me.ps, rounds) : null;
  st.kd=st.d?st.k/st.d:st.k;
  st.kda=st.d?(st.k+st.a)/st.d:(st.k+st.a);
  st.dpr=st.totalRounds?st.d/st.totalRounds:null;          // morts par round
  st.winrate=st.n?st.wins/st.n*100:null;
  // RR : uniquement les parties classées dont on connaît la variation.
  const rr=P.filter(M=>isRanked(M) && M.rr && M.rr.change!=null);
  st.rrGames=rr.length;
  st.rrNet=rr.length?rr.reduce((s,M)=>s+rrGain(M.rr),0):null;
  st.rrBonus=rr.reduce((s,M)=>s+num(M.rr.bonus),0);         // dont : bonus de montée / protection
  return st;
}

// Agrégat des "faits d'armes" — présents seulement sur les parties au format
// complet (les parties compactes du blob n'ont pas le détail des rounds).
export function sessionFacts(list){
  const F=(list||[]).filter(M=>M && M.facts);
  if(!F.length) return null;
  const f={ n:F.length, rounds:0, firstBloods:0, firstDeaths:0, clutches:0, plants:0, defuses:0,
            multi:0, aces:0, k3plus:0, ecoN:0, ecoWon:0, halfN:0, halfWon:0, fullN:0, fullWon:0,
            head:0, body:0, leg:0, util:0, ult:0, afk:0 };
  const loads=[], wc={};
  F.forEach(M=>{
    const x=M.facts;
    const tl=Array.isArray(x.timeline)?x.timeline:[];
    f.rounds+=tl.length;
    f.afk+=tl.filter(r=>r && r.afk).length;
    f.firstBloods+=num(x.firstBloods); f.firstDeaths+=num(x.firstDeaths);
    f.clutches+=num(x.clutches); f.plants+=num(x.plants); f.defuses+=num(x.defuses);
    Object.keys(x.multi||{}).forEach(k=>{
      const n=num(x.multi[k]); f.multi+=n;
      if(num(k)>=5) f.aces+=n;
      if(num(k)>=3) f.k3plus+=n;       // 3k et plus : les rounds qu'on fait basculer seul
    });
    const b=(x.economy&&x.economy.buckets)||{};
    if(b.eco){ f.ecoN+=num(b.eco.n); f.ecoWon+=num(b.eco.won); }
    if(b.half){ f.halfN+=num(b.half.n); f.halfWon+=num(b.half.won); }   // le demi-achat était ignoré
    if(b.full){ f.fullN+=num(b.full.n); f.fullWon+=num(b.full.won); }
    if(x.economy&&x.economy.avgLoadout) loads.push(x.economy.avgLoadout);
    // Précision, utilitaire et armes : tout ça était déjà extrait de chaque
    // partie, et personne ne l'agrégeait — donc aucune règle ne pouvait le lire.
    const p=x.precision||{}; f.head+=num(p.head); f.body+=num(p.body); f.leg+=num(p.leg);
    const ab=x.abilities||{}; f.util+=num(ab.total); f.ult+=num(ab.ult);
    (Array.isArray(x.weapons)?x.weapons:[]).forEach(w=>{
      if(w && w.name) wc[w.name]=(wc[w.name]||0)+num(w.kills);
    });
  });
  f.avgLoadout=loads.length?Math.round(mean(loads)):null;
  f.ecoWR=f.ecoN?f.ecoWon/f.ecoN*100:null;
  f.halfWR=f.halfN?f.halfWon/f.halfN*100:null;
  f.fullWR=f.fullN?f.fullWon/f.fullN*100:null;
  f.shots=f.head+f.body+f.leg;
  f.legPct=f.shots?f.leg/f.shots*100:null;
  f.utilPerRound=f.rounds?f.util/f.rounds:null;
  f.ultPerGame=f.n?f.ult/f.n:null;
  const ws=Object.entries(wc).sort((a,b)=>b[1]-a[1]);
  f.kills=ws.reduce((sum,[,v])=>sum+v,0);
  f.topWeapon=ws.length?{ name:ws[0][0], kills:ws[0][1], share:f.kills?ws[0][1]/f.kills*100:0 }:null;
  return f;
}

// Référence de comparaison : les AUTRES parties du joueur, dans les MÊMES modes
// que la session (comparer une session de DM à des ranked n'aurait aucun sens).
export function sessionBaseline(session, allMatches){
  const modes=new Set(session.matches.map(M=>String(M.mode||'').toLowerCase()));
  const ids=new Set(session.matches.map(M=>M.id).filter(Boolean));
  const pool=(allMatches||[]).filter(M=>M && M.me && !ids.has(M.id)
    && modes.has(String(M.mode||'').toLowerCase()));
  if(pool.length<BASELINE_MIN) return null;
  const st=sessionStats(pool);
  st.facts=sessionFacts(pool);
  return st;
}

// Évolution DANS la session : moyenne d'indice de la 1re moitié vs la 2nde.
// C'est le signal "tilt / fatigue" — le plus utile d'un rapport de session.
export function sessionTrend(list){
  const P=(list||[]).filter(M=>M && M.me);
  if(P.length<4) return null;
  const h=Math.ceil(P.length/2);
  const first=mean(P.slice(0,h).map(M=>M.me.score100));
  const last=mean(P.slice(h).map(M=>M.me.score100));
  return { n:P.length, first:Math.round(first), last:Math.round(last), delta:Math.round(last-first) };
}

// Meilleur / pire regroupement (map, agent…) dans la session.
export function bestWorst(list, keyFn, minGames){
  const g={};
  (list||[]).forEach(M=>{ if(!M||!M.me) return; const k=keyFn(M); if(!k||k==='—') return; (g[k]=g[k]||[]).push(M); });
  const rows=Object.keys(g).filter(k=>g[k].length>=(minGames||2)).map(k=>({
    key:k, n:g[k].length,
    index:Math.round(mean(g[k].map(M=>M.me.score100))),
    wins:g[k].filter(M=>M.result==='w').length,
  }));
  if(rows.length<2) return null;
  rows.sort((a,b)=>b.index-a.index);
  return { best:rows[0], worst:rows[rows.length-1], rows };
}

/* --- Composition : solo / duo / trio ---------------------------------------
   Deux sources, volontairement distinctes :
   - le STACK COSMO, déduit du croisement des historiques par match_id (fiable
     sur TOUT l'historique, y compris les parties compactes du blob) ;
   - la TAILLE DE PARTY réelle (party_id), qui inclut les joueurs hors squad
     mais n'existe que sur les parties au format complet.
   On n'affiche la seconde que quand elle apporte quelque chose. */
export function matchSquadMates(M, squadIndex, selfKey){
  if(!M || !M.id || !squadIndex) return [];
  return (squadIndex[M.id]||[]).filter(e=>e.team===M.myTeamId && e.key!==selfKey);
}

export function sessionComposition(list, squadIndex, selfKey){
  const bySize={}, mates={};
  let partyKnown=0, partyMax=0, partyExtra=0;
  (list||[]).forEach(M=>{
    const others=matchSquadMates(M, squadIndex, selfKey);
    const size=others.length+1;
    bySize[size]=(bySize[size]||0)+1;
    others.forEach(e=>{ mates[e.key]=mates[e.key]||{ key:e.key, name:e.name, tag:e.tag, color:e.color, guest:!!e.guest, n:0 }; mates[e.key].n++; });
    if(M.party && M.party.size>0){
      partyKnown++;
      partyMax=Math.max(partyMax, M.party.size);
      partyExtra=Math.max(partyExtra, M.party.size-size);   // joueurs ni squad ni invités
    }
  });
  const sizes=Object.keys(bySize).map(Number).sort((a,b)=>bySize[b]-bySize[a] || b-a);
  // Une équipe Valorant compte 5 joueurs : au-delà, c'est du bruit de données
  // (doublon dans le roster, ancien pseudo encore présent…), on plafonne.
  const dominant=Math.min(sizes.length?sizes[0]:1, 5);
  const mixed=sizes.length>1;
  return {
    dominant, mixed, bySize,
    label:STACK_LABEL[dominant]||(dominant+'-stack'),
    mates:Object.keys(mates).map(k=>mates[k]).sort((a,b)=>b.n-a.n),
    partyKnown, partyMax, partyExtra:Math.max(0,partyExtra),
  };
}

// Verdict d'une session : croise la PERFORMANCE (vs ta référence) et le
// RÉSULTAT (RR, sinon winrate). Les deux peuvent diverger — c'est justement
// l'information intéressante ("bien joué, mal payé").
export function sessionVerdict(st, base, trend){
  const d=(base && st.index!=null && base.index!=null) ? st.index-base.index : null;
  const perfUp=d!=null && d>=5, perfDown=d!=null && d<=-5;
  const resUp  = st.rrNet!=null ? st.rrNet>0  : (st.winrate!=null && st.winrate>=60);
  const resDown= st.rrNet!=null ? st.rrNet<0  : (st.winrate!=null && st.winrate<=40);
  let word='SESSION MOYENNE', tone='mid', line='Ni bonne ni mauvaise : tu es resté dans tes standards.';
  if(perfUp&&resUp)        { word='GROSSE SESSION';      tone='good'; line='Au-dessus de ton niveau habituel ET ça a payé.'; }
  else if(perfUp&&resDown) { word='BIEN JOUÉ, MAL PAYÉ'; tone='mixed';line='Tu as mieux joué que d\'habitude, le résultat n\'a pas suivi.'; }
  else if(perfDown&&resUp) { word='SESSION PORTÉE';      tone='mixed';line='Les résultats sont là, mais pas grâce à toi cette fois.'; }
  else if(perfDown&&resDown){word='SESSION À OUBLIER';   tone='bad';  line='En dessous de ton niveau, et la sanction est tombée.'; }
  else if(perfUp)          { word='BONNE SESSION';       tone='good'; line='Au-dessus de ta moyenne sur ces modes.'; }
  else if(perfDown)        { word='SESSION EN DESSOUS';  tone='bad';  line='En dessous de ta moyenne sur ces modes.'; }
  else if(resUp)           { word='SESSION POSITIVE';    tone='good'; line='Perf habituelle, mais le bilan est bon.'; }
  else if(resDown)         { word='SESSION NÉGATIVE';    tone='bad';  line='Perf habituelle, mais le bilan est mauvais.'; }
  if(trend && trend.delta<=-10 && tone!=='good') line+=' Et tu as clairement baissé en cours de route.';
  return { word, tone, line, dIndex:d };
}

/* Analyse complète d'une session -> verdict + ce qui allait / n'allait pas /
   à améliorer. Chaque règle est GARDÉE : si la donnée manque (pas de référence,
   pas de détail de round), la règle ne produit rien plutôt que d'inventer. */
export function analyzeSession(session, ctx){
  ctx=ctx||{};
  const ms=session.matches.filter(M=>M && M.me);
  const st=sessionStats(ms);
  const facts=sessionFacts(ms);
  const base=ctx.baseline||null;
  const bf=base&&base.facts||null;
  const trend=sessionTrend(ms);
  const good=[], bad=[], tips=[];
  // Le poids hiérarchise : à la fin on garde les plus significatifs, sinon un
  // rapport de neuf parties devient un mur qu'on ne lit plus.
  const G=(t,x,w)=>good.push({title:t,text:x,w:w||50});
  const B=(t,x,w)=>bad.push({title:t,text:x,w:w||50});
  const T=(t,x,w)=>tips.push({title:t,text:x,w:w||50});
  const one=v=>Math.round(v*100)/100;
  const sign=v=>(v>0?'+':'')+v;
  const d=(a,b)=>(a==null||b==null)?null:a-b;

  const dIdx=d(st.index, base&&base.index), dAcs=d(st.acs, base&&base.acs);
  const dAdr=d(st.adr, base&&base.adr),     dHs=d(st.hs, base&&base.hs);
  const dKd=d(st.kd, base&&base.kd),        dDpr=d(st.dpr, base&&base.dpr);
  const dKast=(st.kast!=null&&base&&base.kast!=null)?st.kast-base.kast:null;

  // --- Performance globale vs ta référence
  if(dIdx!=null && dIdx>=6)  G('Au-dessus de ton niveau', `Indice moyen ${Math.round(st.index)} contre ${Math.round(base.index)} d'habitude (${sign(Math.round(dIdx))}).`, 95);
  if(dIdx!=null && dIdx<=-6) B('En dessous de ton niveau', `Indice moyen ${Math.round(st.index)} contre ${Math.round(base.index)} d'habitude (${sign(Math.round(dIdx))}).`, 95);

  // --- Impact
  if(dAcs!=null && dAcs>=15)  G('Impact en hausse', `${Math.round(st.acs)} ACS contre ${Math.round(base.acs)} en moyenne.`, 80);
  if(dAcs!=null && dAcs<=-15) B('Impact en baisse', `${Math.round(st.acs)} ACS contre ${Math.round(base.acs)} en moyenne.`, 80);
  if(dAdr!=null && dAdr<=-12){
    B('Moins de dégâts', `${Math.round(st.adr)} ADR contre ${Math.round(base.adr)} d'habitude.`, 76);
    T('Cherche le dégât, pas le kill', 'Tire sur tout ce qui dépasse : un adversaire à 40 PV, c\'est un round gagné par ton équipe même si tu ne le finis pas.');
  }

  // --- Duels & survie
  if(dKd!=null && dKd>=0.25)  G('Duels gagnés', `K/D ${one(st.kd)} contre ${one(base.kd)} d'habitude.`, 80);
  if(dKd!=null && dKd<=-0.25) B('Duels perdus', `K/D ${one(st.kd)} contre ${one(base.kd)} d'habitude.`, 80);
  if(dDpr!=null && dDpr>=0.06){
    B('Tu meurs plus souvent', `${one(st.dpr)} mort par round contre ${one(base.dpr)} d'habitude.`, 82);
    T('Prends moins de duels gratuits', 'Attends l\'utilitaire et le trade de ton coéquipier avant d\'ouvrir. Une mort en début de round coûte le round entier.');
  }
  if(dKast!=null && dKast>=6)  G('Toujours dans le coup', `KAST ${Math.round(st.kast)}% contre ${Math.round(base.kast)}% d'habitude.`, 78);
  if(dKast!=null && dKast<=-6){
    B('Souvent hors du coup', `KAST ${Math.round(st.kast)}% contre ${Math.round(base.kast)}% d'habitude : beaucoup de rounds sans kill, sans assist, sans survie et sans trade.`);
    T('Joue plus proche de ton équipe', 'Le KAST monte tout seul quand tu es tradable : reste à portée d\'un coéquipier au lieu de tenir un angle isolé.');
  }

  // --- Visée
  if(dHs!=null && dHs>=4)  G('Visée au-dessus de ton niveau', `${Math.round(st.hs)}% de headshots contre ${Math.round(base.hs)}% d'habitude.`, 68);
  if(dHs!=null && dHs<=-4){
    B('Visée en dessous', `${Math.round(st.hs)}% de headshots contre ${Math.round(base.hs)}% d'habitude.`);
    T('Échauffe-toi avant de lancer', '10 minutes de Range ou un deathmatch avant la première classée : la première partie d\'une session est presque toujours la moins précise.');
  }

  // --- Entrées de round (nécessite le détail des rounds)
  if(facts && facts.n>=2){
    if(facts.firstDeaths>=4 && facts.firstDeaths>=facts.firstBloods*2){
      B('Tu meurs souvent en premier', `${facts.firstDeaths} premières morts pour ${facts.firstBloods} premiers sangs sur ${facts.n} partie${facts.n>1?'s':''} détaillée${facts.n>1?'s':''}.`);
      T('Ne rentre pas en premier sans info', 'Laisse partir un flash, un drone ou un coéquipier avant de prendre l\'angle. Sinon ton équipe joue le round à 4 contre 5.');
    }
    if(facts.firstBloods>=4 && facts.firstBloods>=facts.firstDeaths*1.5)
      G('Tu ouvres bien les rounds', `${facts.firstBloods} premiers sangs pour seulement ${facts.firstDeaths} premières morts.`, 74);
    if(facts.clutches>=2) G('Clutch', `${facts.clutches} rounds gagnés en dernier survivant.`, 70);
    if(facts.aces>=1) G('Ace', `${facts.aces} ace${facts.aces>1?'s':''} dans la session.`, 76);
    if(facts.ecoWR!=null && facts.ecoN>=5 && facts.ecoWR>=35)
      G('Bons rounds d\'eco', `${Math.round(facts.ecoWR)}% de rounds gagnés en eco (${facts.ecoN} rounds).`, 58);
    if(facts.fullWR!=null && facts.fullN>=8 && facts.fullWR<=40){
      B('Full buys gâchés', `Seulement ${Math.round(facts.fullWR)}% de rounds gagnés en full buy (${facts.fullN} rounds).`);
      T('Le problème n\'est pas l\'argent', 'Avec l\'arme il reste l\'exécution : jouez les rounds ensemble, avec un plan de prise de site, plutôt qu\'en solo.');
    }
  }

  // --- Tilt / durée de session
  if(trend){
    if(trend.delta>=8) G('Montée en régime', `Indice ${trend.first} sur la première moitié, ${trend.last} sur la seconde (${sign(trend.delta)}).`, 80);
    if(trend.delta<=-8){
      B('Tu baisses en cours de session', `Indice ${trend.first} sur la première moitié, ${trend.last} sur la seconde (${sign(trend.delta)}).`);
      T('Coupe plus tôt', `Sur cette session, tes meilleures parties sont les premières. Au-delà de ${Math.ceil(trend.n/2)} parties d'affilée, une pause vaut mieux qu'une partie de plus.`);
    }
  }
  if(st.n>=8 && (!trend || trend.delta<0))
    T('Session longue', `${st.n} parties d'affilée, sans progression sur la fin. Découpe en deux sessions avec une vraie coupure.`);

  /* --- CE QUI SE LIT SANS RÉFÉRENCE ------------------------------------------
     Jusqu'ici tout se jouait en écart à SES habitudes. Conséquence : une
     session « dans ses eaux » ne produisait rien, alors que c'est le cas le
     plus fréquent. Les repères ci-dessous sont absolus, et ce ne sont pas des
     chiffres inventés : ce sont ceux sur lesquels l'indice COSMO lui-même est
     calibré (cf. perfParts — 200 ACS, 140 ADR, 70 % KAST, 20 % HS, 0,65 mort
     par round valent « moyen en ranked »). */
  if(st.n>=3){
    // Le constat le plus actionnable qui existe : présent dans les rounds, mais
    // perdant ses duels. Le KAST dit qu'on contribue, le K/D dit qu'on meurt.
    if(st.kast!=null && st.kast>=62 && st.kd<=0.90){
      B('Présent partout, mais tu perds tes duels',
        `KAST ${Math.round(st.kast)}% — tu es dans le coup sur la plupart des rounds — pour un K/D de ${one(st.kd)}. Tu apportes, mais tu sors perdant des échanges.`, 92);
      T('Cherche le second contact',
        `Laisse un coéquipier prendre le duel en premier et arrive en soutien pour le trade. À KAST égal, c'est ce qui fait remonter un K/D comme le tien (${one(st.kd)}) sans rien changer à ta visée.`, 92);
    }
    if(st.kast!=null && st.kast>=74)
      G('Présent dans presque tous les rounds', `KAST ${Math.round(st.kast)}% : très peu de rounds où tu n'apportes rien.`, 72);
    if(st.dpr!=null && st.dpr>=0.80){
      B('Tu meurs presque à chaque round', `${one(st.dpr)} mort par round (0.65 est la moyenne en ranked).`, 86);
      T('Choisis tes duels', 'Sur un round perdu d\'avance, garde ton arme et ta vie : une mort gratuite en fin de round coûte aussi le round suivant.', 86);
    }
    // Repli absolu : l'écart à l'habitude n'a rien dit, mais le niveau, lui, parle.
    if(st.adr!=null && st.adr<=120 && !(dAdr!=null && dAdr<=-12)){
      B('Peu de dégâts par round', `${Math.round(st.adr)} ADR (140 est la moyenne en ranked).`, 78);
      T('Tire sur tout ce qui dépasse', 'Un adversaire laissé à 40 PV est un round à moitié gagné pour ton équipe. Le dégât compte même sans le kill.', 78);
    }
    if(st.adr!=null && st.adr>=165)
      G('Tu pèses sur chaque round', `${Math.round(st.adr)} ADR, bien au-dessus de la moyenne en ranked.`, 66);
    if(st.hs!=null && st.hs<=13 && !(dHs!=null && dHs<=-4)){
      B('Visée basse', `${Math.round(st.hs)}% de headshots (20 % est la moyenne en ranked).`, 64);
      T('Travaille la hauteur de crosshair', 'Garde le viseur à hauteur de tête en te déplaçant : la plupart des headshots manqués sont des visées trop basses au moment du contact.', 64);
    }
  }

  /* --- CE QUE LE DÉTAIL DES ROUNDS DIT ET QU'ON N'ÉCOUTAIT PAS ---------------
     L'utilitaire, la précision, les demi-achats, les plants et les multikills
     étaient extraits de chaque partie et agrégés… sans qu'aucune règle ne les
     lise. C'est là que se trouvaient les conseils les plus concrets. */
  if(facts && facts.n>=3){
    if(facts.utilPerRound!=null && facts.rounds>=40 && facts.utilPerRound<=0.7){
      B('Ton kit reste dans la poche', `${one(facts.utilPerRound)} compétence par round sur ${facts.rounds} rounds.`, 84);
      T('Dépense ton utilitaire chaque round', 'Une compétence non utilisée vaut zéro. Elles se rechargent : joue-les tôt, même imparfaitement, plutôt que de les garder pour un moment parfait qui n\'arrive pas.', 84);
    }
    if(facts.utilPerRound!=null && facts.rounds>=40 && facts.utilPerRound>=1.4)
      G('Tu joues ton kit', `${one(facts.utilPerRound)} compétence par round : l\'utilitaire part au bon rythme.`, 62);
    if(facts.ultPerGame!=null && facts.n>=4 && facts.ultPerGame<=0.8){
      B('Tes ultimes finissent inutilisés', `${one(facts.ultPerGame)} ultime par partie en moyenne.`, 70);
      T('Un ultime gardé est un ultime perdu', 'Utilise-le sur le round où il change quelque chose, pas sur le round parfait. À la fin de la partie il ne vaut plus rien.', 70);
    }
    if(facts.legPct!=null && facts.shots>=150 && facts.legPct>=12){
      B('Beaucoup de balles dans les jambes', `${Math.round(facts.legPct)}% de tes tirs touchés partent dans les jambes.`, 66);
      T('Contrôle la descente du recul', 'Tire par rafales courtes et redescends le viseur entre deux : les balles dans les jambes sont presque toujours une rafale trop longue.', 66);
    }
    if(facts.k3plus>=3)
      G('Tu fais basculer des rounds seul', `${facts.k3plus} rounds à 3 éliminations ou plus.`, 68);
    if(facts.plants+facts.defuses>=8)
      G('Tu joues l\'objectif', `${facts.plants} spike${facts.plants>1?'s':''} posée${facts.plants>1?'s':''} et ${facts.defuses} désamorçage${facts.defuses>1?'s':''}.`, 60);
    if(facts.halfWR!=null && facts.halfN>=10 && facts.halfWR<=30){
      B('Les demi-achats ne passent pas', `${Math.round(facts.halfWR)}% de rounds gagnés en demi-achat (${facts.halfN} rounds).`, 62);
      T('Décidez l\'achat ensemble', 'Un demi-achat en ordre dispersé est le pire des deux mondes. Soit toute l\'équipe achète, soit toute l\'équipe économise.', 62);
    }
    if(facts.afk>0)
      B('Rounds joués en AFK', `${facts.afk} round${facts.afk>1?'s':''} où tu es marqué absent — à 4 contre 5, le round est perdu d\'avance.`, 58);
    // L'arme seule ne dit rien ; couplée à des rounds pauvres, elle dit quelque chose.
    if(facts.topWeapon && facts.kills>=50 && facts.topWeapon.share>=75
       && ((facts.ecoWR!=null && facts.ecoWR<=20) || (facts.halfWR!=null && facts.halfN>=10 && facts.halfWR<=30)))
      T('Travaille une deuxième arme', `${Math.round(facts.topWeapon.share)}% de tes éliminations sont au ${facts.topWeapon.name}. Les rounds d\'eco et de demi-achat se gagnent avec les autres — Sheriff, Spectre, Bulldog.`, 56);
  }

  /* --- COMPARAISON AUX FAITS D'ARMES HABITUELS ------------------------------
     `base.facts` était calculé puis jamais lu. */
  if(facts && bf && facts.n>=3 && bf.n>=6){
    const fdNow=facts.firstDeaths/facts.n, fdBase=bf.firstDeaths/bf.n;
    if(fdNow>=fdBase+0.8 && facts.firstDeaths>=3){
      B('Tu meurs en premier plus que d\'habitude',
        `${one(fdNow)} première mort par partie contre ${one(fdBase)} d\'habitude.`, 80);
      T('Ralentis les entrées', 'Sur cette session tu prends le premier contact plus souvent que d\'ordinaire. Laisse l\'info venir avant de prendre l\'angle.', 80);
    }
    const utilNow=facts.utilPerRound, utilBase=bf.utilPerRound;
    if(utilNow!=null && utilBase!=null && utilNow<=utilBase-0.25 && facts.rounds>=40)
      B('Tu utilises moins ton kit que d\'habitude', `${one(utilNow)} compétence par round contre ${one(utilBase)} d\'ordinaire.`, 72);
  }

  // --- Bilan
  if(st.n>=3 && st.winrate>=70) G('Série gagnante', `${st.wins} victoires sur ${st.n} parties.`, 72);
  if(st.n>=3 && st.winrate<=30) B('Série perdante', `${st.losses} défaites sur ${st.n} parties.`, 72);
  if(st.rrNet!=null && st.rrNet>=30) G('RR bien remonté', `${sign(st.rrNet)} RR sur ${st.rrGames} partie${st.rrGames>1?'s':''} classée${st.rrGames>1?'s':''}.`, 74);
  if(st.rrNet!=null && st.rrNet<=-30) B('RR lâché', `${st.rrNet} RR sur ${st.rrGames} partie${st.rrGames>1?'s':''} classée${st.rrGames>1?'s':''}.`, 74);

  /* --- NUANCES -------------------------------------------------------------
     Entre « rien à signaler » et « constat net » il y a une zone où quelque
     chose bouge quand même. Ces règles ne se déclenchent QUE si la règle forte
     correspondante n'a rien dit, et elles le disent avec les mots qui vont :
     « légèrement », « un peu ». Poids faible : elles passent en dernier. */
  if(dIdx!=null && dIdx>=3 && dIdx<6)
    G('Légèrement au-dessus de tes standards', `Indice ${Math.round(st.index)} contre ${Math.round(base.index)} d'habitude.`, 40);
  if(dIdx!=null && dIdx<=-3 && dIdx>-6)
    B('Légèrement en dessous de tes standards', `Indice ${Math.round(st.index)} contre ${Math.round(base.index)} d'habitude.`, 40);
  if(dKast!=null && dKast<=-3 && dKast>-6)
    B('Un peu moins dans le coup', `KAST ${Math.round(st.kast)}% contre ${Math.round(base.kast)}% d'habitude.`, 38);
  if(trend){
    if(trend.delta>=4 && trend.delta<8)
      G('Tu as redressé la barre', `Indice ${trend.first} sur la première moitié, ${trend.last} sur la seconde (${sign(trend.delta)}) : la session s'est terminée mieux qu'elle n'a commencé.`, 46);
    if(trend.delta<=-4 && trend.delta>-8){
      B('Tu t\'effrites en fin de session', `Indice ${trend.first} puis ${trend.last} (${sign(trend.delta)}).`, 46);
      T('Une pause avant la partie de trop', `La baisse est légère mais elle est là. Après ${Math.ceil(trend.n/2)} parties, dix minutes debout valent mieux qu'une relance immédiate.`, 46);
    }
  }

  // --- Divergence perf / résultat : le constat le plus utile de tous.
  if(dIdx!=null){
    if(dIdx>=5 && st.rrNet!=null && st.rrNet<0)
      T('Rien à changer côté perso', 'Tu as joué au-dessus de ta moyenne et tu as quand même perdu du RR. Ce genre de session ne se corrige pas : elle se rejoue.');
    if(dIdx<=-5 && st.rrNet!=null && st.rrNet>0)
      T('Le RR cache ta perf', 'Le bilan RR est positif alors que tu étais en dessous de ta moyenne : ne prends pas cette session comme une référence.');
  }

  // --- Maps & agents de la session
  const maps=bestWorst(ms, M=>M.map, 2);
  if(maps && maps.best.index-maps.worst.index>=10){
    G('Ta map de la session', `${maps.best.key} — indice ${maps.best.index} sur ${maps.best.n} partie${maps.best.n>1?'s':''}.`, 60);
    B('Ta map compliquée', `${maps.worst.key} — indice ${maps.worst.index} sur ${maps.worst.n} partie${maps.worst.n>1?'s':''}.`, 60);
  }
  const ags=bestWorst(ms, M=>M.me.agent, 2);
  if(ags && ags.best.index-ags.worst.index>=10)
    T('Choix d\'agent', `${ags.best.key} t'a bien réussi (indice ${ags.best.index}) là où ${ags.worst.key} a moins marché (${ags.worst.index}). À garder en tête au prochain agent select.`, 60);
  // Une map nettement en dessous du reste de la session mérite d'être nommée,
  // même quand l'écart avec la meilleure ne suffit pas à faire une paire.
  if(maps && maps.rows.length>=2 && st.index!=null && maps.worst.index<=st.index-8 && !(maps.best.index-maps.worst.index>=10))
    T('Une map à retravailler', `${maps.worst.key} : indice ${maps.worst.index} sur ${maps.worst.n} partie${maps.worst.n>1?'s':''}, contre ${Math.round(st.index)} sur l'ensemble de la session.`, 52);

  if(st.forfeits>0)
    T('Parties écourtées', `${st.forfeits} partie${st.forfeits>1?'s':''} coupée${st.forfeits>1?'s':''} par forfait : l'échantillon est trop court pour juger, l'indice a été rapproché de la moyenne.`);

  /* --- PLANCHER ------------------------------------------------------------
     Après neuf parties, repartir sans un seul angle de travail n'aide personne.
     On n'invente rien pour autant : on nomme le point RÉELLEMENT le plus faible
     de la session, et on dit explicitement qu'il reste dans les eaux du joueur.
     Le classement se fait en fraction du seuil auquel la règle forte se serait
     déclenchée — c'est ce qui rend comparables des unités qui ne le sont pas
     (un ACS et un K/D ne se soustraient pas). */
  if(!tips.length && st.n>=3){
    const rel=[
      { lab:'ton indice',  cur:Math.round(st.index||0),        ref:base&&Math.round(base.index||0),  d:dIdx,  seuil:6 },
      { lab:'ton ACS',     cur:Math.round(st.acs||0),          ref:base&&Math.round(base.acs||0),    d:dAcs,  seuil:15 },
      { lab:'ton ADR',     cur:Math.round(st.adr||0),          ref:base&&Math.round(base.adr||0),    d:dAdr,  seuil:12 },
      { lab:'ton K/D',     cur:one(st.kd||0),                  ref:base&&one(base.kd||0),            d:dKd,   seuil:0.25 },
      { lab:'ton HS%',     cur:Math.round(st.hs||0)+'%',       ref:base&&(Math.round(base.hs||0)+'%'), d:dHs, seuil:4 },
      { lab:'ton KAST',    cur:(st.kast!=null?Math.round(st.kast)+'%':null), ref:base&&base.kast!=null?Math.round(base.kast)+'%':null, d:dKast, seuil:6 },
    ].filter(x=>x.d!=null && x.cur!=null && x.ref!=null)
     .map(x=>({ ...x, ratio:x.d/x.seuil }))
     .sort((a,b)=>a.ratio-b.ratio)[0];

    if(rel && rel.ratio<0){
      T('Rien ne ressort — mais si tu veux un angle',
        `Tout est resté dans tes eaux sur cette session. Le point le plus faible est ${rel.lab} : ${rel.cur} contre ${rel.ref} d'habitude. Ce n'est pas un problème, c'est juste là qu'il y a le plus à gagner.`, 30);
    }else if(!base){
      // Sans référence, l'écart à la moyenne ranked reste mesurable.
      const abs=[
        { lab:'ton ACS',  cur:Math.round(st.acs||0),     ratio:((st.acs||0)-200)/200 },
        { lab:'ton ADR',  cur:Math.round(st.adr||0),     ratio:((st.adr||0)-140)/140 },
        { lab:'ton HS%',  cur:Math.round(st.hs||0)+'%',  ratio:((st.hs||0)-20)/20 },
      ].sort((a,b)=>a.ratio-b.ratio)[0];
      if(abs && abs.ratio<0)
        T('Un angle de travail, à défaut de référence',
          `Sans historique pour te comparer, le repère reste la moyenne en ranked : ${abs.lab} est à ${abs.cur}, en dessous. C'est là qu'il y a le plus à gagner.`, 30);
    }
  }

  if(!base) T('Pas encore de référence', `Il faut au moins ${BASELINE_MIN} autres parties dans les mêmes modes pour comparer cette session à tes habitudes. Reviens quand l'historique aura grossi.`, 100);

  /* Trop de constats tue le constat. On garde les plus significatifs, du plus
     au moins important — le poids est fixé à chaque règle, jamais au hasard. */
  const top=(arr,n)=>arr.slice().sort((a,b)=>(b.w||0)-(a.w||0)).slice(0,n);
  return { st, facts, base, trend, maps, ags,
           verdict:sessionVerdict(st, base, trend),
           good:top(good, ANALYSIS_MAX), bad:top(bad, ANALYSIS_MAX), tips:top(tips, ANALYSIS_MAX) };
}

// Rapport COMMUN : chaque membre COSMO présent dans la session, avec ses
// propres stats sur LES PARTIES DE CETTE SESSION uniquement.
// Stats d'un coéquipier sur UNE partie. Deux provenances : son propre
// historique quand on l'a (e.M), sinon le scoreboard complet de la partie —
// indispensable pour les parties récentes, où son blob n'a pas encore été
// rafraîchi (ou vient d'être remis à zéro par un changement de pseudo).
export function mateMatch(M, e){
  if(e.M) return e.M;
  if(!M || !Array.isArray(M.players) || !Array.isArray(M.lines)) return null;
  const i=M.players.findIndex(p=>p && (memberKey(p)===e.key || (p.puuid && PUUID_MEMBER[p.puuid]===e.key)));
  const line=i>=0 ? M.lines[i] : null;
  if(!line) return null;
  const same = e.team===M.myTeamId;
  return { id:M.id, rounds:M.rounds, mode:M.mode, map:M.map, startedMs:M.startedMs,
           forfeit:M.forfeit, myTeamId:e.team, me:line, rr:null,   // son ±RR n'est pas dans MA partie
           result: same ? M.result : (M.result==='w'?'l':(M.result==='l'?'w':'?')),
           myScore: same ? M.myScore : M.oppScore,
           oppScore: same ? M.oppScore : M.myScore };
}

export function sessionSquadReport(session, squadIndex, selfKey, selfInfo){
  const per={};
  (session.matches||[]).forEach(M=>{
    ((squadIndex||{})[M.id]||[]).forEach(e=>{
      if(e.team!==M.myTeamId) return;              // adversaire : pas la même session
      const mm=mateMatch(M, e); if(!mm) return;
      const r=per[e.key]||(per[e.key]={ key:e.key, name:e.name, tag:e.tag, color:e.color, guest:!!e.guest, matches:[] });
      r.matches.push(mm);
    });
  });
  // Le joueur du profil : on utilise SES parties (format riche) plutôt que la
  // version compacte du blob, pour rester cohérent avec le reste de la page.
  const me=selfInfo||{ name:(typeof STATE!=='undefined'&&STATE.name)||'moi', tag:(typeof STATE!=='undefined'&&STATE.tag)||'' };
  per[selfKey]={ key:selfKey, name:me.name, tag:me.tag, color:me.color||'', matches:session.matches.slice(), self:true };
  return Object.keys(per).map(k=>{
    const r=per[k];
    r.st=sessionStats(r.matches);
    r.n=r.st.n;
    return r;
  }).filter(r=>r.n>0).sort((x,y)=>(y.st.index||0)-(x.st.index||0));
}

/* --- Qui a joué avec qui (index match_id -> membres du roster) --------------
   Deux sources complémentaires, toutes deux ancrées sur le ROSTER courant :

   1. Les parties au format COMPLET (matches v4) : elles contiennent tout le
      lobby avec le pseudo ACTUEL de chaque joueur, tel que Riot le renvoie. Un
      membre qui change de pseudo est donc reconnu immédiatement, sans rien
      reconfigurer — c'est la source prioritaire.
   2. L'historique stocké de chaque membre (blobs) : indispensable pour les
      parties anciennes, dont on ne garde qu'une version compacte à un joueur.
      Lecture de blobs uniquement, donc aucun appel HenrikDev ni rate limit.

   Le puuid, stable à travers un changement de pseudo, sert de pont entre les
   deux : appris en 1 ou 2, il rattache les entrées dont le nom a changé. */
export let PUUID_MEMBER = {};
export let ROSTER = [], GUESTS = [];
export function setSquad(members, guests){ ROSTER = members||[]; GUESTS = guests||[]; }
export const sessionRoster = () => ROSTER.concat(GUESTS);
// N'ajoute jamais deux fois le même membre sur une même partie : une équipe
// compte 5 joueurs, et les deux sources se recoupent volontairement.
export function addSquadEntry(idx, id, e){
  const list = idx[id] || (idx[id] = []);
  const prev = list.find(x => x.key === e.key);
  if(prev){
    if(!prev.team && e.team) prev.team = e.team;   // le format complet fait foi
    if(!prev.M && e.M) prev.M = e.M;               // …mais on garde la ligne de stats du blob
    return prev;
  }
  list.push(e); return e;
}

// Table de correspondance roster : par pseudo#tag ET par puuid déjà connu.
export function rosterLookup(){
  const byName={}, byKey={};
  sessionRoster().forEach(m=>{ const k=memberKey(m); byName[k]=m; byKey[k]=m; });
  return { byName, byKey };
}

// Source 1 : les parties au format complet, qui portent les pseudos actuels.
export function indexSquadFromFullMatches(matches, idx){
  const { byName, byKey } = rosterLookup();
  (matches||[]).forEach(M=>{
    if(!M || !M.id || !Array.isArray(M.players) || M.players.length < 2) return;  // format compact : 1 joueur
    M.players.forEach(p=>{
      if(!p) return;
      const nk = memberKey(p);
      const key = byName[nk] ? nk : (p.puuid && PUUID_MEMBER[p.puuid]) || null;
      const m = key && byKey[key];
      if(!m) return;
      if(p.puuid) PUUID_MEMBER[p.puuid] = key;     // on apprend le puuid au passage
      addSquadEntry(idx, M.id, { key, name:m.name, tag:m.tag, color:m.color||'', team:p.team_id, guest:!!m.guest });
    });
  });
  return idx;
}


/* --- Records de session -----------------------------------------------------
   Le « best of » d'une période, calculé sur les sessions déjà découpées. Une
   session d'une ou deux parties ne peut pas être une meilleure/pire session :
   l'échantillon serait ridicule, on exige RECORD_MIN_GAMES parties. */
export const RECORD_MIN_GAMES = 3;

// Plus longue série de victoires d'affilée. Elle peut traverser des sessions
// (c'est bien le but), donc elle se calcule sur les parties, pas sur les sessions.
export function bestStreak(matches){
  const P=(matches||[]).filter(M=>M && M.me).slice().sort((a,b)=>a.startedMs-b.startedMs);
  let best=0, cur=0, end=-1;
  P.forEach((M,i)=>{
    if(M.result==='w'){ cur++; if(cur>best){ best=cur; end=i; } }
    else cur=0;
  });
  if(best<2) return null;                       // « série » de 1, ça n'existe pas
  return { n:best, from:P[end-best+1], to:P[end] };
}

// ctx : { squadIndex, selfKey, minGames }
export function sessionRecords(sessions, ctx){
  ctx=ctx||{};
  const minG=ctx.minGames!=null?ctx.minGames:RECORD_MIN_GAMES;
  const rows=(sessions||[]).map(s=>({
    s, st:sessionStats(s.matches),
    mates: ctx.squadIndex ? sessionComposition(s.matches, ctx.squadIndex, ctx.selfKey).mates : [],
  })).filter(r=>r.st.n>0);
  if(!rows.length) return [];

  const big=rows.filter(r=>r.st.n>=minG && r.st.index!=null);
  const top=(list,cmp)=>list.length?list.slice().sort(cmp)[0]:null;
  const out=[];
  // value/sub sont évalués ICI, avec la ligne complète {s, st, mates} : le record
  // produit ne porte que des chaînes prêtes à afficher.
  const add=(key,label,icon,r,value,sub)=>{
    if(!r) return;
    out.push({ key, label, icon, session:r.s, st:r.st,
      value: typeof value==='function' ? value(r) : value,
      sub:   typeof sub==='function'   ? sub(r)   : sub });
  };
  const when=r=>fmtDay(r.s.startMs);
  const wl=r=>`${r.st.wins}V-${r.st.losses}D`;
  const games=r=>`${r.st.n} partie${r.st.n>1?'s':''}`;

  add('best','Meilleure session','🔥', top(big,(a,b)=>b.st.index-a.st.index),
      r=>Math.round(r.st.index), r=>`${when(r)} · ${games(r)} · ${wl(r)}`);
  add('worst','Pire session','💀', top(big,(a,b)=>a.st.index-b.st.index),
      r=>Math.round(r.st.index), r=>`${when(r)} · ${games(r)} · ${wl(r)}`);

  const rr=rows.filter(r=>r.st.rrNet!=null);
  const up=top(rr.filter(r=>r.st.rrNet>0),(a,b)=>b.st.rrNet-a.st.rrNet);
  const dn=top(rr.filter(r=>r.st.rrNet<0),(a,b)=>a.st.rrNet-b.st.rrNet);
  add('rrup','Plus grosse remontée','📈', up, r=>'+'+r.st.rrNet+' RR', r=>`${when(r)} · ${games(r)} · ${wl(r)}`);
  add('rrdown','Plus grosse chute','📉', dn, r=>r.st.rrNet+' RR', r=>`${when(r)} · ${games(r)} · ${wl(r)}`);

  add('long','Session la plus longue','⏱', top(rows,(a,b)=>b.st.n-a.st.n || b.s.durationMs-a.s.durationMs),
      r=>r.st.n+' partie'+(r.st.n>1?'s':''), r=>`${when(r)} · ${fmtDur(r.s.durationMs)} · ${wl(r)}`);

  const team=big.filter(r=>r.mates.length>0);
  add('team','Meilleure session commune','🤝', top(team,(a,b)=>b.st.index-a.st.index),
      r=>Math.round(r.st.index), r=>`${when(r)} · avec ${r.mates.map(m=>m.name).join(', ')}`);

  // La série de victoires n'appartient à aucune session en particulier : on la
  // rattache à celle où elle s'est terminée, pour que le clic mène quelque part.
  const streak=bestStreak(rows.reduce((a,r)=>a.concat(r.s.matches),[]));
  if(streak){
    const host=rows.find(r=>r.s.matches.some(M=>M.id===streak.to.id));
    if(host) out.push({ key:'streak', label:'Plus longue série', icon:'⚡',
      value: streak.n+' victoires',
      sub: fmtSpan(streak.from.startedMs, streak.to.startedMs),
      session:host.s, st:host.st });
  }
  return out;
}

/* --- Alertes de session (accueil) -------------------------------------------
   Un bandeau discret quand une session récente mérite qu'on en parle : surtout
   la session trop longue qui part en vrille, mais aussi les gros mouvements de
   RR — pour que le bandeau ne soit pas qu'un rabat-joie.

   Source : les blobs d'historique uniquement (aucun appel HenrikDev sur
   l'accueil). Conséquence assumée : une session jouée ce soir n'apparaît
   qu'une fois le blob rafraîchi (toutes les 5 minutes, ou ouverture du profil). */
export const ALERT_DAYS = 2;          // au-delà de 48 h, on ne montre rien
// Seuils recalibrés sur les sessions réelles de la squad (mesurées : 2 à 7
// parties, RR net entre -46 et +68). À 6 parties et ±40 RR, des soirées à
// +68 RR ne déclenchaient rien du tout.
export const ALERT_MIN_GAMES = 5;     // en dessous, « session trop longue » n'a pas de sens
export const ALERT_TILT = -8;         // baisse d'indice entre les deux moitiés
export const ALERT_RR = 30;           // mouvement de RR jugé notable

export const DAY_PART = h => h<5 ? 'nuit' : (h<12 ? 'matin' : (h<18 ? 'après-midi' : 'soir'));

// Une « journée de jeu » ne coupe pas à minuit mais à 5 h du matin : une partie
// jouée dimanche à 2 h appartient à la soirée du SAMEDI, pas au dimanche. Sans
// ça, une session à cheval sur minuit compte pour deux jours et le bandeau
// annonce « hier soir » une partie finie il y a une heure.
export const DAY_CUTOFF_H = 5;
export function gamingDayStart(ms){
  const d=new Date(ms - DAY_CUTOFF_H*3600000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
// « hier soir », « ce matin », « il y a 3 jours » — jamais une date brute.
export function relDay(ms, nowMs){
  const d=new Date(ms);
  // Écart en JOURNÉES DE JEU : à 2 h du matin, la session de 23 h reste « ce soir ».
  const diff=Math.round((gamingDayStart(nowMs||Date.now())-gamingDayStart(ms))/86400000);
  const p=DAY_PART(d.getHours());
  if(diff<=0) return p==='nuit' ? 'cette nuit' : (p==='après-midi' ? 'cet après-midi' : 'ce '+p);
  if(diff===1) return p==='nuit' ? 'la nuit dernière' : 'hier '+p;
  return `il y a ${diff} jours`;
}

// perMember : [{ member, matches }] (parties normalisées, tous modes).
export function sessionAlerts(perMember, opts){
  opts=opts||{};
  const now=opts.now||Date.now();
  const since=now - (opts.days||ALERT_DAYS)*86400000;
  const out=[];
  (perMember||[]).forEach(entry=>{
    if(!entry || !entry.member) return;
    buildSessions(rankedOnly(entry.matches), opts.gapMs).forEach(s=>{
      if(s.endMs < since || s.startMs > now) return;
      const st=sessionStats(s.matches), tr=sessionTrend(s.matches);
      const base={ member:entry.member, session:s, st, trend:tr, when:relDay(s.startMs, now) };

      // Une session qui rapporte du RR n'est pas « partie en vrille », même si
      // les dernières parties étaient moins bonnes : on ne fait pas la leçon à
      // quelqu'un qui vient de gagner 68 RR. Le tilt n'a de sens que si la
      // soirée s'est mal terminée dans les faits.
      const gagnee = st.rrNet!=null ? st.rrNet>=ALERT_RR : (st.winrate!=null && st.winrate>=60);
      if(st.n>=ALERT_MIN_GAMES && tr && tr.delta<=ALERT_TILT && !gagnee){
        const tail=tr.n-Math.ceil(tr.n/2);
        out.push({ ...base, kind:'tilt', tone:'warn', icon:'📉',
          severity: 100 + Math.abs(tr.delta),
          text:`${st.n} parties d'affilée ${base.when} — les ${tail} dernières bien en dessous (indice ${tr.first} → ${tr.last}).` });
      }
      if(st.rrNet!=null && st.rrNet<=-ALERT_RR){
        out.push({ ...base, kind:'rrdrop', tone:'bad', icon:'🩸',
          severity: 60 + Math.abs(st.rrNet),
          text:`${st.rrNet} RR ${base.when} en ${st.n} partie${st.n>1?'s':''} (${st.wins}V-${st.losses}D).` });
      }
      // Pas de condition sur la tendance : une soirée à +68 RR est une bonne
      // nouvelle, même si la dernière partie était moins bonne.
      if(st.rrNet!=null && st.rrNet>=ALERT_RR){
        out.push({ ...base, kind:'hot', tone:'good', icon:'🚀',
          severity: 50 + st.rrNet,
          text:`+${st.rrNet} RR ${base.when} en ${st.n} partie${st.n>1?'s':''} (${st.wins}V-${st.losses}D).` });
      }

      // Récapitulatif, toujours produit : même sans rien de spectaculaire, on
      // montre ce qui a été joué. Un bandeau vide en permanence donne
      // l'impression que la fonctionnalité est cassée, et « 5 parties hier,
      // 2V-3D, -10 RR » reste une information. Sa gravité est volontairement
      // sous celle de tous les autres cas : il ne prend la place que si rien
      // de plus marquant n'a eu lieu ce jour-là.
      const rrTxt = st.rrNet!=null ? `, ${signed(st.rrNet)} RR` : '';
      out.push({ ...base, kind:'recap', tone:'info', icon:'🎮',
        severity: Math.min(40, st.n),
        text:`${st.n} partie${st.n>1?'s':''} ${base.when} — ${st.wins}V-${st.losses}D${rrTxt}, indice ${Math.round(st.index||0)}.` });
    });
  });
  // UNE SEULE alerte : celle de la session la plus récente, tous membres
  // confondus. Rien d'autre — un bandeau qui empile plusieurs évènements de
  // plusieurs jours devient un mur qu'on ne lit plus.
  if(!out.length) return [];
  let last=null;
  out.forEach(a=>{
    if(!last) { last=a; return; }
    if(a.session.endMs > last.session.endMs) { last=a; return; }
    // Même session : on garde le constat le plus marquant.
    if(a.session.endMs === last.session.endMs && a.severity > last.severity) last=a;
  });
  return [last];
}
export function parseShareTarget(search){
  const p=new URLSearchParams(search||'');
  const s=p.get('s'), t=p.get('t');
  if(!s || !t) return null;
  const i=s.lastIndexOf('#');
  if(i<1 || i===s.length-1) return null;
  const ts=Number(t);
  if(!ts || !isFinite(ts)) return null;
  const g=parseInt(p.get('g'),10);
  return { name:s.slice(0,i), tag:s.slice(i+1), ts,
           gap:(g>=15 && g<=720) ? g : null };
}
export function findSessionAt(sessions, ts){
  if(!ts) return null;
  const list=sessions||[];
  return list.find(x=>x.startMs===ts)
      || list.find(x=>ts>=x.startMs && ts<=x.endMs)
      || list.reduce((best,x)=>{
           const d=Math.abs(x.startMs-ts);
           return (d<=6*3600000 && (!best || d<Math.abs(best.startMs-ts))) ? x : best;
         }, null);
}
