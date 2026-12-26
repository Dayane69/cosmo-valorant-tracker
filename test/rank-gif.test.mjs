// RANK UP / RANK DOWN : détection du changement de rang, encodeur GIF,
// animation, et envoi (GIF, ou image fixe si l'animation n'aboutit pas).
import assert from "node:assert/strict";
import test from "node:test";
import { GifWriter, scene } from "../server/lib/gif.mjs";
import { rankGIF, HERO, TIERS, tierFor } from "../server/lib/rank-fx.mjs";
import { tierSteps, rankChange, rankEvents, squadSessions, buildRecap } from "../server/lib/recap-core.mjs";
import { recapSVG, makeRaster, HERO_Y } from "../server/lib/recap-card.mjs";
import { runRecap, discordContent } from "../server/lib/recap-run.mjs";
import { readFont, readWasm } from "../server/lib/recap-assets.mjs";

/* ------------------------------------------------- Un petit décodeur GIF */
function decode(b) {
  let p = 6; const u16 = () => { const v = b[p] | b[p + 1] << 8; p += 2; return v; };
  assert.equal(String.fromCharCode(...b.slice(0, 6)), "GIF89a");
  const W = u16(), H = u16(), flags = b[p]; p += 3; assert.equal(flags & 0x80, 0, "pas de palette globale");
  const screen = new Uint8Array(W * H * 3), frames = []; let gce = {}, loops = null;
  const blocks = () => { const out = []; while (b[p]) { out.push(...b.slice(p + 1, p + 1 + b[p])); p += b[p] + 1; } p++; return out; };
  for (;;) {
    const c = b[p++];
    if (c === 0x3b) break;
    if (c === 0x21) {
      const k = b[p++], d = blocks();
      if (k === 0xf9) gce = { cs: d[1] | d[2] << 8, t: d[0] & 1 ? d[3] : -1 };
      if (k === 0xff) loops = d[12] | d[13] << 8;
      continue;
    }
    assert.equal(c, 0x2c);
    const x = u16(), y = u16(), w = u16(), h = u16(), f = b[p++], n = 2 << (f & 7), pal = b.slice(p, p + n * 3); p += n * 3;
    assert.ok(x + w <= W && y + h <= H, "l'image reste dans la toile");
    const min = b[p++], data = blocks(), clear = 1 << min, out = [];
    let size = min + 1, acc = 0, nb = 0, i = 0, dict = [], prev = null;
    const reset = () => { dict = Array.from({ length: clear + 2 }, (_, v) => [v]); size = min + 1; prev = null; };
    reset();
    for (;;) {
      while (nb < size) { acc |= data[i++] << nb; nb += 8; }
      const code = acc & (1 << size) - 1; acc >>>= size; nb -= size;
      if (code === clear) { reset(); continue; }
      if (code === clear + 1) break;
      const e = code < dict.length ? dict[code] : [...prev, prev[0]];
      for (const v of e) out.push(v);
      if (prev && dict.length < 4096) dict.push([...prev, e[0]]);
      if (dict.length === 1 << size && size < 12) size++;
      prev = e;
    }
    assert.equal(out.length, w * h, "autant de pixels que prévu");
    out.forEach((v, q) => { if (v === gce.t) return; const s = ((y + (q / w | 0)) * W + x + q % w) * 3; screen.set(pal.slice(v * 3, v * 3 + 3), s); });
    frames.push({ x, y, w, h, cs: gce.cs, screen: screen.slice() });
  }
  return { W, H, frames, loops };
}
const rgba = (w, h, f) => { const px = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { const c = f(i % w, i / w | 0); px.set([c[0], c[1], c[2], 255], i * 4); } return px; };

