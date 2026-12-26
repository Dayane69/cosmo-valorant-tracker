import { test } from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { sync, readPulse } from "../server/sync.mjs";
import { henrik } from "../server/henrik.mjs";
import { memory, fakeHenrik, silent, V4 } from "./helpers.mjs";

const [RANKED, DM] = V4;
const SEV = { name: "SevenDayy", tag: "6340" }, INC = { name: "Inconnu1", tag: "0000" };
const roster = (members, guests) => ({ "cosmo-roster": { roster: { region: "eu", members, ...(guests ? { guests } : {}) } } });
const rr = (id, change = 18) => ({ match_id: id, elo: 1200, rr: 0, last_change: change, tier: { id: 15, name: "Platinum 1" }, date: RANKED.metadata.started_at });
const run = (mem, world, now = Date.now()) => { const f = fakeHenrik(world); return sync({ getStore: mem.getStore, api: henrik({ key: "K", fetchImpl: f, retries: 0 }), now, log: silent }).then((state) => ({ state, seen: f.seen })); };
const squad = (mem) => JSON.parse(gunzipSync(Buffer.from(mem.read("cosmo-squad", "current").gz, "base64")));

test("une partie finie arrive chez tous les joueurs connus présents, invités compris", async () => {
  const mem = memory(roster([SEV], [INC]));
  await run(mem, { rr: { SevenDayy: [rr(RANKED.metadata.match_id)] }, recent: { SevenDayy: [RANKED] } });
  assert.equal(mem.read("cosmo-history", "sevendayy#6340").length, 1);
  assert.equal(mem.read("cosmo-history", "inconnu1#0000").length, 1);
  assert.equal(mem.read("cosmo-rr", "sevendayy#6340")[0].change, 18);
  assert.ok(mem.read("cosmo-match", RANKED.metadata.match_id), "le détail est gardé pour s'ouvrir sans attendre");
  assert.equal(squad(mem).players["sevendayy#6340"].m.length, 1);
});

test("un passage sans nouveauté ne republie rien", async () => {
  const mem = memory(roster([SEV])), world = { rr: { SevenDayy: [rr(RANKED.metadata.match_id)] }, recent: { SevenDayy: [RANKED] } };
  await run(mem, world);
  const { v } = await readPulse(mem.getStore);
  await new Promise((r) => setTimeout(r, 5));
  const { seen } = await run(mem, world);
  assert.equal((await readPulse(mem.getStore)).v, v);
  assert.equal(seen.length, 2, "un appel RR et un appel « dernière partie »");
});

test("une partie annoncée par le RR mais pas encore disponible est reprise plus tard", async () => {
  const mem = memory(roster([SEV])), world = { rr: { SevenDayy: [rr(RANKED.metadata.match_id)] }, recent: { SevenDayy: [] } };
  let { state } = await run(mem, world);
  assert.deepEqual(Object.keys(state.late), [RANKED.metadata.match_id]);
  world.recent.SevenDayy = [RANKED];
  ({ state } = await run(mem, world));
  assert.deepEqual(state.late, {});
  assert.equal(mem.read("cosmo-history", "sevendayy#6340").length, 1);
});

test("une partie non classée est trouvée sans passer par le RR", async () => {
  const mem = memory(roster([SEV]));
  await run(mem, { recent: { SevenDayy: [DM] } });
  assert.equal(mem.read("cosmo-history", "sevendayy#6340")[0].meta.mode, "Deathmatch");
});

test("la limite HenrikDev arrête le passage sans rien casser", async () => {
  const mem = memory(roster([SEV, INC]));
  const { state, seen } = await run(mem, { limited: true });
  assert.equal(state.last.limited, true);
  assert.ok(seen.length <= 2);
});

test("un membre qui change de pseudo est suivi, avec son historique et son objectif", async () => {
  const mem = memory({ ...roster([SEV]), "cosmo-history": { "sevendayy#6340": [{ meta: { id: "x", started_at: "2026-01-01" }, stats: { puuid: "PU" } }] }, "cosmo-goals": { goals: { "sevendayy#6340": { act: "e11a6", tier: "Diamond 1" } } } });
  const { state } = await run(mem, { gone: new Set(["SevenDayy"]), byId: { PU: { name: "Nouveau", tag: "EUW" } } });
  const m = mem.read("cosmo-roster", "roster").members[0];
  assert.deepEqual([m.name, m.tag, m.alias], ["Nouveau", "EUW", ["SevenDayy#6340"]]);
  assert.equal(mem.read("cosmo-goals", "goals")["nouveau#euw"].tier, "Diamond 1");
  assert.equal(state.last.renamed.length, 1);
  assert.equal(squad(mem).players["nouveau#euw"].m.length, 1, "l'historique suit");
});

test("les notes déjà connues d'une partie rangée par le tour lent sont complétées", async () => {
  const mem = memory({ ...roster([SEV]), "cosmo-history": { "sevendayy#6340": [{ meta: { id: RANKED.metadata.match_id, started_at: RANKED.metadata.started_at }, stats: {} }] } });
  await run(mem, { rr: { SevenDayy: [rr(RANKED.metadata.match_id)] }, recent: { SevenDayy: [RANKED] } });
  assert.equal(mem.read("cosmo-perf", "sevendayy#6340").length, 1);
  assert.equal(mem.read("cosmo-history", "sevendayy#6340").length, 1);
});
