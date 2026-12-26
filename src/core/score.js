import { clamp, num, ordinalFr } from './util.js';

/* ===================== INDICE COSMO /100 (v2) =====================
   Principes :
   - Chaque critère est calibré pour qu'une valeur MOYENNE en ranked vaille ~50
     (la v1 mettait la moyenne à ~35 : tout le monde était noté D/C).
   - Les assists comptent (KDA), pas seulement le K/D.
   - Le HS% pèse peu et est atténué quand il y a peu de tirs : les agents
     utilitaires (Breach, Brimstone…) ne sont plus punis.
   - On tient compte du contexte : classement dans le lobby, victoire/défaite,
     et surtout des parties écourtées (forfait) où l'échantillon est trop petit.
*/
// Deux jeux de poids : avec KAST (quand les données de round sont dispo) et
// sans (parties compactes du blob) — le KAST englobe la survie, d'où le
// remplacement du critère "survie" plutôt qu'un cumul des deux.
export const IDX_W_KAST = { acs:0.26, kast:0.20, kda:0.16, dd:0.16, adr:0.14, hs:0.08 };
export const IDX_W     = { acs:0.30, kda:0.20, dd:0.18, adr:0.14, surv:0.10, hs:0.08 };
export const LOBBY_W   = 0.20;  // part du classement dans le lobby dans la note finale
export const WIN_BONUS = 2.5;   // petit bonus/malus victoire-défaite
export const FULL_ROUNDS = 13;  // en dessous : partie écourtée -> on relativise

// Mise à l'échelle finale. En interne 50 = joueur médian (percentile strict), ce
// qui est juste mais sévère : la moitié des parties passeraient sous 50. On
// applique une courbe qui remonte le milieu et le haut SANS jamais changer
// l'ordre des parties (fonction strictement croissante), pour être comparable
// aux autres trackers. Les paliers S/A/B/C/D/F sont décalés d'autant, donc les
// libellés gardent exactement le même sens qu'avant.
export const SCORE_GAMMA = 0.65;
export const curveScore = s => 100 * Math.pow(clamp(s) / 100, SCORE_GAMMA);

// Les 6 critères, chacun ramené sur 0-100 (50 = moyen en ranked).
export function perfParts(o){
  const rounds = num(o.rounds) || 24;
  const kda    = (num(o.k) + 0.5*num(o.a)) / Math.max(num(o.d), 1);
  const dpr    = num(o.d) / Math.max(rounds, 1);          // morts par round
  const shots  = num(o.shots);
  let hsN = clamp(50 + (num(o.hs) - 20) * 2.2);           // 20% HS ≈ moyen
  // Peu de tirs = information peu fiable -> on ramène vers la moyenne.
  if(shots > 0 && shots < 30) hsN = 50 + (hsN - 50) * (shots / 30);

  // Le KAST n'est calculable que si la partie fournit le détail des rounds.
  const hasKast = o.kast != null && !isNaN(o.kast);
  const W = hasKast ? IDX_W_KAST : IDX_W;

  const parts = [
    { key:'acs',  label:'ACS',      raw:num(o.acs), fmt:v=>String(Math.round(v)),
      n:clamp((num(o.acs) - 60) / 2.8),   w:W.acs,
      hint:'impact par round · 200 ≈ moyen' },
  ];
  if(hasKast) parts.push(
    { key:'kast', label:'KAST',     raw:num(o.kast), fmt:v=>Math.round(v)+'%',
      n:clamp(50 + (num(o.kast) - 70) * 2.5), w:W.kast,
      hint:'rounds avec Kill, Assist, Survie ou Trade · 70% ≈ moyen' });
  parts.push(
    { key:'kda',  label:'KDA',      raw:kda,        fmt:v=>v.toFixed(2),
      n:clamp((kda - 0.35) * 77),         w:W.kda,
      hint:'(kills + assists/2) ÷ morts · 1.00 ≈ moyen' },
    { key:'dd',   label:'Δ Dégâts', raw:num(o.dd),  fmt:v=>(v>=0?'+':'')+Math.round(v),
      n:clamp(50 + num(o.dd) * 0.6),      w:W.dd,
      hint:'dégâts infligés − subis, par round · 0 ≈ moyen' },
    { key:'adr',  label:'ADR',      raw:num(o.adr), fmt:v=>String(Math.round(v)),
      n:clamp((num(o.adr) - 40) / 2),     w:W.adr,
      hint:'dégâts par round · 140 ≈ moyen' });
  if(!hasKast) parts.push(
    { key:'surv', label:'Survie',   raw:dpr,        fmt:v=>v.toFixed(2)+' morts/round',
      n:clamp(50 + (0.65 - dpr) * 130),   w:W.surv,
      hint:'0.65 mort par round ≈ moyen · (remplacé par le KAST si dispo)' });
  parts.push(
    { key:'hs',   label:'HS%',      raw:num(o.hs),  fmt:v=>Math.round(v)+'%',
      n:hsN,                               w:W.hs,
      hint:'20% ≈ moyen · atténué si peu de tirs' });
  return parts;
}

/* KAST : % de rounds où le joueur a eu un Kill, un Assist, a Survécu, ou a été
   Tradé (son tueur abattu par un coéquipier dans les 3 s).
   Calculé depuis m.kills[] — déjà présent dans la réponse, donc aucun appel en plus. */
