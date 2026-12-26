// La mise à jour automatique, une fois par minute.
//
// Un passage au calme : un petit appel par membre (son historique RR). Une
// partie inconnue apparaît = il sort de partie, on va chercher la partie
// complète, qui sert à TOUS les joueurs de la squad présents dedans. Le reste
// (parties non classées, historique long, meilleur rang) passe à tour de rôle.
// Limite HenrikDev : 30 appels par minute. Un passage calme en coûte ~11.

import { blobKey, matchID, matchTime, mergeStored, mergeRR, mergePerf, normRRentry, rrKey, v4ToCompact } from "./lib/refresh-core.mjs";
import { loadRoster } from "./lib/roster-source.mjs";
import { projectMatch, mergeComps } from "./lib/comps-core.mjs";
import { slimMatch } from "./henrik.mjs";
import { buildSquad } from "./squad.mjs";
import { normMatch } from "../src/core/match.js";

export const EVERY_MS = 60000;
const MAX_CHECKS = 16;             // membres vérifiés par passage, au-delà ils tournent
const MAX_PULLS = 4;               // historiques complets téléchargés par passage
const DEEP_EVERY_MS = 30 * 60000;  // tour lent : un membre par demi-heure, après un premier tour d'une traite
const HEADS_KEEP = 40;
const LATE_TRIES = 12;             // une partie vue dans le RR peut arriver plus tard dans l'historique

export const emptyState = () => ({ at: 0, heads: {}, tops: {}, late: {}, turn: 0, deepAt: 0, deepTurn: 0, recapAt: 0, last: null });
/* { state, v } : où en est la mise à jour, et la version du paquet publié. */
export async function readPulse(getStore) {
  const [state, v] = await getStore("cosmo-refresh").getMany(["state", "v"]);
  return { state: { ...emptyState(), ...(state || {}) }, v: v || 0 };
}

const isPlayer = (p, m, puuid) => (puuid && p.puuid === puuid)
  || (String(p.name || "").toLowerCase() === m.name.toLowerCase() && String(p.tag || "").toLowerCase() === m.tag.toLowerCase());

/* Ce que le format compact ne dit pas, relevé tant qu'on a la partie complète. */
export function extrasOf(raw, member) {
  const p = (raw.players || []).find((x) => isPlayer(x, member));
  if (!p) return null;
  const pf = p.performance || {}, rt = pf.ratings || {}, mvp = raw.metadata && raw.metadata.mvp;
  let M = null;
  try { M = normMatch(raw, { puuid: p.puuid, name: member.name, tag: member.tag }, { facts: false }); } catch (e) { /* format inattendu : la note Riot suffit */ }
  const c = (M && M.me && M.me.ctx) || {};
  const out = { id: matchID(raw), ts: matchTime(raw), ps: pf.score == null ? null : Math.round(Number(pf.score) * 10) / 10, g: rt.grade || null,
    r: { ...(rt.combat || {}), ...(rt.utility || {}) }, mvp: !!(mvp && mvp.puuid && mvp.puuid === p.puuid), ka: null };
  if (M && M.me) Object.assign(out, { ka: M.me.kast, rk: c.rank, ln: c.lobbyN, pl: M.me.placement, pz: M.party ? M.party.size : null, dur: M.durMs || null, fp: M.ffaPlace || null, fn: M.ffaN || null });
  return out;
}

/* Range des parties complètes : historique et notes de chaque joueur connu
   présent dedans, compositions, et le détail pour l'ouvrir d'un clic. */