test("GIF : pixels exacts, même quand le dictionnaire LZW déborde", () => {
  const cols = Array.from({ length: 200 }, (_, i) => [i, 255 - i, (i * 37) % 256]);
  let s = 1; const rnd = () => (s = s * 48271 % 2147483647) / 2147483647;   // du bruit : le pire cas pour LZW
  const a = rgba(150, 120, () => cols[rnd() * 200 | 0]), g = new GifWriter(150, 120);
  g.add(a, 0, 0, 150, 120, scene([a], 1), 7, { full: true, dither: 0 });
  const d = decode(g.finish());
  assert.equal(d.loops, 0, "boucle sans fin");
  assert.equal(d.frames[0].cs, 7);
  let worst = 0; for (let i = 0; i < 150 * 120; i++) for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a[i * 4 + c] - d.frames[0].screen[i * 3 + c]));
  assert.ok(worst <= 4, "écart maximal : " + worst);
});

test("GIF : seule la zone qui change est réécrite, le reste ne bouge pas", () => {
  const bg = rgba(80, 60, (x) => [20 + x, 30, 40]), sc = scene([bg, rgba(4, 4, () => [255, 0, 0])], 1), g = new GifWriter(80, 60);
  g.add(bg, 0, 0, 80, 60, sc, 5, { full: true, dither: 0 });
  const moved = rgba(80, 60, (x, y) => (x >= 50 && x < 60 && y >= 20 && y < 25 ? [255, 0, 0] : [20 + x, 30, 40]));
  g.add(moved, 0, 0, 80, 60, sc, 5, { dither: 0 });
  g.add(moved, 0, 0, 80, 60, sc, 5, { dither: 0 });
  const [a, b, c] = decode(g.finish()).frames;
  assert.deepEqual([b.x, b.y, b.w, b.h], [50, 20, 10, 5]);
  assert.ok(b.screen[(22 * 80 + 55) * 3] > 240);
  assert.deepEqual([...b.screen.slice(0, 300)], [...a.screen.slice(0, 300)]);
  assert.equal(c.w * c.h, 1, "image identique : un seul pixel, pour la durée");
});

/* ------------------------------------------------------------- Détection */
const Z = (iso) => Date.parse(iso);
const NAMES = { 14: "Gold 3", 15: "Platinum 1", 16: "Platinum 2", 17: "Platinum 3", 18: "Diamond 1" };
const e = (id, iso, elo, change, o = {}) => { const t = Math.floor(elo / 100) + 3; return { id, ts: Z(iso), elo, change, rr: elo % 100, season: "e11a6", tier: { id: t, name: NAMES[t] }, ...o }; };

test("palier avant / après : la partie d'avant fait foi", () => {
  const s = tierSteps([e("a", "2026-11-20T20:00:00Z", 1387, 10), e("b", "2026-11-20T21:00:00Z", 1410, 13)]);
  assert.equal(s.b.before.name, "Platinum 2");
  assert.equal(s.b.after.name, "Platinum 3");
});
test("nouvel acte : la remise à zéro des rangs n'est pas une descente", () => {
  const s = tierSteps([e("a", "2026-11-20T20:00:00Z", 1560, 10), e("b", "2027-01-08T21:00:00Z", 1330, 18, { season: "e12a1" })]);
  assert.equal(s.b.before.id, s.b.after.id, "Diamant l'acte d'avant, Platine 2 après ses placements : rien à annoncer");
  assert.equal(tierSteps([e("u", "2026-11-20T20:00:00Z", 0, 0, { tier: { id: 0, name: "Unrated" } })]).u, undefined, "non classé : ignoré");
});
test("aller-retour dans la session : pas d'annonce", () => {
  const s = tierSteps([e("0", "2026-11-20T19:00:00Z", 1390, 10), e("1", "2026-11-20T20:00:00Z", 1410, 13), e("2", "2026-11-20T21:00:00Z", 1388, -22)]);
  const G = [{ t: 1, step: s["1"], rrNow: 10 }, { t: 2, step: s["2"], rrNow: 88 }];
  assert.equal(rankChange(G), null);
  assert.deepEqual({ ...rankChange(G.slice(0, 1)) }, { up: true, from: { id: 16, name: "Platinum 2" }, to: { id: 17, name: "Platinum 3" }, rr: 10 });
  assert.equal(rankChange([]), null);
});

