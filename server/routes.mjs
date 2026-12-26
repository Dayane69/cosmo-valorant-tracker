// Toutes les routes /api/*. Un seul point d'entrée : une seule fonction Vercel.

import { timingSafeEqual } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import * as storage from "./store.mjs";
import { henrik, slimMatch, cleanRegion } from "./henrik.mjs";
import { sync, readPulse, extrasOf, ingest, deepRefresh, EVERY_MS } from "./sync.mjs";
import { buildSquad, readSquad } from "./squad.mjs";
import { exportAll, importAll, readOldSite } from "./backup.mjs";
import { loadMeta } from "./meta.mjs";
import { cleanRoster } from "./roster.mjs";
import { cleanGoal } from "./goals.mjs";
import { loadRoster } from "./lib/roster-source.mjs";
import { mergeStored, mergeRR, v4ToCompact, normRRentry } from "./lib/refresh-core.mjs";
import { packer, keyOf, identities } from "../src/core/pack.js";
import { runRecap, readPosted } from "./lib/recap-run.mjs";

const RECAP_EVERY_MS = 15 * 60000;
const NO_STORE = "no-store";
const FOREVER = "public, max-age=31536000, immutable";
const json = (o, status = 200, cache = NO_STORE) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache } });
const fail = (status, error) => { const e = new Error(error); e.status = status; return e; };

/* "Pseudo#TAG", ou une erreur que l'utilisateur peut comprendre. */
export function parseId(raw) {
  const s = String(raw || "").trim(), i = s.lastIndexOf("#");
  const name = s.slice(0, i).trim(), tag = s.slice(i + 1).trim();
  if (i < 1 || !tag || name.length > 32 || tag.length > 16) throw fail(400, "Écris le pseudo complet : Pseudo#TAG");
  return { name, tag };
}

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
export function roleOf(code, env = process.env) {
  if (!code) return null;
  if (env.REFRESH_TOKEN && same(code, env.REFRESH_TOKEN)) return "admin";
  if (env.GOALS_TOKEN && same(code, env.GOALS_TOKEN)) return "squad";
  return null;
}

