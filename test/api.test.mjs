import { test } from "node:test";
import assert from "node:assert/strict";
import { createApi, parseId } from "../server/routes.mjs";
import { memory, fakeHenrik, silent, V4 } from "./helpers.mjs";

const ENV = { HENRIK_KEY: "SQUAD", REFRESH_TOKEN: "admin-code", GOALS_TOKEN: "squad-code", CRON_SECRET: "cron-code" };
const ROSTER = { region: "eu", members: [{ name: "SevenDayy", tag: "6340" }] };
function setup(world = {}, env = ENV, docs = { "cosmo-roster": { roster: ROSTER } }) {
  const mem = memory(docs), f = fakeHenrik(world), locks = new Set();
  const handle = createApi({ getStore: mem.getStore, fetchImpl: f, env, log: silent, kind: () => "test",
    lock: async (n) => (locks.has(n) ? null : (locks.add(n), async () => locks.delete(n))) });
  const call = async (path, { method = "GET", headers = {}, body, later } = {}) => {
    const r = await handle(new Request("http://x/api/" + path, { method, headers, body: body && !(body instanceof Uint8Array) ? JSON.stringify(body) : body }), later);
    return { status: r.status, cache: r.headers.get("cache-control"), raw: r, json: async () => r.json() };
  };
  return { mem, f, call, locks };
}
const admin = { "x-cosmo-code": "admin-code" }, squadCode = { "x-cosmo-code": "squad-code" };

test("rien ne s'écrit sans code, et le code de la squad ne touche pas au roster", async () => {
  const { call } = setup();
  assert.equal((await call("roster", { method: "PUT", body: ROSTER })).status, 401);
  assert.equal((await call("roster", { method: "PUT", body: ROSTER, headers: squadCode })).status, 401);
  assert.equal((await call("roster", { method: "DELETE", headers: squadCode })).status, 401);
  assert.equal((await call("goals", { method: "POST", body: {} })).status, 401);
  for (const p of ["export", "import", "recap", "tick"]) assert.equal((await call(p, { method: p === "import" ? "POST" : "GET", headers: squadCode })).status, 401, p);
});

test("le roster enregistré est publié tout de suite", async () => {
  const { call, mem } = setup();
  const r = await call("roster", { method: "PUT", headers: admin, body: { members: [{ name: "A", tag: "1" }, { name: "B", tag: "2" }] } });
  assert.equal(r.status, 200);
  const { v } = await r.json();
  assert.equal(mem.read("cosmo-refresh", "v"), v);
  assert.match((await call("squad?v=" + v)).cache, /immutable/);
  assert.equal((await call("squad?v=1")).cache, "no-store", "une vieille version ne doit pas figer le nouveau contenu");
});

test("un objectif se fixe avec le code de la squad", async () => {
  const { call, mem } = setup();
  assert.equal((await call("goals", { method: "POST", headers: squadCode, body: { name: "SevenDayy", tag: "6340", act: "E11A6", tier: "Diamond 1" } })).status, 200);
  assert.equal(mem.read("cosmo-goals", "goals")["sevendayy#6340"].tier, "Diamond 1");
});

test("un visiteur réveille la mise à jour quand elle date, une seule fois", async () => {
  const { call, mem, f } = setup(); const jobs = [];
  const later = (p) => jobs.push(p);
  await Promise.all([call("pulse", { later }), call("pulse", { later })]);
  await Promise.all(jobs);
  assert.ok(mem.read("cosmo-refresh", "state").at > 0);
  assert.equal(f.seen.filter((c) => c.path.includes("mmr-history")).length, 1);
  jobs.length = 0; await call("pulse", { later });
  assert.equal(jobs.length, 0, "à jour : rien à relancer");
});

test("le minuteur passe avec son secret", async () => {
  const { call } = setup();
  assert.equal((await call("tick", { headers: { authorization: "Bearer cron-code" } })).status, 200);
  assert.equal((await call("tick?key=cron-code")).status, 200);
  assert.equal((await call("tick?key=faux")).status, 401);
});

test("la clé commune ne sert jamais aux joueurs hors squad", async () => {
  const { call, f } = setup();
  assert.equal((await call("player?id=Autre%23EUW")).status, 403);
  assert.equal((await call("match?id=" + V4[0].metadata.match_id)).status, 403);
  assert.equal(f.seen.length, 0);
  assert.equal((await call("player?id=Autre%23EUW", { headers: { "x-henrik-key": "PERSO" } })).status, 200);
  assert.ok(f.seen.every((c) => c.key === "PERSO"));
});

test("aucune réponse ne laisse échapper une clé ou un code", async () => {
  const { call } = setup();
  for (const p of ["pulse", "squad", "roster", "goals", "comps"]) {
    const r = await call(p), text = Buffer.from(await r.raw.arrayBuffer()).toString("latin1");
    for (const secret of Object.values(ENV)) assert.ok(!text.includes(secret), `${p} contient ${secret}`);
  }
  const st = await (await call("auth", { headers: admin })).json();
  assert.equal(st.status.henrik, true);
  assert.ok(!JSON.stringify(st).includes("SQUAD"));
});

test("sauvegarde puis restauration ailleurs : tout revient", async () => {
  const docs = { "cosmo-roster": { roster: ROSTER }, "cosmo-history": { "sevendayy#6340": [{ meta: { id: "m1", started_at: "2026-01-01T00:00:00Z" }, stats: {} }] }, "cosmo-rr": { "sevendayy#6340": [{ id: "m1", ts: 5, change: 12 }] }, "cosmo-goals": { goals: { "sevendayy#6340": { tier: "Gold 1" } } } };
  const a = setup({}, ENV, docs), b = setup({}, ENV, {});
  const gz = new Uint8Array(await (await a.call("export", { headers: admin })).raw.arrayBuffer());
  for (let i = 0; i < 2; i++) assert.equal((await b.call("import", { method: "POST", headers: admin, body: gz })).status, 200);
  assert.deepEqual(b.mem.read("cosmo-history", "sevendayy#6340"), a.mem.read("cosmo-history", "sevendayy#6340"));
  assert.equal(b.mem.read("cosmo-rr", "sevendayy#6340").length, 1);
  assert.equal(b.mem.read("cosmo-goals", "goals")["sevendayy#6340"].tier, "Gold 1");
  assert.equal((await b.call("import", { method: "POST", headers: admin, body: new Uint8Array([1, 2]) })).status, 400);
});

test("route inconnue, pseudo mal écrit", async () => {
  const { call } = setup();
  for (const p of ["nope", "constructor", "__proto__"]) assert.equal((await call(p)).status, 404);
  assert.throws(() => parseId("SansTag"), /Pseudo#TAG/);
  assert.deepEqual(parseId(" Dn4 影#404 "), { name: "Dn4 影", tag: "404" });
});

test("l'import attend la fin d'une mise à jour en cours, puis rend la main", async () => {
  const { call, mem, locks } = setup();
  const g = { meta: { id: "old", started_at: "2026-01-01T00:00:00Z" }, stats: {}, teams: {} };
  const dump = { format: "cosmo-tracker", stores: { "cosmo-history": { "sevendayy#6340": [g] } } };
  locks.add("tick");
  const done = call("import", { method: "POST", headers: admin, body: dump });
  await new Promise((ok) => setTimeout(ok, 200));
  assert.equal(mem.read("cosmo-history", "sevendayy#6340"), null, "rien n'est écrit pendant la mise à jour");
  locks.delete("tick");
  assert.equal((await done).status, 200);
  assert.equal(mem.read("cosmo-history", "sevendayy#6340").length, 1);
  assert.equal(locks.size, 0);
});