export async function ingest(getStore, raws, people) {
  const done = (raws || []).filter((r) => r && r.metadata && matchID(r) && r.metadata.is_completed !== false);
  const per = new Map();
  for (const raw of done) for (const m of people) {
    const c = v4ToCompact(raw, m);
    if (!c) continue;
    const k = blobKey(m.name, m.tag), e = per.get(k) || { matches: [], extras: [], info: null };
    e.matches.push(c);
    const x = extrasOf(raw, m); if (x) e.extras.push(x);
    const p = raw.players.find((q) => isPlayer(q, m)), t = matchTime(raw);
    if (p && (!e.info || t > e.info.seen)) e.info = { seen: t, puuid: p.puuid, level: p.account_level, card: (p.customization && p.customization.card) || null };
    per.set(k, e);
  }
  let added = 0; const touched = [], fresh = new Set();
  for (const [k, e] of per) {
    const hist = getStore("cosmo-history"), before = (await hist.get(k)) || [];
    const notes = (await getStore("cosmo-perf").get(k)) || [];
    const known = new Set(before.map(matchID)), rated = new Set(notes.filter((x) => "ka" in x).map((x) => x.id)); // les notes de l'ancien site n'ont pas le KAST
    const news = e.matches.filter((c) => !known.has(matchID(c)) || !rated.has(matchID(c)));
    if (!news.length) continue;
    news.forEach((c) => fresh.add(matchID(c)));
    await hist.setJSON(k, mergeStored(before, news));
    await getStore("cosmo-perf").setJSON(k, mergePerf(notes, e.extras));
    const prof = (await getStore("cosmo-profile").get(k)) || {};
    if (e.info && e.info.seen >= (prof.seen || 0)) await getStore("cosmo-profile").setJSON(k, { ...prof, ...e.info });
    added += news.length; touched.push(k);
  }
  const newRaws = done.filter((r) => fresh.has(matchID(r)));
  for (const r of newRaws) await getStore("cosmo-match").setJSON(matchID(r), slimMatch(r));
  const comps = newRaws.map(projectMatch).filter(Boolean);
  if (comps.length) {
    const doc = (await getStore("cosmo-comps").get("comps")) || {};
    await getStore("cosmo-comps").setJSON("comps", { v: 1, updated: Date.now(), comps: mergeComps(doc.comps, comps) });
  }
  return { added, touched, ids: new Set(done.map(matchID)) };
}

