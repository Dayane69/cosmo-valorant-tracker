// La règle « façon TradingView » des courbes RR : les bilans (purs) et le geste
// (dans un vrai DOM, avec des évènements pointeur).
import assert from "node:assert/strict";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { core } from "./core.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DOMS = [];
after(async () => {
  await new Promise((r) => setTimeout(r, 120));
  DOMS.forEach((d) => { try { d.window.close(); } catch (e) {} });
});

// Calculs purs : un simple contexte vm suffit.
const R = core;

const MIN = 60000, H = 3600000, DAY = 86400000;

test("durées lisibles", () => {
  assert.equal(R.rulerDur(45 * MIN), "45 min");
  assert.equal(R.rulerDur(3 * H + 5 * MIN), "3 h 05");
  assert.equal(R.rulerDur(8 * DAY + 2 * H), "8 j 2 h");
  assert.equal(R.rulerDur(2 * DAY), "2 j");
  assert.equal(R.rulerDur(-90 * MIN), "1 h 30", "le sens du geste ne change pas la durée");
});

test("profil : bilan entre deux parties, dans l'ordre chronologique quel que soit le geste", () => {
  const T0 = Date.parse("2026-09-12T21:00:00Z");
  const changes = [null, 20, -15, 18, 0, -10];
  const series = changes.map((c, i) => ({ change: c, ts: T0 + i * DAY }));
  const pts = [1200, 1220, 1205, 1223, 1223, 1213];
  const s = R.rulerProfileStats(series, pts, 5, 1);        // glissé de droite à gauche
  assert.equal(s.from, 1); assert.equal(s.to, 5);
  assert.equal(s.games, 4, "les parties APRÈS le point de départ, jusqu'à l'arrivée incluse");
  assert.equal(s.up, 1); assert.equal(s.down, 2, "−15 et −10 ; le 0 ne compte ni en haut ni en bas");
  assert.equal(s.dv, -7, "de 1220 à 1213");
  assert.equal(s.tB - s.tA, 4 * DAY);
});

test("dashboard : l'écart de chaque membre entre deux instants", () => {
  const t = (d) => d * DAY;
  const curves = {
    a: [{ t: t(1), elo: 1000, change: 10 }, { t: t(5), elo: 1040, change: 40 }, { t: t(8), elo: 1030, change: -10 }],
    // b n'a pas de point avant la fenêtre : on part du niveau d'AVANT sa 1re partie dedans.
    b: [{ t: t(4), elo: 1500, change: 20 }, { t: t(6), elo: 1530, change: 30 }],
    c: [{ t: t(1), elo: 900, change: 5 }],                           // n'a pas joué dans la fenêtre
    d: [{ t: t(5), elo: 700, change: null }, { t: t(6), elo: 690, change: -10 }],   // ±RR inconnu au départ
  };
  const rows = R.rulerDashRows(curves, ["a", "b", "c", "d"], t(7), t(3));   // fenêtre donnée à l'envers
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.a.d, 40, "1000 au début de la fenêtre, 1040 à la fin");
  assert.equal(by.a.games, 1);
  assert.equal(by.b.d, 50, "de 1480 (avant sa partie à +20) à 1530");
  assert.equal(by.b.approx, false);
  assert.equal(by.c, undefined, "pas joué entre les deux instants : pas de ligne");
  assert.equal(by.d.d, -10);
  assert.equal(by.d.approx, true, "on le dit quand le point de départ est approximatif");
  assert.deepEqual(rows.map((r) => r.key), ["b", "a", "d"], "du plus gros gain à la plus grosse perte");
});
