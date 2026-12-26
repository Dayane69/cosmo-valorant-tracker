// Fusion des historiques : jamais de doublon, jamais de perte.
import assert from "node:assert/strict";
import test from "node:test";
import { mergeStored, mergeRR, normRRentry, matchID, matchTime } from "../server/lib/refresh-core.mjs";

const mkMatch = (id, iso) => ({ metadata: { match_id: id, started_at: iso } });

test("matchID / matchTime gèrent le format stored-matches v1 (meta + game_start)", () => {
  const v1 = { meta: { id: "abc", game_start: 1718000000 } }; // epoch en secondes
  assert.equal(matchID(v1), "abc");
  assert.equal(matchTime(v1), 1718000000 * 1000);
  // epoch déjà en millisecondes : conservé tel quel
  assert.equal(matchTime({ meta: { game_start: 1718000000000 } }), 1718000000000);
  // ISO classique
  assert.equal(matchTime({ metadata: { started_at: "2026-06-20T10:00:00Z" } }), Date.parse("2026-06-20T10:00:00Z"));
});

test("mergeRR : dédoublonne par match_id et trie chronologiquement", () => {
  const a = normRRentry({ match_id: "a", elo: 100, date: "2026-06-20T10:00:00Z" });
  const a2 = normRRentry({ match_id: "a", elo: 100, date: "2026-06-20T10:00:00Z" });
  const b = normRRentry({ match_id: "b", elo: 120, date: "2026-06-25T10:00:00Z" });
  const merged = mergeRR([a], [b, a2]);
  assert.equal(merged.length, 2, "le doublon 'a' n'apparaît qu'une fois");
  assert.equal(merged[merged.length - 1].id, "b", "le plus récent en dernier (chronologique)");
});

test("mergeStored : dédoublonnage par matchid + tri décroissant", () => {
  const existing = [mkMatch("a", "2026-06-20T10:00:00Z")];
  const fresh = [mkMatch("a", "2026-06-20T10:00:00Z"), mkMatch("b", "2026-06-25T10:00:00Z")];
  const merged = mergeStored(existing, fresh);
  assert.equal(merged.length, 2, "le doublon 'a' n'apparaît qu'une fois");
  assert.equal(merged[0].metadata.match_id, "b", "le plus récent en premier");
});
