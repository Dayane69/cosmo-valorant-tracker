// Les données côté navigateur : chargées une fois, gardées sur l'appareil,
// remplacées dès que le serveur publie une nouvelle version.

import { useSyncExternalStore } from 'react';
import { unpackPlayer, keyOf, identities } from './core/pack.js';
import { setMeta, computeEloTierOffset } from './core/assets.js';
import { normStored, normMatch, rrIndexFromSeries } from './core/match.js';
import { setSquad, rankedOnly, isActId } from './core/sessions.js';

let state = { squad: null, meta: false, at: 0, error: null, played: {} };
const subs = new Set();
const set = (patch) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };
export const useStore = (pick) => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => pick(state));
export const getState = () => state;

/* ---- Réglages gardés sur cet appareil ---- */
const LS = { key: 'cosmo-henrik-key', code: 'cosmo-code', role: 'cosmo-role' };
const ls = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* navigation privée */ } } };
export const local = { ls, ownKey: () => ls.get(LS.key), code: () => ls.get(LS.code), role: () => ls.get(LS.role),
  setOwnKey: (v) => ls.set(LS.key, v), setCode: (v, role) => { ls.set(LS.code, v); ls.set(LS.role, v ? role : ''); } };

/* ---- Appels ---- */
export async function api(path, { method = 'GET', body, own = false, raw = false } = {}) {
  const headers = {};
  if (own && local.ownKey()) headers['x-henrik-key'] = local.ownKey();
  if (local.code() && (method !== 'GET' || /^(auth|lookup|export|recap)/.test(path))) headers['x-cosmo-code'] = local.code();
  if (body && !(body instanceof Blob)) { headers['content-type'] = 'application/json'; body = JSON.stringify(body); }
  const r = await fetch('/api/' + path, { method, headers, body });
  if (raw && r.ok) return r;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'Serveur injoignable'); e.status = r.status; throw e; }
  return d;
}

/* ---- Copie locale : la page s'affiche avant même la première réponse ---- */
const DB = 'cosmo';
const idb = (mode, fn) => new Promise((res) => {
  try {
    const o = indexedDB.open(DB, 1);
    o.onupgradeneeded = () => o.result.createObjectStore('kv');
    o.onerror = () => res(null);
    o.onsuccess = () => { const q = fn(o.result.transaction('kv', mode).objectStore('kv')); q.onsuccess = () => res(q.result); q.onerror = () => res(null); };
  } catch { res(null); }
});
const keep = (k, v) => idb('readwrite', (s) => s.put(v, k));
const kept = (k) => idb('readonly', (s) => s.get(k));

