// Stockage clé -> JSON, partagé par toutes les fonctions.
//
// En production : Redis (Upstash, via le Marketplace Vercel), par son API REST.
// En local sans variables : des fichiers dans .data/.
// Les gros documents sont compressés : l'historique d'un joueur passe de
// 700 Ko à une soixantaine, ce qui garde le tout dans l'offre gratuite.

import { gzipSync, gunzipSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

const env = (...names) => names.map((n) => process.env[n]).find(Boolean) || "";
const REST = () => ({
  url: env("KV_REST_API_URL", "UPSTASH_REDIS_REST_URL").replace(/\/$/, ""),
  token: env("KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN"),
});
const DIR = () => process.env.COSMO_DATA_DIR || join(process.cwd(), ".data");

export const storageKind = () => (REST().url ? "redis" : process.env.VERCEL ? "none" : "files");

const GZ_MIN = 2048;
export const encode = (v) => {
  const s = JSON.stringify(v);
  return s.length < GZ_MIN ? s : "gz:" + gzipSync(s).toString("base64");
};
export const decode = (s) => {
  if (s == null) return null;
  return JSON.parse(s.startsWith("gz:") ? gunzipSync(Buffer.from(s.slice(3), "base64")).toString("utf8") : s);
};

async function redis(command) {
  const { url, token } = REST();
  const r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(command) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new Error("stockage : " + (d.error || "HTTP " + r.status));
  return d.result;
}

const file = (k) => join(DIR(), encodeURIComponent(k) + ".json");
const files = {
  get: async (k) => (existsSync(file(k)) ? readFileSync(file(k), "utf8") : null),
  mget: async (ks) => Promise.all(ks.map(files.get)),
  set: async (k, v) => { mkdirSync(DIR(), { recursive: true }); writeFileSync(file(k), v); },
  del: async (k) => rmSync(file(k), { force: true }),
  keys: async (p) => (existsSync(DIR()) ? readdirSync(DIR()).map((f) => decodeURIComponent(f.replace(/\.json$/, ""))).filter((k) => k.startsWith(p)) : []),
};
const remote = {
  get: (k) => redis(["GET", k]),
  mget: (ks) => redis(["MGET", ...ks]),
  set: (k, v) => redis(["SET", k, v]),
  del: (k) => redis(["DEL", k]),
  keys: (p) => redis(["KEYS", p + "*"]),
};
const backend = () => {
  const kind = storageKind();
  if (kind === "none") throw new Error("stockage non configuré : ajoute Upstash Redis au projet Vercel");
  return kind === "redis" ? remote : files;
};

/* Un magasin par sujet : cosmo-history, cosmo-rr, cosmo-roster… */
export function getStore(name) {
  const k = (key) => `${name}:${key}`;
  return {
    async get(key) { return decode(await backend().get(k(key))); },
    async getMany(keys) { return keys.length ? (await backend().mget(keys.map(k))).map(decode) : []; },
    async setJSON(key, value) { await backend().set(k(key), encode(value)); },
    async delete(key) { await backend().del(k(key)); },
    async keys() { return (await backend().keys(k(""))).map((x) => x.slice(k("").length)); },
  };
}

/* Verrou court : deux visiteurs qui arrivent en même temps ne doivent pas
   lancer deux mises à jour. Expire seul si la fonction est coupée. */
const localLocks = new Map();
export async function lock(name, ttlMs) {
  const token = Math.random().toString(36).slice(2), key = "cosmo-lock:" + name;
  if (storageKind() === "redis") {
    if ((await redis(["SET", key, token, "NX", "PX", String(ttlMs)])) !== "OK") return null;
    return async () => {
      await redis(["EVAL", "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end return 0", "1", key, token]).catch(() => {});
    };
  }
  if ((localLocks.get(key) || 0) > Date.now()) return null;
  localLocks.set(key, Date.now() + ttlMs);
  return async () => localLocks.delete(key);
}
