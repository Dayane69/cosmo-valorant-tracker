// Petits outils purs, sans état.
export const STATE = { puuid:null, name:'', tag:'' };
export const num = (v,f=0)=>(v===undefined||v===null||isNaN(v))?f:Number(v);
export const clamp = (x, a=0, b=100) => Math.max(a, Math.min(b, x));
export const ESC_MAP = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC_MAP[c]);
export function ordinalFr(n){ return n===1 ? '1er' : n+'e'; }
export const signed=v=>(v>0?'+':'')+v;
export const pad2=n=>String(n).padStart(2,'0');
export const FR_DAYS=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
export const FR_MONTHS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
export function fmtDay(ms){ const d=new Date(ms); return `${FR_DAYS[d.getDay()]} ${d.getDate()} ${FR_MONTHS[d.getMonth()]}`; }
export function fmtSpan(fromMs, toMs){
  const a=new Date(fromMs), b=new Date(toMs);
  const day=x=>`${x.getDate()} ${FR_MONTHS[x.getMonth()]}`;
  if(a.getDate()===b.getDate() && a.getMonth()===b.getMonth()) return `le ${day(b)}`;
  if(a.getMonth()===b.getMonth()) return `du ${a.getDate()} au ${day(b)}`;
  return `du ${day(a)} au ${day(b)}`;
}
export function fmtHM(ms){ const d=new Date(ms); return pad2(d.getHours())+':'+pad2(d.getMinutes()); }
export function fmtDur(ms){
  const m=Math.max(1, Math.round(ms/60000)), h=Math.floor(m/60);
  return h ? `${h} h ${pad2(m%60)}` : `${m} min`;
}
export function relTime(iso){
  if(!iso) return ''; const t=new Date(iso).getTime(); if(isNaN(t)) return '';
  const m=Math.round((Date.now()-t)/60000); if(m<60) return `il y a ${m} min`;
  const h=Math.round(m/60); if(h<24) return `il y a ${h} h`; return `il y a ${Math.round(h/24)} j`;
}
export function seasonLabel(short){
  const m=/e(\d+)a(\d+)/i.exec(String(short||''));
  return m ? `E${m[1]} · A${m[2]}` : String(short||'').toUpperCase();
}
