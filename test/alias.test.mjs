import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { cleanAlias } from "../server/roster.mjs";
import { memory } from "./helpers.mjs";
import { buildSquad } from "../server/squad.mjs";
import { core } from "./core.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");



test("un tag peut contenir un # : on découpe sur le DERNIER", () => {
  assert.deepEqual(core.identities({ name: "X", tag: "1", alias: ["Mon#Pseudo#2826"] })[1], { name: "Mon#Pseudo", tag: "2826" });
});

test("l'identité courante passe avant les anciennes, et suffit sans alias", () => {
  const m = { name: "Yakuza", tag: "2826" };
  assert.deepEqual(core.identities(m), [m]);
  assert.deepEqual(core.identities({ ...m, alias: ["Arsh26#2826"] })[0], m);
});

test("les données rangées sous l'ancien pseudo sont recollées, sans doublon", async () => {
  const g = (id, ts) => ({ meta: { id, started_at: new Date(ts).toISOString() }, stats: {}, teams: {} }), rr = (id, ts, elo) => ({ id, elo, rr: 50, change: 20, tier: { id: 12, name: "Gold 1" }, ts });
  const { getStore } = memory({
    "cosmo-roster": { roster: { region: "eu", members: [{ name: "Yakuza", tag: "2826", alias: ["Arsh26#2826"] }] } },
    "cosmo-history": { "yakuza#2826": [g("commun", 5000), g("new", 4000)], "arsh26#2826": [g("commun", 5000), g("old", 1000)] },
    "cosmo-rr": { "yakuza#2826": [rr("b", 4000, 950)], "arsh26#2826": [rr("a", 1000, 930)] },
  });
  const p = (await buildSquad(getStore)).players["yakuza#2826"];
  assert.deepEqual(p.m.map((x) => x[0]), ["commun", "new", "old"]);
  assert.equal(p.r.length, 2);
});

/* ------------------------------------------------------- assainissement serveur */

test("le serveur normalise et plafonne les alias reçus", () => {
  assert.deepEqual(cleanAlias(["Arsh26#2826"], "yakuza#2826"), ["Arsh26#2826"]);
  assert.deepEqual(cleanAlias("Arsh26#2826, Autre#1", "yakuza#2826"), ["Arsh26#2826", "Autre#1"]);
  assert.deepEqual(cleanAlias(["Yakuza#2826"], "yakuza#2826"), [], "le pseudo courant est rejeté");
  assert.deepEqual(cleanAlias(["pasdetag", "#pasdenom", ""], "x#1"), []);
  assert.equal(cleanAlias(["A#1", "B#2", "C#3", "D#4", "E#5", "F#6"], "x#1").length, 5);
  assert.deepEqual(cleanAlias(undefined, "x#1"), []);
  assert.deepEqual(cleanAlias({ bidon: true }, "x#1"), [], "un type inattendu ne casse rien");
});

test("un alias hors des limites Riot est rejeté, pas tronqué", () => {
  // Tronquer produirait une clé de blob qui n'existe pas : on préfère refuser.
  assert.deepEqual(cleanAlias(["A".repeat(200) + "#1"], "x#1"), []);
  assert.deepEqual(cleanAlias(["Nom#" + "t".repeat(40)], "x#1"), []);
  assert.deepEqual(cleanAlias(["Arsh26#2826"], "x#1"), ["Arsh26#2826"], "un alias normal passe");
});

/* ------------------------------------------------------------------ roster seed */

test("roster.json porte l'alias du membre renommé", () => {
  const r = JSON.parse(readFileSync(join(root, "server/seed-roster.json"), "utf8"));
  const yak = r.members.find(x => x.name === "Yakuza");
  assert.ok(yak, "Yakuza est bien dans le roster de départ");
  assert.deepEqual(yak.alias, ["Arsh26#2826"]);
});