/* ---- Joueurs : le calcul complet n'est fait qu'à l'ouverture ---- */
let cache = new Map(), index = null;
function build(member, dicts, packed) {
  const { matches, rr, ext } = unpackPlayer(dicts, packed), rrBy = rrIndexFromSeries(rr), who = { name: member.name, tag: member.tag };
  let list = null, byId = null;
  return {
    key: keyOf(member), member, info: packed.i || {}, series: rr, offset: computeEloTierOffset(rr), raw: matches,
    get matches() {
      return list ||= matches.map((e) => {
        const M = normStored(e, who, ext[e.meta.id]), r = rrBy[M.id];
        if (r) M.rr = r;
        const s = e.meta.season.short || (r && r.season);
        M.season = isActId(s) ? s : null;
        return M;
      });
    },
    get ranked() { return rankedOnly(this.matches); },
    byId(id) { byId ||= new Map(this.matches.map((M) => [M.id, M])); return byId.get(id) || null; },
  };
}
export function player(key) {
  const { squad } = state, k = String(key).toLowerCase();
  if (cache.has(k)) return cache.get(k);
  if (outside.has(k)) return outside.get(k);
  if (!squad || !squad.players[k]) return null;
  const m = squad.members.find((x) => keyOf(x) === k) || { ...squad.guests.find((x) => keyOf(x) === k), guest: true };
  const p = build(m, squad.d, squad.players[k]);
  cache.set(k, p);
  return p;
}
export const members = () => (state.squad ? state.squad.members.map((m) => player(keyOf(m))) : []);
/* Retrouve un membre ou un invité, ancien pseudo compris. */
export function findPerson(name, tag) {
  const k = keyOf({ name, tag }), { squad } = state;
  if (!squad) return null;
  const at = (list) => list.find((m) => identities(m).some((x) => keyOf(x) === k));
  const m = at(squad.members), g = !m && at(squad.guests);
  return m || (g ? { ...g, guest: true } : null);
}
/* Qui, de la squad, était dans quelle partie : { id: [{ key, team, … }] }. */
export function squadIndex() {
  if (index) return index;
  index = {};
  const { squad } = state;
  for (const m of [...squad.members, ...squad.guests.map((g) => ({ ...g, guest: true }))]) {
    const p = player(keyOf(m));
    p.raw.forEach((e) => (index[e.meta.id] ||= []).push({ key: p.key, name: m.name, tag: m.tag, color: m.color, guest: !!m.guest, team: e.stats.team, get M() { return p.byId(e.meta.id); } }));
  }
  return index;
}

/* ---- Hors squad : avec la clé personnelle ---- */
const outside = new Map();
export async function loadOutside(id) {
  const d = await api('player?id=' + encodeURIComponent(id), { own: true });
  const p = build({ name: d.name, tag: d.tag, color: '#8fa3b8', outside: true }, d.d, d.player);
  p.region = d.region;
  outside.set(p.key, p);
  return p;
}

/* ---- Détail d'une partie ---- */
const details = new Map();
export async function loadMatch(id, region, who) {
  let raw = details.get(id);
  if (!raw) { raw = await api(`match?id=${id}&region=${region || ''}`, { own: true }); details.set(id, raw); }
  return normMatch(raw, { puuid: null, name: who.name, tag: who.tag });
}
export const matchLoaded = (id) => details.has(id);

/* ---- Compositions ---- */
let comps = null;
export const loadComps = () => (comps ||= api('comps').then((d) => d.comps || []).catch((e) => { comps = null; throw e; }));

/* ---- Synchronisation ---- */
export function applySquad(squad) {
  const prev = state.squad, played = {};
  if (prev) for (const m of squad.members) {
    const k = keyOf(m), a = prev.players[k], b = squad.players[k];
    if (a && b && b.r.length > a.r.length && a.r.length) played[k] = b.r[b.r.length - 1][4];
  }
  cache = new Map(); index = null; comps = null;
  setSquad(squad.members, squad.guests.map((g) => ({ ...g, guest: true })));
  set({ squad, played, error: null });
}
let busy = null;
export function pull(v) {
  return busy ||= (async () => {
    const r = await fetch('/api/squad?v=' + (v || 0));
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Serveur injoignable'); }
    const squad = await r.json();
    if (!state.squad || squad.v !== state.squad.v) { applySquad(squad); keep('squad', squad); }
  })().finally(() => { busy = null; });
}
async function pulse() {
  if (document.hidden) return;
  try {
    const d = await api('pulse');
    set({ at: d.at, error: null });
    if (!state.squad || d.v !== state.squad.v) await pull(d.v);
  } catch (e) { set({ error: e.message }); }
}
async function loadMeta() {
  const old = await kept('meta');
  if (old) { setMeta(old); set({ meta: true }); }
  const d = await api('meta').catch(() => null);
  if (d) { setMeta(d); keep('meta', d); }
  set({ meta: true });
}
export async function start() {
  loadMeta();
  const old = await kept('squad');
  if (old && !state.squad) { try { applySquad(old); } catch { /* copie d'une ancienne version */ } }
  pulse();
  setInterval(pulse, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pulse(); });
}