export function createApi({ getStore = storage.getStore, lock = storage.lock, kind = storage.storageKind, fetchImpl = fetch, env = process.env, now = Date.now, log = console, recap = defaultRecap } = {}) {
  const site = (url) => env.SITE_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}/` : url.origin + "/");
  const codeOf = (req, url) => req.headers.get("x-cosmo-code") || url.searchParams.get("key") || "";
  const need = (req, url, ...roles) => {
    if (!env.REFRESH_TOKEN) throw fail(500, "REFRESH_TOKEN n'est pas défini sur Vercel");
    const role = roleOf(codeOf(req, url), env);
    if (!roles.includes(role)) throw fail(401, "Code refusé");
    return role;
  };
  const own = (req) => (req.headers.get("x-henrik-key") || "").trim();
  const api = (key) => henrik({ key: key || env.HENRIK_KEY, fetchImpl });

  /* Une mise à jour si la dernière date de plus d'une minute. Le verrou évite que
     le minuteur et un visiteur la lancent en même temps. */
  async function tick(url, { force = false } = {}) {
    const { state } = await readPulse(getStore);
    if (!force && now() - state.at < EVERY_MS - 8000) return { skipped: "à jour" };
    if (!env.HENRIK_KEY) return { skipped: "HENRIK_KEY absente" };
    const release = await lock("tick", 110000);
    if (!release) return { skipped: "déjà en cours" };
    try {
      const done = await sync({ getStore, api: api(), now: now(), log });
      if (env.DISCORD_WEBHOOK_URL && now() - done.recapAt >= RECAP_EVERY_MS) {
        done.recapAt = now();
        await getStore("cosmo-refresh").setJSON("state", done);
        const r = await recap({ getStore, env, fetchImpl, site: site(url), post: true }).catch((e) => ({ status: "échec : " + e.message }));
        log.log("[recap]", r.status);
      }
      return { ok: true, ...done.last };
    } finally { await release(); }
  }

  /* Un nouveau venu arrive avec son historique, sans attendre son tour. */
  async function welcome({ members, guests = [], region }) {
    if (!env.HENRIK_KEY) return;
    const hist = await getStore("cosmo-history").getMany(members.map(keyOf)), fresh = members.filter((m, i) => !hist[i] && identities(m).length === 1).slice(0, 5);
    if (!fresh.length) return;
    const h = api(), people = [...members, ...guests];
    for (const m of fresh) {
      await ingest(getStore, await h.recent(m, region, 10).catch(() => []), people);
      await getStore("cosmo-rr").setJSON(keyOf(m), mergeRR(null, (await h.rrHistory(m, region).catch(() => [])).map(normRRentry)));
      await deepRefresh(getStore, h, m, region, people).catch((e) => log.error("[roster]", m.name, e.message));
    }
    await buildSquad(getStore);
  }

  const routes = {
    /* Ce que le navigateur demande toutes les 20 s. Réveille la mise à jour si besoin. */
    async pulse({ url, later }) {
      const { state, v } = await readPulse(getStore);
      if (now() - state.at >= EVERY_MS - 5000) later(tick(url).catch((e) => log.error("[sync]", e.message)));
      return json({ v, at: state.at }, 200, "public, max-age=0, s-maxage=12");
    },
    async tick({ req, url }) {
      const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, ""), code = codeOf(req, url);
      const cron = env.CRON_SECRET && [bearer, code].some((c) => c && same(c, env.CRON_SECRET));
      if (!cron) need(req, url, "admin");
      return json(await tick(url, { force: url.searchParams.get("force") === "1" }));
    },
    async squad({ url }) {
      const cur = await readSquad(getStore);
      return new Response(Buffer.from(cur.gz, "base64"), { headers: { "content-type": "application/json; charset=utf-8", "content-encoding": "gzip",
        "cache-control": url.searchParams.get("v") === String(cur.v) ? FOREVER : NO_STORE } });
    },
    async meta() { return json(await loadMeta(fetchImpl), 200, "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800"); },
    async comps() { return json((await getStore("cosmo-comps").get("comps")) || { comps: [] }, 200, "public, max-age=60, s-maxage=300, stale-while-revalidate=3600"); },

    /* Le détail d'une partie. Terminée, elle ne change plus : gardée pour toujours. */
    async match({ req, url }) {
      const id = url.searchParams.get("id") || "", region = cleanRegion(url.searchParams.get("region"));
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail(400, "Partie inconnue");
      const store = getStore("cosmo-match"), kept = await store.get(id);
      if (kept) return json(kept, 200, FOREVER);
      const cur = await readSquad(getStore), ours = gunzipSync(Buffer.from(cur.gz, "base64")).includes(id);
      // La clé commune ne sert qu'aux parties de la squad.
      if (!ours && !own(req)) throw fail(403, "Ajoute ta clé HenrikDev dans les réglages pour ouvrir cette partie");
      const slim = slimMatch(await api(own(req)).match(id, region));
      if (!slim) throw fail(404, "Partie introuvable");
      if (ours) await store.setJSON(id, slim);
      return json(slim, 200, FOREVER);
    },

    /* N'importe quel joueur, avec la clé personnelle du visiteur. */
    async player({ req, url }) {
      if (!own(req)) throw fail(403, "Ajoute ta clé HenrikDev dans les réglages pour chercher un joueur hors squad");
      const who = parseId(url.searchParams.get("id")), h = api(own(req));
      const acc = await h.account(who), me = { name: acc.name || who.name, tag: acc.tag || who.tag, puuid: acc.puuid }, region = cleanRegion(acc.region);
      const [recent, stored, rr, mmr] = await Promise.all([h.recent(me, region, 10), h.stored(me, region).catch(() => []), h.rrHistory(me, region).catch(() => []), h.mmr(me, region).catch(() => null)]);
      const pk = packer(), pk2 = mmr && mmr.peak && mmr.peak.tier, matches = mergeStored(recent.map((r) => v4ToCompact(r, me)).filter(Boolean), stored);
      return json({ name: me.name, tag: me.tag, region, player: { m: pk.matches(matches), r: pk.rr(rr.map(normRRentry).sort((a, b) => a.ts - b.ts)), p: pk.perf(recent.map((r) => extrasOf(r, me)).filter(Boolean)),
        i: { puuid: me.puuid, level: acc.account_level, card: cardId(acc.card), peak: pk2 ? { id: pk2.id, name: pk2.name, act: (mmr.peak.season || {}).short || null } : null } }, d: pk.dicts() });
    },
    /* Vérifie un pseudo pendant qu'on édite le roster. */
    async lookup({ req, url }) {
      if (!own(req)) need(req, url, "admin");
      const acc = await api(own(req)).account(parseId(url.searchParams.get("id")));
      return json({ name: acc.name, tag: acc.tag, level: acc.account_level, card: cardId(acc.card), region: acc.region });
    },
    async key({ req }) {
      if (!own(req)) throw fail(400, "Clé vide");
      const h = api(own(req));
      try { await h.account({ name: "SEVENDAYY", tag: "6340" }); } catch (e) { if (e.status === 401 || e.status === 403) throw fail(401, "Clé refusée par HenrikDev"); if (e.status !== 404) throw e; }
      return json({ ok: true, remaining: h.calls.remaining });
    },

    async auth({ req, url }) {
      const role = roleOf(codeOf(req, url), env);
      if (!role) throw fail(env.REFRESH_TOKEN ? 401 : 500, env.REFRESH_TOKEN ? "Code refusé" : "REFRESH_TOKEN n'est pas défini sur Vercel");
      if (role !== "admin") return json({ role });
      const { state } = await readPulse(getStore);
      return json({ role, status: { storage: kind(), henrik: !!env.HENRIK_KEY, cron: !!env.CRON_SECRET, discord: !!env.DISCORD_WEBHOOK_URL, at: state.at, last: state.last } });
    },

    async roster({ req, url, later }) {
      const store = getStore("cosmo-roster");
      if (req.method === "GET") return json(await loadRoster(getStore));
      need(req, url, "admin");
      if (req.method === "DELETE") await store.delete("roster");
      else {
        const clean = cleanRoster(await body(req));
        if (!clean) throw fail(400, "Il faut au moins un membre, avec pseudo et tag");
        await store.setJSON("roster", clean);
        await moveGoals(getStore, clean.members);
        later(welcome(clean).catch((e) => log.error("[roster]", e.message)));
      }
      const squad = await buildSquad(getStore);
      return json({ ok: true, v: squad.v, members: squad.members, guests: squad.guests });
    },
    async goals({ req, url }) {
      if (req.method === "GET") return json((await getStore("cosmo-goals").get("goals")) || {});
      need(req, url, "admin", "squad");
      const g = cleanGoal(await body(req));
      if (!g) throw fail(400, "Objectif invalide");
      const all = (await getStore("cosmo-goals").get("goals")) || {};
      if (g.tier) all[g.key] = { act: g.act, tier: g.tier, note: g.note, setAt: now() }; else delete all[g.key];
      await getStore("cosmo-goals").setJSON("goals", all);
      return json({ ok: true, v: (await buildSquad(getStore)).v, goals: all });
    },

    /* POST vide : reprend l'ancien site. POST avec un fichier : restaure une sauvegarde. */
    async import({ req, url }) {
      need(req, url, "admin");
      if (req.method !== "POST") throw fail(405, "Méthode non supportée");
      const raw = Buffer.from(await req.arrayBuffer());
      let dump = null;
      if (raw.length) { try { dump = JSON.parse(raw[0] === 0x1f ? gunzipSync(raw) : raw); } catch (e) { throw fail(400, "Fichier illisible"); } }
      dump = dump || await readOldSite(getStore, { fetchImpl, now: now() });
      // Jamais en même temps qu'une mise à jour : elle réécrirait l'historique qu'elle a lu avant l'import.
      let release = await lock("tick", 110000);
      for (let i = 0; !release && i < 40; i++) { await new Promise((ok) => setTimeout(ok, 1000)); release = await lock("tick", 110000); }
      if (!release) throw fail(409, "Mise à jour en cours, réessaie dans une minute");
      try { return json({ ok: true, ...(await importAll(getStore, dump)) }); } finally { await release(); }
    },
    async export({ req, url }) {
      need(req, url, "admin");
      const day = new Date(now()).toISOString().slice(0, 10);
      return new Response(gzipSync(JSON.stringify(await exportAll(getStore))), { headers: { "content-type": "application/gzip", "content-disposition": `attachment; filename="cosmo-${day}.json.gz"`, "cache-control": NO_STORE } });
    },

    /* Aperçu des récaps Discord : ?day=1, ?week=1, ?session=…, ?gif=0. &post=1 l'envoie. */
    async recap({ req, url }) {
      need(req, url, "admin");
      const q = url.searchParams, when = (v) => (!v ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : true), post = q.get("post") === "1";
      if (q.get("state") === "1") return json({ posted: await readPosted(getStore("cosmo-discord")) });
      const r = await recap({ getStore, env, fetchImpl, site: site(url), post, force: !post, day: post ? null : when(q.get("day")), week: post ? null : when(q.get("week")), session: post ? null : q.get("session"), gif: q.get("gif") !== "0" });
      if (!r.file || post) return json({ ok: !!r.posted || !post, status: r.status });
      // En flux : une réponse d'un bloc est limitée à 4,5 Mo, un GIF peut dépasser.
      let at = 0; const bytes = r.file.bytes;
      return new Response(new ReadableStream({ pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.subarray(at, at + 262144)); at += 262144; } }), { headers: { "content-type": r.file.type, "cache-control": NO_STORE } });
    },
  };

  /* later : prolonge la fonction après la réponse (waitUntil sur Vercel). */
  return async function handle(req, later = (p) => p) {
    const url = new URL(req.url), name = url.pathname.replace(/^\/api\//, "").replace(/\/$/, "");
    if (!Object.hasOwn(routes, name)) return json({ error: "Route inconnue" }, 404);
    try { return await routes[name]({ req, url, later }); }
    catch (e) {
      const status = e.status >= 400 && e.status < 600 ? e.status : 500;
      if (status >= 500) log.error(`[api] ${name} :`, e.message);
      return json({ error: friendly(e, status) }, status);
    }
  };
}

const cardId = (c) => (typeof c === "string" ? c : (c && c.id) || null);
const body = async (req) => { try { return await req.json(); } catch (e) { throw fail(400, "Requête illisible"); } };
const friendly = (e, status) => (!/^HenrikDev/.test(e.message) ? e.message
  : status === 404 ? "Joueur introuvable" : status === 429 ? "Limite HenrikDev atteinte, réessaie dans une minute" : status === 401 || status === 403 ? "Clé HenrikDev refusée" : "HenrikDev ne répond pas");

/* Un membre renommé garde son objectif : il est rangé sous son pseudo. */
async function moveGoals(getStore, members) {
  const store = getStore("cosmo-goals"), all = (await store.get("goals")) || {}; let moved = false;
  for (const m of members) {
    const k = keyOf(m), old = identities(m).slice(1).map(keyOf).find((x) => all[x]);
    if (old && !all[k]) { all[k] = all[old]; delete all[old]; moved = true; }
  }
  if (moved) await store.setJSON("goals", all);
}

async function defaultRecap({ getStore, env, fetchImpl, site, ...opts }) {
  const { readFont, readWasm } = await import("./lib/recap-assets.mjs");
  return runRecap({ getStore, fetchImpl, webhook: env.DISCORD_WEBHOOK_URL, readFile: readFont, wasmBytes: readWasm(), site,
    tz: env.RECAP_TZ || "Europe/Paris", minMembers: Number(env.DISCORD_MIN_PLAYERS) || undefined, gifMs: 45000, ...opts });
}
