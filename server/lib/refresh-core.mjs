// Formats de l'historique : lire, convertir, fusionner. Pur, sans réseau.

// Identifiant stable d'un match, quel que soit le format.
// matches v3/v4 -> metadata ; stored-matches v1 -> meta (avec meta.id).
export function matchID(m) {
  const md = (m && (m.metadata || m.meta)) || {};
  return md.match_id || md.matchid || md.matchId || md.id || null;
}

// Horodatage d'un match (ms), pour trier du plus récent au plus ancien.
// Tolérant : ISO (started_at / game_start_iso) ou epoch (game_start, en secondes
// OU millisecondes selon la version de l'API).
export function matchTime(m) {
  const md = (m && (m.metadata || m.meta)) || {};
  const iso = md.started_at || md.game_start_iso;
  if (iso) { const t = new Date(iso).getTime(); if (!Number.isNaN(t)) return t; }
  if (typeof md.game_start === "number") return md.game_start < 1e12 ? md.game_start * 1000 : md.game_start;
  return 0;
}

// Clé de blob normalisée pour un joueur (insensible à la casse).
export function blobKey(name, tag) {
  return `${String(name).toLowerCase()}#${String(tag).toLowerCase()}`;
}

// Fusionne deux listes de matchs en dédoublonnant par matchid.
// `existing` est prioritaire (on garde la version déjà stockée), `fresh` ajoute
// uniquement les nouveaux matchs. Les matchs sans id sont conservés tels quels.
export function mergeStored(existing, fresh) {
  const byId = new Map();
  const extra = [];
  const add = (list) => (list || []).forEach((m) => {
    const id = matchID(m);
    if (id) { if (!byId.has(id)) byId.set(id, m); }
    else extra.push(m);
  });
  add(existing);
  add(fresh);
  const all = [...byId.values(), ...extra];
  all.sort((a, b) => matchTime(b) - matchTime(a));
  return all;
}

/* Partie v4 (complète) -> format compact de stored-matches v1, pour UN joueur.
   Pourquoi : stored-matches n'a une partie qu'une fois qu'HenrikDev l'a rangée,
   avec du retard. matches v4, lui, l'a dès la fin de la partie, et on l'appelle
   de toute façon : autant en garder les parties tout de suite, au même format
   que l'historique (le site et le récap ne voient pas la différence). */
export function v4ToCompact(m, member) {
  const md = (m && m.metadata) || null;
  if (!md || !md.match_id || !member) return null;
  const n = String(member.name || "").toLowerCase(), t = String(member.tag || "").toLowerCase();
  const p = (Array.isArray(m.players) ? m.players : []).find((x) => x
    && String(x.name || "").toLowerCase() === n && String(x.tag || "").toLowerCase() === t);
  if (!p) return null;
  const st = p.stats || {}, dmg = st.damage || {}, q = md.queue || {};
  const won = {};
  (Array.isArray(m.teams) ? m.teams : []).forEach((tm) => {
    const k = String((tm && tm.team_id) || "").toLowerCase();
    if (k === "red" || k === "blue") won[k] = Number((tm.rounds && tm.rounds.won) || 0);
  });
  return {
    meta: {
      id: md.match_id, map: md.map || null, version: md.game_version || null,
      mode: q.name || (q.id === "custom" ? "Custom Game" : q.id) || "",
      started_at: md.started_at || null, season: md.season || null,
      region: md.region || null, cluster: md.cluster || null,
    },
    stats: {
      puuid: p.puuid || null, name: "", tag: "", team: p.team_id || null, level: p.account_level || null,
      character: { id: (p.agent && p.agent.id) || null, name: (p.agent && p.agent.name) || null },
      tier: p.tier && p.tier.id != null ? p.tier.id : null,
      score: Number(st.score || 0), kills: Number(st.kills || 0), deaths: Number(st.deaths || 0), assists: Number(st.assists || 0),
      shots: { head: Number(st.headshots || 0), body: Number(st.bodyshots || 0), leg: Number(st.legshots || 0) },
      damage: { made: Number(dmg.dealt || 0), received: Number(dmg.received || 0) },
    },
    teams: { red: won.red || 0, blue: won.blue || 0 },
  };
}

/* ===================== PERFORMANCE SCORE (patch 13.06) =====================
   Depuis le patch 13.06, Riot note chaque joueur sur 500 (« Performance
   Score ») à la place de l'ACS. HenrikDev le renvoie dans les parties
   complètes (players[].performance), pas dans l'historique compact. On en
   garde l'essentiel, par partie : la note, la mention, l'appréciation par axe
   et le MVP. */
const PERF_KEEP = 4000;

// Fusionne deux listes de notes par id de partie (la plus récente gagne), bornée.
export function mergePerf(existing, fresh) {
  const byId = new Map();
  (existing || []).forEach((e) => { if (e && e.id) byId.set(e.id, e); });
  (fresh || []).forEach((e) => { if (e && e.id) byId.set(e.id, e); });
  return [...byId.values()].sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, PERF_KEEP);
}

/* ===================== HISTORIQUE RR (long terme) ===================== */

// Horodatage (ms) d'une entrée d'historique MMR (date ISO ou epoch).
export function rrTime(e) {
  if (!e) return 0;
  if (e.ts != null && !Number.isNaN(Number(e.ts))) return Number(e.ts);
  const iso = e.date || e.date_raw;
  if (iso) { const t = new Date(iso).getTime(); if (!Number.isNaN(t)) return t; }
  if (typeof e.date_raw === "number") return e.date_raw < 1e12 ? e.date_raw * 1000 : e.date_raw;
  return 0;
}

// Normalise une entrée d'historique MMR (formats v1/v2) en un point RR compact.
export function normRRentry(h) {
  const id = h.match_id || h.matchid || h.matchId || h.id || null;
  const elo = (h.elo != null && !Number.isNaN(Number(h.elo))) ? Number(h.elo) : null;
  const rr = h.ranking_in_tier != null ? Number(h.ranking_in_tier) : (h.rr != null ? Number(h.rr) : null);
  const change = h.last_change != null ? Number(h.last_change)
    : (h.mmr_change_to_last_game != null ? Number(h.mmr_change_to_last_game) : null);
  const tier = h.tier ? { id: (h.tier.id != null ? h.tier.id : null), name: h.tier.name || "" }
    : (h.currenttier != null ? { id: h.currenttier, name: h.currenttierpatched || "" } : null);
  const season = (h.season && (h.season.short || h.season.id)) || h.season_id || null;
  const e = { id, elo, rr, change, tier, season, date: h.date || h.date_raw || null };
  e.ts = rrTime({ ...e, date_raw: h.date_raw });
  return e;
}

// Clé de dédoublonnage d'un point RR : match_id sinon horodatage.
export function rrKey(e) { return e && (e.id || (e.ts ? "t:" + e.ts : null)); }

// Fusionne deux séries RR (dédoublonnage par match_id/date), triées du + ancien au + récent.
export function mergeRR(existing, fresh) {
  const byKey = new Map();
  const add = (list) => (list || []).forEach((e) => { const k = rrKey(e); if (k && !byKey.has(k)) byKey.set(k, e); });
  add(existing); add(fresh);
  return [...byKey.values()].sort((a, b) => rrTime(a) - rrTime(b));
}
