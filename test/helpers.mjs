// Stockage en mémoire et faux HenrikDev, partagés par les tests serveur.
import { readFileSync } from "node:fs";

export const V4 = JSON.parse(readFileSync(new URL("./fixtures-v4-sevendayy.json", import.meta.url), "utf8"));

export function memory(initial = {}) {
  const all = new Map(Object.entries(initial).flatMap(([s, docs]) => Object.entries(docs).map(([k, v]) => [`${s}:${k}`, JSON.stringify(v)])));
  const parse = (v) => (v == null ? null : JSON.parse(v));
  const getStore = (name) => ({
    get: async (k) => parse(all.get(`${name}:${k}`)),
    getMany: async (ks) => ks.map((k) => parse(all.get(`${name}:${k}`))),
    setJSON: async (k, v) => { all.set(`${name}:${k}`, JSON.stringify(v)); },
    delete: async (k) => { all.delete(`${name}:${k}`); },
    keys: async () => [...all.keys()].filter((k) => k.startsWith(name + ":")).map((k) => k.slice(name.length + 1)),
  });
  return { getStore, all, read: (s, k) => parse(all.get(`${s}:${k}`)) };
}

export const silent = { log() {}, error() {} };
const reply = (data, status = 200) => new Response(JSON.stringify({ data }), { status });

/* world : { rr: {pseudo: []}, recent: {pseudo: []}, stored, gone: Set, byId } — tout est modifiable en cours de test. */
export function fakeHenrik(world) {
  const seen = [];
  const f = async (url, opts = {}) => {
    const u = new URL(url), parts = u.pathname.split("/").map(decodeURIComponent), name = parts.at(-2);
    seen.push({ path: u.pathname + u.search, key: opts.headers && opts.headers.Authorization });
    if (world.limited) return reply(null, 429);
    if (u.pathname.includes("/by-puuid/account/")) { const a = (world.byId || {})[parts.at(-1)]; return a ? reply(a) : reply(null, 404); }
    if (u.pathname.includes("/v4/match/")) { const m = (world.recentAll || V4).find((x) => x.metadata.match_id === parts.at(-1)); return m ? reply(m) : reply(null, 404); }
    if ((world.gone || new Set()).has(name)) return reply(null, 404);
    if (u.pathname.includes("/mmr-history/")) return reply({ history: (world.rr || {})[name] || [] });
    if (u.pathname.includes("/v4/matches/")) return reply(((world.recent || {})[name] || []).slice(0, Number(u.searchParams.get("size"))));
    if (u.pathname.includes("/stored-matches/")) return reply((world.stored || {})[name] || []);
    if (u.pathname.includes("/v3/mmr/")) return reply((world.mmr || {})[name] || null);
    if (u.pathname.includes("/v2/account/")) return reply({ puuid: "p", name, tag: parts.at(-1), account_level: 10, card: "c", region: "eu" });
    return reply(null, 404);
  };
  f.seen = seen;
  return f;
}
