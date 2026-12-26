// Sauvegarde, restauration et reprise de l'ancien site (Netlify).
//
// Les trois passent par le même document : { stores: { magasin: { clé: valeur } } }.
// Une restauration fusionne : rien de ce qui est déjà là n'est perdu, et on
// peut la relancer autant de fois qu'on veut.

import { identities, keyOf } from "../src/core/pack.js";
import { mergeStored, mergeRR, mergePerf } from "./lib/refresh-core.mjs";
import { mergeComps } from "./lib/comps-core.mjs";
import { squadSessions, dayWindow } from "./lib/recap-core.mjs";
import { weekWindow } from "./lib/weekly-core.mjs";
import { cleanRoster } from "./roster.mjs";
import { buildSquad } from "./squad.mjs";
import { loadRoster } from "./lib/roster-source.mjs";

export const OLD_SITE = "https://cosmo-valo.netlify.app";
const MERGE = {
  "cosmo-history": mergeStored,
  "cosmo-rr": mergeRR,
  "cosmo-perf": (mine, theirs) => mergePerf(theirs, mine),
  "cosmo-profile": (mine, theirs) => ({ ...theirs, ...mine }),
};
const SINGLE = [["cosmo-roster", "roster"], ["cosmo-goals", "goals"], ["cosmo-comps", "comps"], ["cosmo-discord", "posted"]];

export async function exportAll(getStore) {
  const stores = {};
  for (const name of Object.keys(MERGE)) {
    const s = getStore(name), keys = await s.keys(), values = await s.getMany(keys);
    stores[name] = Object.fromEntries(keys.map((k, i) => [k, values[i]]));
  }
  for (const [name, key] of SINGLE) { const v = await getStore(name).get(key); if (v) stores[name] = { [key]: v }; }
  return { format: "cosmo-tracker", at: Date.now(), stores };
}

export async function importAll(getStore, dump) {
  const src = dump && dump.format === "cosmo-tracker" && dump.stores;
  if (!src) throw new Error("ce fichier n'est pas une sauvegarde Cosmo Tracker");
  const out = { joueurs: 0, parties: 0 };
  for (const [name, merge] of Object.entries(MERGE)) {
    const entries = Object.entries(src[name] || {}).filter(([, v]) => v), s = getStore(name);
    const mine = await s.getMany(entries.map(([k]) => k));
    for (let i = 0; i < entries.length; i++) {
      const [k, theirs] = entries[i], next = merge(mine[i] || (Array.isArray(theirs) ? [] : {}), theirs);
      await s.setJSON(k, next);
      if (name === "cosmo-history") { out.joueurs++; out.parties += next.length; }
    }
  }
  const roster = cleanRoster((src["cosmo-roster"] || {}).roster);
  if (roster && !(await getStore("cosmo-roster").get("roster"))) await getStore("cosmo-roster").setJSON("roster", roster);
  const goals = getStore("cosmo-goals"), theirGoals = (src["cosmo-goals"] || {}).goals;
  if (theirGoals) await goals.setJSON("goals", { ...theirGoals, ...((await goals.get("goals")) || {}) });
  const comps = getStore("cosmo-comps"), theirComps = (src["cosmo-comps"] || {}).comps;
  if (theirComps) await comps.setJSON("comps", { v: 1, updated: Date.now(), comps: mergeComps(((await comps.get("comps")) || {}).comps, theirComps.comps) });
  const posted = getStore("cosmo-discord"), theirPosted = (src["cosmo-discord"] || {}).posted;
  if (theirPosted) await posted.setJSON("posted", [...new Set([...theirPosted, ...((await posted.get("posted")) || [])])].slice(-60));
  await buildSquad(getStore);
  return out;
}

/* Tout ce que l'ancien site a accumulé, par ses pages de lecture publiques. */
export async function readOldSite(getStore, { from = OLD_SITE, fetchImpl = fetch, now = Date.now(), tz = "Europe/Paris" } = {}) {
  const read = async (p) => {
    const r = await fetchImpl(`${from}/.netlify/functions/${p}`);
    if (!r.ok) throw new Error(`ancien site : HTTP ${r.status}`);
    const d = await r.json();
    if (d && d.error) throw new Error("ancien site : " + d.error);
    return d;
  };
  const roster = (await read("roster")).roster;
  if (!roster || !roster.members) throw new Error("ancien site : roster vide");
  const mine = await loadRoster(getStore);
  const jobs = [...new Map([...roster.members, ...(roster.guests || []), ...mine.members, ...mine.guests].flatMap(identities).map((p) => [keyOf(p), p])).values()];
  const stores = { "cosmo-history": {}, "cosmo-rr": {}, "cosmo-perf": {}, "cosmo-roster": { roster } };
  const worker = async () => {
    for (let p = jobs.shift(); p; p = jobs.shift()) {
      const q = `historique?name=${encodeURIComponent(p.name)}&tag=${encodeURIComponent(p.tag)}`;
      for (const [kind, name] of [["matches", "cosmo-history"], ["rr", "cosmo-rr"], ["perf", "cosmo-perf"]]) {
        const d = (await read(`${q}&kind=${kind}`)).data || [];
        if (d.length) stores[name][keyOf(p)] = d;
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const [goals, comps] = await Promise.all([read("goals"), read("comps")]);
  stores["cosmo-goals"] = { goals: goals.goals || {} };
  stores["cosmo-comps"] = { comps };
  // L'ancien site a déjà envoyé ces récaps sur Discord : le nouveau ne les renvoie pas.
  const per = roster.members.map((m) => ({ member: m, matches: (stores["cosmo-history"][keyOf(m)] || []).slice(0, 60), rr: [], perf: [] }));
  stores["cosmo-discord"] = { posted: [...squadSessions(per).map((s) => s.key).slice(-30), dayWindow({ now, tz }).key, weekWindow({ now, tz }).key] };
  return { format: "cosmo-tracker", at: now, stores };
}