async function pool(items, size, fn) {
  const queue = items.slice(), run = async () => { while (queue.length) await fn(queue.shift()); };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

/* Un membre introuvable a sans doute changé de pseudo : son identifiant Riot,
   lui, ne change pas. On met le roster à jour et on garde l'ancien nom en alias. */
export async function followRename(getStore, api, member) {
  const k = blobKey(member.name, member.tag), hist = (await getStore("cosmo-history").get(k)) || [];
  const puuid = (hist.find((e) => e.stats && e.stats.puuid) || { stats: {} }).stats.puuid;
  if (!puuid) return null;
  const acc = await api.accountById(puuid).catch(() => null);
  if (!acc || !acc.name || !acc.tag || blobKey(acc.name, acc.tag) === k) return null;
  const { members, guests, region } = await loadRoster(getStore), old = `${member.name}#${member.tag}`;
  const next = members.map((m) => (blobKey(m.name, m.tag) !== k ? m : { ...m, name: acc.name, tag: acc.tag, alias: [old, ...(m.alias || [])].slice(0, 5) }));
  await getStore("cosmo-roster").setJSON("roster", { region, members: next, guests });
  const goals = (await getStore("cosmo-goals").get("goals")) || {}, nk = blobKey(acc.name, acc.tag);
  if (goals[k] && !goals[nk]) { goals[nk] = goals[k]; delete goals[k]; await getStore("cosmo-goals").setJSON("goals", goals); }
  return `${old} → ${acc.name}#${acc.tag}`;
}

export async function deepRefresh(getStore, api, member, region, people = [member]) {
  const k = blobKey(member.name, member.tag), hist = getStore("cosmo-history");
  const [a, b] = await Promise.allSettled([api.stored(member, region), api.mmr(member, region)]);
  if (a.status === "rejected" && b.status === "rejected") throw a.reason;
  const stored = a.value || [], mmr = b.value || null;
  const before = (await hist.get(k)) || [], merged = mergeStored(before, stored);
  if (merged.length !== before.length) await hist.setJSON(k, merged);
  let changed = merged.length !== before.length;
  if (mmr) {
    const prof = (await getStore("cosmo-profile").get(k)) || {}, pk = mmr.peak || {}, cur = mmr.current || {};
    const next = { ...prof, peak: pk.tier ? { id: pk.tier.id, name: pk.tier.name, act: (pk.season && pk.season.short) || null } : prof.peak || null, lb: cur.leaderboard_placement ? cur.leaderboard_placement.rank : null };
    if (JSON.stringify(next) !== JSON.stringify(prof)) { await getStore("cosmo-profile").setJSON(k, next); changed = true; }
  }
  // Des parties qu'on n'avait pas vues passer : on récupère leurs notes, quelques-unes à la fois.
  const known = new Set(before.map(matchID)), missed = before.length ? merged.map(matchID).filter((id) => id && !known.has(id)).slice(0, 3) : [];
  if (missed.length) await ingest(getStore, (await Promise.all(missed.map((id) => api.match(id, region).catch(() => null)))).filter(Boolean), people);
  return { added: merged.length - before.length, changed };
}

/* Un passage. Renvoie l'état enregistré. */
export async function sync({ getStore, api, now = Date.now(), log = console }) {
  const { state, v } = await readPulse(getStore);
  const { members, guests, region } = await loadRoster(getStore);
  const people = [...members, ...guests];
  const last = { checked: 0, played: [], added: 0, errors: [], renamed: [] };
  const oops = (what, m, e) => { last.errors.push(`${what} ${m.name} : ${e.message}`); log.error(`[sync] ${what} ${m.name} : ${e.message}`); };
  let changed = false, limited = false;

  // 1. Qui vient de jouer ?
  const start = members.length > MAX_CHECKS ? state.turn % members.length : 0;
  const turn = members.slice(start).concat(members.slice(0, start)).slice(0, MAX_CHECKS);
  const waiting = [];
  await pool(turn, 4, async (m) => {
    if (limited) return;
    const k = blobKey(m.name, m.tag);
    try {
      const rows = (await api.rrHistory(m, region)).map(normRRentry).filter(rrKey);
      last.checked++;
      const known = new Set(state.heads[k] || []), news = rows.filter((e) => !known.has(rrKey(e)));
      if (!news.length) return;
      const store = getStore("cosmo-rr"), before = (await store.get(k)) || [], have = new Set(before.map(rrKey));
      const really = news.filter((e) => !have.has(rrKey(e)));
      if (really.length) { await store.setJSON(k, mergeRR(before, rows)); changed = true; last.played.push(k); }
      state.heads[k] = rows.map(rrKey).slice(0, HEADS_KEEP);
      really.forEach((e) => { if (e.id) state.late[e.id] = { k, n: 0 }; });
    } catch (e) {
      if (e.status === 429) limited = true;
      if (e.status === 404) { const r = await followRename(getStore, api, m).catch(() => null); if (r) { last.renamed.push(r); changed = true; return; } }
      oops("RR", m, e);
    }
  });

  // 2. Les parties complètes : une seule fois, même à cinq dedans.
  for (const [id, w] of Object.entries(state.late)) if (!waiting.some((x) => x.k === w.k)) waiting.push({ id, k: w.k });
  let pulls = 0;
  for (const w of waiting) {
    if (limited || pulls >= MAX_PULLS) break;
    const m = members.find((x) => blobKey(x.name, x.tag) === w.k);
    const mine = Object.keys(state.late).filter((id) => state.late[id].k === w.k);
    if (!m) { mine.forEach((id) => delete state.late[id]); continue; }
    if (!mine.length) continue;
    try {
      pulls++;
      const r = await ingest(getStore, await api.recent(m, region, 10), people);
      if (r.added) changed = true;
      last.added += r.added;
      r.ids.forEach((id) => delete state.late[id]);
      mine.forEach((id) => { if (state.late[id] && ++state.late[id].n >= LATE_TRIES) delete state.late[id]; });
    } catch (e) { if (e.status === 429) limited = true; oops("parties", m, e); }
  }

  // 3. À tour de rôle : la dernière partie, classée ou non, d'un membre.
  if (!limited && members.length) {
    const m = members[state.turn % members.length], k = blobKey(m.name, m.tag);
    try {
      const top = await api.recent(m, region, 1), id = top[0] && matchID(top[0]);
      if (id && state.tops[k] !== id) {
        const r = await ingest(getStore, await api.recent(m, region, 10), people);
        state.tops[k] = id;
        if (r.added) { changed = true; last.added += r.added; }
      }
    } catch (e) { if (e.status === 429) limited = true; oops("dernière partie", m, e); }
  }
  state.turn++;

  // 4. Le tour lent : l'historique long et le meilleur rang.
  if (!limited && members.length && (state.deepTurn < members.length || now - state.deepAt >= DEEP_EVERY_MS)) {
    const m = members[state.deepTurn % members.length];
    state.deepAt = now; state.deepTurn++;
    try { const r = await deepRefresh(getStore, api, m, region, people); if (r.changed) changed = true; last.added += r.added; }
    catch (e) { oops("historique", m, e); }
  }

  if (changed || !v) await buildSquad(getStore);
  state.at = now; state.last = { ...last, limited, calls: api.calls ? api.calls.n : null };
  await getStore("cosmo-refresh").setJSON("state", state);
  return state;
}