/* ------------------------------------------------- Une session de test */
const game = (id, iso, { my = 13, opp = 8 } = {}) => ({ meta: { id, started_at: iso, mode: "Competitive", map: { name: "Bind" } },
  stats: { team: "red", kills: 18, deaths: 14, assists: 5, score: 4500, damage: { made: 3000 }, shots: { head: 20, body: 70, leg: 10 }, character: { id: "x", name: "Breach" } }, teams: { red: my, blue: opp } });
const GAMES = [game("g1", "2026-11-20T20:00:00Z"), game("g2", "2026-11-20T20:40:00Z")];
const UP = { member: { name: "Yakuza", tag: "1", color: "#abc" }, matches: GAMES, rr: [e("p", "2026-11-19T20:00:00Z", 1380, 5), e("g1", "2026-11-20T20:00:00Z", 1397, 17), e("g2", "2026-11-20T20:40:00Z", 1412, 15)] };
const DOWN = { member: { name: "Gogemine", tag: "2" }, matches: GAMES, rr: [e("p", "2026-11-19T20:00:00Z", 1505, 5), e("g1", "2026-11-20T20:00:00Z", 1500, -20), e("g2", "2026-11-20T20:40:00Z", 1481, -19)] };
const FLAT = { member: { name: "joker", tag: "3" }, matches: GAMES, rr: [e("p", "2026-11-19T20:00:00Z", 1520, 5), e("g1", "2026-11-20T20:00:00Z", 1535, 15), e("g2", "2026-11-20T20:40:00Z", 1550, 15)] };
const recapOf = (...per) => buildRecap(squadSessions(per)[0]);

test("rankEvents : montées d'abord, seulement ceux qui ont changé", () => {
  const ev = rankEvents(recapOf(DOWN, FLAT, UP));
  assert.deepEqual(ev.map((x) => [x.name, x.up, x.from.name, x.to.name]), [["Yakuza", true, "Platinum 2", "Platinum 3"], ["Gogemine", false, "Diamond 1", "Platinum 3"]]);
  assert.match(discordContent(recapOf(DOWN, UP), ""), /▲ \*\*Yakuza\*\* : Platine 2 → Platine 3\n▼ \*\*Gogemine\*\* : Diamant 1 → Platine 3/);
});

test("carte : la bannière réserve sa place, l'image fixe ne change pas de taille", () => {
  const R = recapOf(UP, FLAT), h = (svg) => +svg.match(/height="(\d+)"/)[1];
  assert.equal(h(recapSVG(R, { hero: HERO.H })) - h(recapSVG(R)), HERO.H + 20);
  assert.match(recapSVG(R), /Platine 3<tspan[^>]*>\u00A0▲/, "flèche à côté du rang, dans l'image fixe aussi");
});

test("animation : vrai rendu, 1re image = état final, poids et durée tenus", async () => {
  const raster = await makeRaster({ wasm: readWasm(), fonts: [400, 600, 800].map((w) => readFont(`Inter-${w}.ttf`)) });
  const R = recapOf(UP, DOWN), events = rankEvents(R), card = raster(recapSVG(R, { hero: HERO.H }));
  const r = rankGIF({ card, heroY: HERO_Y, events: events.slice(1), raster });
  assert.ok(r.gif.length < 9.5e6, "sous la limite de Discord : " + r.gif.length);
  assert.ok(r.ms > 3500 && r.ms < 7000, "durée " + r.ms);
  const d = decode(r.gif), f = d.frames, last = f[f.length - 1].screen, first = f[1].screen;
  assert.deepEqual([d.W, d.H], [card.w, card.h]);
  let diff = 0; for (let i = 0; i < first.length; i++) if (Math.abs(first[i] - last[i]) > 40) diff++;
  assert.ok(diff / first.length < 0.004, "la boucle se referme sans saut : " + diff / first.length);
  // En dehors de la bannière, rien ne bouge : les stats restent lisibles tout du long.
  assert.ok(f.slice(1).every((x) => x.y >= HERO_Y && x.y + x.h <= HERO_Y + HERO.H));
  assert.throws(() => rankGIF({ card, heroY: HERO_Y, events, raster, check: () => { throw new Error("temps écoulé"); } }), /temps écoulé/);
  // Le temps presse : un seul joueur animé, puis la vue d'ensemble (pas d'abandon).
  let clock = 1000; const short = rankGIF({ card, heroY: HERO_Y, events, raster, check: () => { clock -= 8; }, left: () => clock });
  assert.equal(short.acts, 1);
  assert.ok(clock > 0 && decode(short.gif).frames.length > 70);
  assert.deepEqual([1, 2, 3, 7].map((n) => TIERS[tierFor(n)].acts), [1, 2, 4, 4]);
});