export const TRADE_MS = 3000;
export function kastByPuuid(m, rounds){
  const kills = Array.isArray(m && m.kills) ? m.kills : [];
  const players = Array.isArray(m && m.players) ? m.players : [];
  if(!kills.length || !rounds || !players.length) return null;

  const byRound = new Map();
  kills.forEach(k=>{ const r=num(k.round); if(!byRound.has(r)) byRound.set(r,[]); byRound.get(r).push(k); });

  const puuids = players.map(p=>p.puuid).filter(Boolean);
  if(!puuids.length) return null;
  const hit = {}; puuids.forEach(p=>{ hit[p]=0; });

  byRound.forEach(ks=>{
    const did=new Set(), died=new Map();
    ks.forEach(k=>{
      const kp=k.killer&&k.killer.puuid, v=k.victim||{};
      if(kp) did.add(kp);
      (k.assistants||[]).forEach(a=>{ if(a&&a.puuid) did.add(a.puuid); });
      if(v.puuid) died.set(v.puuid, {t:num(k.time_in_round_in_ms), killer:kp, team:v.team});
    });
    puuids.forEach(pu=>{
      if(did.has(pu)) { hit[pu]++; return; }          // Kill ou Assist
      const dv=died.get(pu);
      if(!dv){ hit[pu]++; return; }                    // a Survécu
      const traded = ks.some(k2=>{                     // a été Tradé
        const t=num(k2.time_in_round_in_ms);
        return k2.victim && k2.victim.puuid===dv.killer && t>dv.t && (t-dv.t)<=TRADE_MS
            && k2.killer && k2.killer.team===dv.team;
      });
      if(traded) hit[pu]++;
    });
  });

  // Les rounds sans aucun kill : tout le monde a survécu.
  const empty = Math.max(0, rounds - byRound.size);
  const out = {};
  puuids.forEach(pu=>{ out[pu]=Math.round((hit[pu]+empty)/rounds*100); });
  return out;
}

// Note finale + tout le détail du calcul (pour la page d'explication).
// ctx : { rounds, forfeit, win, rel, rank, lobbyN }
export function perfDetail(o, ctx){
  ctx = ctx || {};
  const parts = perfParts(o);
  const base  = parts.reduce((s,p) => s + p.n * p.w, 0);
  const adj = [];
  let score = base;

  // 1) Classement dans le lobby : récompense le fait d'avoir porté la partie.
  if(ctx.rel != null){
    const before = score;
    score = base * (1 - LOBBY_W) + ctx.rel * LOBBY_W;
    adj.push({ label:`Classement dans le lobby${ctx.rank?` (${ordinalFr(ctx.rank)}${ctx.lobbyN?'/'+ctx.lobbyN:''})`:''}`,
      delta: score - before, note:`compte pour ${Math.round(LOBBY_W*100)}% de la note` });
  }
  // 2) Victoire / défaite.
  if(ctx.win === true || ctx.win === false){
    const d = ctx.win ? WIN_BONUS : -WIN_BONUS;
    score += d;
    adj.push({ label: ctx.win ? 'Victoire' : 'Défaite', delta:d });
  }
  // 3) Partie écourtée (forfait) : trop peu de rounds pour juger -> on rapproche
  //    la note de la moyenne au lieu de la laisser s'envoler ou s'effondrer.
  const rounds = num(ctx.rounds);
  if(rounds > 0 && rounds < FULL_ROUNDS){
    const before = score;
    score = 50 + (score - 50) * (0.55 + 0.45 * (rounds / FULL_ROUNDS));
    adj.push({ label: ctx.forfeit ? `Forfait adverse (${rounds} rounds)` : `Partie courte (${rounds} rounds)`,
      delta: score - before, note:'échantillon trop petit : la note est rapprochée de la moyenne' });
  }

  // 4) Mise à l'échelle COSMO (dernière étape, purement de présentation).
  const brut = score;
  score = curveScore(score);
  adj.push({ label:'Mise à l\'échelle COSMO', delta: score - brut,
    note:`échelle interne ${Math.round(brut)}/100 (50 = joueur médian) recalée pour être comparable aux autres trackers` });

  return { score: Math.round(clamp(score)), raw: brut, base, parts, adj,
           rounds, forfeit:!!ctx.forfeit, win:ctx.win, rank:ctx.rank, lobbyN:ctx.lobbyN };
}
export function perfScore(o, ctx){ return perfDetail(o, ctx).score; }
// Seuils exprimés en échelle INTERNE (avant courbe) puis convertis, pour que
// "Moyen", "Solide"… gardent exactement la même exigence qu'avant la mise à
// l'échelle. En pratique : S≥92, A≥82, B≥72, C≥60, D≥48.
export const TIERS_DEF = [
  { min:88, t:"S", c:"#56d8c9", label:"Smurf détecté" },
  { min:74, t:"A", c:"#7ee07a", label:"Énorme" },
  { min:60, t:"B", c:"#cfe04f", label:"Solide" },
  { min:46, t:"C", c:"#f2b234", label:"Moyen" },
  { min:32, t:"D", c:"#f2803a", label:"Bof" },
  { min:-1, t:"F", c:"#ff5d5d", label:"Caca qui pue" },
].map(x => Object.assign({}, x, { cut: Math.round(curveScore(x.min)) }));

export function tierOf(s){
  return TIERS_DEF.find(x => s >= x.cut) || TIERS_DEF[TIERS_DEF.length-1];
}
export function sc(n){ n=clamp(n);
  const st=[[255,93,93],[242,128,58],[242,178,52],[126,224,122],[86,216,201]];
  const x=n/100*(st.length-1), i=Math.min(Math.floor(x),st.length-2), f=x-i, a=st[i], b=st[i+1];
  return `rgb(${Math.round(a[0]+(b[0]-a[0])*f)},${Math.round(a[1]+(b[1]-a[1])*f)},${Math.round(a[2]+(b[2]-a[2])*f)})`;
}
