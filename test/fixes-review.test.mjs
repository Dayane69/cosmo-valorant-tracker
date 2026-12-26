// Corrections de la revue du 18 octobre (points 1 à 5), vérifiées sur les cas
// réels observés sur le site en ligne.
import assert from "node:assert/strict";
import test from "node:test";
import { core } from "./core.mjs";


const F = core;
const DAY = 86400000, NOW = Date.parse("2026-10-18T20:00:00Z");

/* ---------- 1. « Unknown » n'est pas un acte */

test("acte : une saison « Unknown » ne devient pas l'acte en cours (cas réel du 15 octobre)", () => {
  assert.equal(F.isActId("e11a6"), true);
  assert.equal(F.isActId("Unknown"), false);
  assert.equal(F.isActId(null), false);
  // Ce que contenaient les blobs : e11a6 depuis le 14, une seule entrée « Unknown » le 15.
  const rr = {
    a: [{ ts: Date.parse("2026-10-01"), season: "e11a5" }, { ts: Date.parse("2026-10-14"), season: "e11a6" }],
    b: [{ ts: Date.parse("2026-10-14T12:00:00Z"), season: "e11a6" }, { ts: Date.parse("2026-10-15T12:00:00Z"), season: "Unknown" }],
  };
  const acts = F.dashActs(rr);
  assert.equal(acts.act, "e11a6", "avant : « Unknown », apparu le plus tard, était pris pour l'acte en cours");
  assert.equal(acts.prev, "e11a5");
});

test("acte : la forme du moment retrouve ses parties", () => {
  const ms = Array.from({ length: 12 }, (_, i) => ({ id: "g" + i, mode: "Competitive", startedMs: NOW - i * DAY, season: "e11a6",
    result: "w", me: { k: 15, d: 12, a: 4, acs: 220, adr: 140, hs: 22, rounds: 24, shots: 100, score100: 60 } }));
  const F2 = F.dashForm([{ key: "a", name: "a", matches: ms }], F.dashActs({ a: [{ ts: 1, season: "e11a6" }], b: [{ ts: 2, season: "Unknown" }] }).act);
  assert.notEqual(F2[0].state, "na", "avant : « pas assez de parties » pour tout le monde");
});

/* ---------- 3. Rang lu dans l'historique stocké */

/* ---------- 4. Deathmatch : une place, pas une défaite */

test("deathmatch compact : ni victoire ni défaite (cas réel : équipe = puuid, 13-13)", () => {
  const dm = { meta: { id: "dm1", mode: "Deathmatch", map: { name: "Summit" }, started_at: "2026-10-18T18:18:03Z" },
    stats: { puuid: "pp", team: "8f4773be-ff3b", character: { id: "x", name: "Brimstone" }, score: 3981, kills: 13, deaths: 22, assists: 2,
      shots: { head: 0, body: 0, leg: 0 }, damage: { made: 0, received: 0 } }, teams: { red: 13, blue: 13 } };
  const M = F.normalizeAny(dm, { name: "Yakuza", tag: "2826" });
  assert.equal(M.ffa, true);
  assert.equal(M.result, "?");
  assert.equal(F.resultWord(M), "Combat à mort", "avant : « DÉFAITE »");
  assert.equal(F.scoreText(M), "");
});

test("deathmatch complet : la place au nombre de kills", () => {
  const pl = (n, k) => ({ puuid: n, name: n, tag: "0", team_id: n, agent: { name: "Jett" },
    stats: { kills: k, deaths: 10, assists: 1, score: k * 100, headshots: 1, bodyshots: 1, legshots: 0, damage: { dealt: 0, received: 0 } } });
  const raw = { metadata: { match_id: "dm2", queue: { name: "Deathmatch" }, map: { name: "Bind" }, started_at: "2026-10-18T18:00:00Z" },
    players: [pl("a", 40), pl("me", 30), pl("c", 35), pl("d", 10)], teams: [] };
  const M = F.normalizeAny(raw, { puuid: "me", name: "me", tag: "0" });
  assert.equal(M.ffaPlace, 3, "40 et 35 kills devant ses 30");
  assert.equal(M.ffaN, 4);
  assert.equal(F.resultWord(M), "3e / 4");
});

test("team deathmatch : deux équipes, ce n'est PAS du chacun pour soi", () => {
  const pl = (n, t) => ({ puuid: n, name: n, tag: "0", team_id: t, agent: { name: "Jett" },
    stats: { kills: 10, deaths: 10, assists: 1, score: 1000, headshots: 1, bodyshots: 1, legshots: 0, damage: { dealt: 0, received: 0 } } });
  const raw = { metadata: { match_id: "tdm", queue: { name: "Team Deathmatch" }, map: { name: "Drift" }, started_at: "2026-10-18T18:00:00Z" },
    players: [pl("me", "Blue"), pl("b", "Blue"), pl("c", "Red"), pl("d", "Red")],
    teams: [{ team_id: "Blue", won: true, rounds: { won: 100, lost: 80 } }, { team_id: "Red", won: false, rounds: { won: 80, lost: 100 } }] };
  const M = F.normalizeAny(raw, { puuid: "me", name: "me", tag: "0" });
  assert.equal(!!M.ffa, false);
  assert.equal(F.resultWord(M), "VICTOIRE");
});

/* ---------- 5. GIF Giphy allégés */

test("GIF Giphy : MP4 pour les grandes cartes, 200w.webp pour les vignettes (cas réel du roster)", () => {
  const u = "https://media1.giphy.com/media/v1.Y2lkPTc5MGI3NjExMTRlOXZr/fh4QWl6Rb21sxBYKQs/giphy.gif";
  const v = F.giphyVariants(u);
  assert.equal(v.mp4, "https://media1.giphy.com/media/v1.Y2lkPTc5MGI3NjExMTRlOXZr/fh4QWl6Rb21sxBYKQs/giphy.mp4");
  assert.equal(v.small, "https://media1.giphy.com/media/v1.Y2lkPTc5MGI3NjExMTRlOXZr/fh4QWl6Rb21sxBYKQs/200w.webp");
  assert.equal(F.lightImg(u), v.small);
  assert.equal(F.giphyVariants("https://exemple.org/moi.gif"), null, "pas Giphy : on n'invente pas d'adresse");
  assert.equal(F.lightImg("https://exemple.org/moi.gif"), "https://exemple.org/moi.gif");
});
