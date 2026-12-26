// Noms, icônes et paliers officiels. Le serveur les prépare (/api/meta), le
// navigateur les garde : rien ici n'appelle le réseau.
export let AGENTS = {}, MAPS = {}, WEAPONS = {}, TIERS = {}, TIER_BY_NUM = {};
export let AGENT_LIST = [], SEASONS = [];
export let ELO_TIER_OFFSET = 3;
export const ROLES = ['Duelliste','Initiateur','Contrôleur','Sentinelle'];
export function setMeta(m){
  if(!m) return;
  AGENT_LIST = m.agents||[]; MAPS = m.maps||{}; WEAPONS = m.weapons||{}; SEASONS = m.seasons||[];
  AGENTS = {}; AGENT_LIST.forEach(a=>{ AGENTS[a.name.toLowerCase()] = a; });
  TIER_BY_NUM = m.tiers||{}; TIERS = {};
  Object.values(TIER_BY_NUM).forEach(t=>{ if(t.name && t.icon) TIERS[t.name.toLowerCase()] = t.icon; });
}
export function tierIconFor(id, name){
  const n=String(name||'').trim();
  if(id===0 || /^(unrated|unranked|non class)/i.test(n)) return '';
  if(!n && id==null) return '';
  return (n && TIERS && TIERS[n.toLowerCase()])
      || (id!=null && TIER_BY_NUM && TIER_BY_NUM[id] && TIER_BY_NUM[id].icon)
      || '';
}
export function computeEloTierOffset(series){
  const tally={};
  (series||[]).forEach(e=>{
    if(!e || e.elo==null || !e.tier || e.tier.id==null) return;
    const off = Number(e.tier.id) - Math.floor(Number(e.elo)/100);
    if(Number.isFinite(off)) tally[off]=(tally[off]||0)+1;
  });
  let best=null, bestN=-1;
  for(const k in tally){ if(tally[k]>bestN){ bestN=tally[k]; best=Number(k); } }
  return best==null ? 3 : best;
}
export function tierFromElo(elo){
  if(!TIER_BY_NUM || elo==null) return null;
  return TIER_BY_NUM[Math.floor(Number(elo)/100) + ELO_TIER_OFFSET] || null;
}
export const TIER_FR = { iron:'Fer', bronze:'Bronze', silver:'Argent', gold:'Or', platinum:'Platine', diamond:'Diamant',
  ascendant:'Ascendant', immortal:'Immortel', radiant:'Radiant', unrated:'Non classé', unranked:'Non classé' };
export function tierFr(name){
  const m=String(name||'').trim().match(/^([a-z]+)\s*(\d)?$/i);
  if(!m) return String(name||'');
  return (TIER_FR[m[1].toLowerCase()]||m[1])+(m[2]?' '+m[2]:'');
}
export function tierNumOf(name, byNum){
  const n=String(name||'').trim().toLowerCase();
  if(!n) return null;
  for(const k in (byNum||{})) if(String((byNum[k]&&byNum[k].name)||'').trim().toLowerCase()===n) return Number(k);
  return null;
}
export function actWindowOf(seasons, now){
  const a=(seasons||[]).find(s=>s && /act/i.test(String(s.type||'')) && s.start<=now && now<=s.end);
  return a ? { start:a.start, end:a.end, name:a.name||'' } : null;
}
export const TIER_SHORT = { iron:'Fer', bronze:'Bronze', silver:'Argent', gold:'Or', platinum:'Plat', diamond:'Diam',
  ascendant:'Asc', immortal:'Imm', radiant:'Radiant' };
export function tierShort(name){
  const m=String(name||'').trim().match(/^([a-z]+)\s*(\d)?$/i);
  if(!m) return String(name||'');
  return (TIER_SHORT[m[1].toLowerCase()]||m[1])+(m[2]?' '+m[2]:'');
}
export function giphyVariants(url){
  const m=String(url||'').match(/^(https:\/\/media\d*\.giphy\.com\/media\/[^?#]+)\/[^/?#]+\.(gif|webp|mp4)(\?[^#]*)?$/i);
  if(!m) return null;
  return { mp4:m[1]+'/giphy.mp4', anim:m[1]+'/giphy.webp', small:m[1]+'/200w.webp', orig:String(url) };
}
export const lightImg = url => { const v=giphyVariants(url); return v ? v.small : url; };