/* ------------------------------------------------------------- L'envoi */
function world(per, posted = []) {
  const kk = (m) => `${m.name}#${m.tag}`.toLowerCase(), data = { "cosmo-roster": { roster: { members: per.map((p) => p.member) } }, "cosmo-history": {}, "cosmo-rr": {}, "cosmo-discord": { posted } };
  per.forEach((p) => { data["cosmo-history"][kk(p.member)] = p.matches; data["cosmo-rr"][kk(p.member)] = p.rr; });
  const sent = [];
  // Faux moteur : des pixels unis, de la bonne taille.
  const resvg = { initWasm: async () => {}, Resvg: class { constructor(svg) { this.m = svg.match(/width="(\d+)" height="(\d+)"/); }
    render() { const w = +this.m[1], h = +this.m[2]; return { width: w, height: h, pixels: new Uint8Array(w * h * 4).fill(40), asPng: () => new Uint8Array([137, 80, 78, 71]) }; } } };
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith("https://discord")) { const f = init.body.get("files[0]"); sent.push({ name: f.name, type: f.type, head: Buffer.from(await f.arrayBuffer()).subarray(0, 6).toString("latin1") }); return { ok: true, status: 200 }; }
    return { ok: true, text: async () => "", json: async () => ({ data: [{ uuid: "u" }] }), arrayBuffer: async () => new Uint8Array([1]).buffer };
  };
  const getStore = (n) => ({ get: async (k) => (data[n] && data[n][k]) || null, getMany: async (ks) => ks.map((k) => (data[n] && data[n][k]) || null), setJSON: async (k, v) => { data[n][k] = v; } });
  return { sent, data, go: (o) => runRecap({ getStore, fetchImpl, resvg, post: true, webhook: "https://discord.com/x", readFile: () => new Uint8Array(1), wasmBytes: new Uint8Array(1), now: Z("2026-11-20T23:59:00Z"), ...o }) };
}
test("envoi : un GIF s'il y a un changement de rang, une image sinon", async () => {
  const a = world([UP, FLAT]); assert.equal((await a.go()).status, "posté");
  assert.deepEqual({ ...a.sent[0] }, { name: "recap-cosmo.gif", type: "image/gif", head: "GIF89a" });
  const b = world([FLAT, { ...FLAT, member: { name: "x", tag: "9" } }]); await b.go();
  assert.equal(b.sent[0].type, "image/png");
});
test("envoi : animation trop longue -> l'image fixe part quand même", async () => {
  const a = world([UP, FLAT]); assert.equal((await a.go({ gifMs: -1 })).status, "posté");
  assert.equal(a.sent[0].name, "recap-cosmo.png");
});
test("bilan du jour : un rank up déjà fêté dans un récap de session n'est pas rejoué", async () => {
  const solo = { ...FLAT, matches: [...GAMES, game("s1", "2026-11-20T10:00:00Z")] };   // une partie hors session : le bilan part
  const s = squadSessions([UP, solo])[0], now = Z("2026-11-21T09:00:00Z");
  const seen = world([UP, solo], [s.key]); await seen.go({ now });
  assert.deepEqual([seen.data["cosmo-discord"].posted.at(-1), seen.sent[0].type], ["d2026-11-20", "image/png"]);
  // Un rank up fait en solo, lui, n'est nulle part ailleurs : animé.
  const alone = world([{ ...UP, matches: [game("g2", "2026-11-20T20:40:00Z")] }]); await alone.go({ now });
  assert.equal(alone.sent[0].type, "image/gif");
});
