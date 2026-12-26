// Le paquet de la squad : tout ce que le site affiche, prêt à servir.

import { gzipSync } from "node:zlib";
import { loadRoster } from "./lib/roster-source.mjs";
import { mergeStored, mergeRR, mergePerf } from "./lib/refresh-core.mjs";
import { packer, identities, keyOf } from "../src/core/pack.js";

/* Relit les historiques (anciens pseudos compris) et écrit le paquet, compressé
   d'avance : le servir ne coûte ensuite qu'une lecture. */
export async function buildSquad(getStore, { now = Date.now() } = {}) {
  const { members, guests, region } = await loadRoster(getStore);
  const people = [...members, ...guests.map((g) => ({ ...g, guest: true }))];
  const ids = people.map((m) => identities(m).map(keyOf)), flat = [...new Set(ids.flat())];
  const read = async (store) => { const v = await getStore(store).getMany(flat); return Object.fromEntries(flat.map((k, i) => [k, v[i]])); };
  const [hist, rr, perf, prof] = await Promise.all([read("cosmo-history"), read("cosmo-rr"), read("cosmo-perf"), read("cosmo-profile")]);
  const goals = (await getStore("cosmo-goals").get("goals")) || {};
  const pk = packer(), players = {};
  people.forEach((m, i) => {
    const all = (src, merge) => ids[i].reduce((acc, k) => merge(acc, src[k] || []), []);
    const matches = all(hist, mergeStored), last = matches.find((e) => e.stats && e.stats.puuid);
    players[keyOf(m)] = { m: pk.matches(matches), r: pk.rr(all(rr, mergeRR)), p: pk.perf(all(perf, mergePerf)),
      i: { puuid: last ? last.stats.puuid : null, level: last ? last.stats.level : null, ...(prof[keyOf(m)] || {}) } };
  });
  const squad = { v: now, region, members, guests, goals, players, d: pk.dicts() };
  await getStore("cosmo-squad").setJSON("current", { v: now, gz: gzipSync(JSON.stringify(squad), { level: 9 }).toString("base64") });
  await getStore("cosmo-refresh").setJSON("v", now);
  return squad;
}

export async function readSquad(getStore) {
  const cur = await getStore("cosmo-squad").get("current");
  if (cur) return cur;
  await buildSquad(getStore);
  return getStore("cosmo-squad").get("current");
}
