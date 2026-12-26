// Récap Discord — l'orchestration : lire les blobs, choisir la session,
// dessiner la carte, l'envoyer au webhook, se souvenir de ce qui est posté.
// Toutes les dépendances sont injectées (getStore, fetch, lecture de fichiers)
// pour pouvoir tester sans stockage, sans Discord et sans réseau.

import { identities, keyOf } from "../../src/core/pack.js";
import { loadRoster } from "./roster-source.mjs";
import { squadSessions, pickSession, pickDay, buildRecap, rankEvents } from "./recap-core.mjs";
import { recapSVG, renderPNG, makeRaster, missingChars, fallbackFont, tierFr, HERO_Y } from "./recap-card.mjs";
import { rankGIF, HERO, TIERS } from "./rank-fx.mjs";
import { pickWeek, tierIdOfElo } from "./weekly-core.mjs";
import { weeklySVG, memberColors } from "./weekly-card.mjs";

const POSTED_KEEP = 60;

export function shareURL(site, member, startMs, gapMin = 120) {
  const u = new URL(site);
  u.searchParams.set("s", `${member.name}#${member.tag}`);
  u.searchParams.set("t", String(startMs));
  u.searchParams.set("g", String(gapMin));
  return u.toString();
}

export function discordContent(recap, link, tz = "Europe/Paris") {
  const day = new Date(recap.kind === "day" && recap.dayStart ? recap.dayStart : recap.start).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: tz });
  const rr = recap.members.filter((m) => m.rr != null).reduce((a, m) => a + m.rr, 0);
  const tog = !recap.together ? "" : (recap.together < recap.games ? ` (dont ${recap.together} ensemble)` : " ensemble");
  if (recap.kind === "week") {
    const w = recap.window, f = (ms) => new Date(ms).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: tz });
    const tog = recap.together ? ` (dont ${recap.together} ensemble)` : "";
    return `**Récap de la semaine COSMO · du ${f(w.start)} au ${f(w.end - 7 * 3600000)}** — ${recap.games} partie${recap.games > 1 ? "s" : ""} classée${recap.games > 1 ? "s" : ""}${tog}, `
      + `${recap.wins}V-${recap.losses}D · ${recap.rrNet >= 0 ? "+" : ""}${recap.rrNet} RR pour la squad · ▲ ${recap.rankUps} montée${recap.rankUps > 1 ? "s" : ""} ▼ ${recap.rankDowns} descente${recap.rankDowns > 1 ? "s" : ""}\n${link ? `<${link}>` : ""}`;
  }
  const title = recap.kind === "day" ? "Bilan du jour COSMO" : "Récap COSMO";
  return `**${title} · ${day}** — ${recap.games} partie${recap.games > 1 ? "s" : ""} classée${recap.games > 1 ? "s" : ""}${tog}, ${recap.wins}V-${recap.losses}D`
    + ` · ${rr >= 0 ? "+" : ""}${rr} RR pour la squad\n`
    + rankEvents(recap).map((e) => `${e.up ? "▲" : "▼"} **${e.name}** : ${tierFr(e.from.name)} → ${tierFr(e.to.name)}\n`).join("")
    + (link ? `Rapport complet : <${link}>` : "");
}

/* Sessions déjà postées. */
export async function readPosted(mem) {
  const v = await mem.get("posted");
  return Array.isArray(v) ? v : [];
}

/* Icônes de rang (valorant-api) pour les paliers demandés, en data URI. */
const TIERS_FALLBACK_UUID = "03621f52-342b-cf4e-4f86-9350a49c6d04";
async function tierIconsFor(ids, fetchImpl, file = "smallicon") {
  let uuid = TIERS_FALLBACK_UUID;
  try { const d = await (await fetchImpl("https://valorant-api.com/v1/competitivetiers")).json(); uuid = (d.data[d.data.length - 1] || {}).uuid || uuid; } catch (e) { /* l'épisode connu */ }
  const out = {};
  await Promise.all([...ids].map(async (id) => {
    try {
      const r = await fetchImpl(`https://media.valorant-api.com/competitivetiers/${uuid}/${id}/${file}.png`);
      if (r.ok) out[id] = "data:image/png;base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
    } catch (e) { /* pas d'icône : le nom suffit */ }
  }));
  return out;
}

/* Un ou plusieurs changements de rang : la carte devient un GIF (rank-fx.mjs).
   Deux limites : Discord refuse un fichier de plus de 10 Mo, et une fonction ne
   peut pas tourner sans fin. Trop lourd : un deuxième essai plus léger. Trop
   long, ou la moindre erreur : null, et l'image fixe habituelle part à sa place. */
const GIF_MAX_BYTES = 9.5e6;
async function animate(recap, events, { icons, tz, site, fonts, wasm, resvg, fetchImpl, deadline }) {
  try {
    const check = () => { if (Date.now() > deadline) throw new Error("temps écoulé"); };
    const ids = new Set(events.flatMap((e) => [e.from.id, e.to.id]));
    const [emblems, raster] = await Promise.all([tierIconsFor(ids, fetchImpl, "largeicon"), makeRaster({ wasm, fonts, resvg })]);
    const card = raster(recapSVG(recap, { icons, tz, site, hero: HERO.H })), o = { card, heroY: HERO_Y, events, emblems, raster, check, left: () => deadline - Date.now() };
    let r = rankGIF(o);
    if (r.gif.length > GIF_MAX_BYTES) r = rankGIF({ ...o, tier: TIERS.length - 1 });
    if (r.gif.length > GIF_MAX_BYTES) throw new Error(`trop lourd (${(r.gif.length / 1e6).toFixed(1)} Mo)`);
    return r;
  } catch (e) {
    console.log("[recap] animation abandonnée, image fixe à la place :", (e && e.message) || e);
    return null;
  }
}

/* opts : { getStore, fetchImpl, now, webhook, post, force, session?, day?, week?, gif?, gifMs?, readFile, wasmBytes, resvg?, site, tz, minMembers }
   day : true (dernière journée terminée) ou "AAAA-MM-JJ" -> seulement le bilan du jour.
   session : clé d'une session précise (« s1798037564730 »), en aperçu seulement.
   gif : false -> toujours l'image fixe. gifMs : temps laissé à l'animation, depuis le début.
   week : true (dernière semaine terminée) ou "AAAA-MM-JJ" (un lundi) -> seulement le récap de la semaine.
   Renvoie { status, recap?, png?, posted? }. */
export async function runRecap(opts) {
  const { getStore, fetchImpl = fetch, now = Date.now(), webhook, post = false, force = false,
    readFile, wasmBytes, resvg, site = "https://cosmo.invalid/", tz = "Europe/Paris", minMembers, day = null, week = null, session = null, gif = true, gifMs = 21000 } = opts;
  const began = Date.now();
  const { members } = await loadRoster(getStore);
  const mem = getStore("cosmo-discord"), ids = members.map((m) => identities(m).map(keyOf)), flat = [...new Set(ids.flat())];
  const [hist, rrs, pfs] = await Promise.all(["cosmo-history", "cosmo-rr", "cosmo-perf"].map(async (name) => {
    const lists = await getStore(name).getMany(flat);
    return (i) => ids[i].flatMap((k) => lists[flat.indexOf(k)] || []);
  }));
  const per = members.map((m, i) => ({ member: m, matches: hist(i), rr: rrs(i), perf: pfs(i) }));
  // Mémoire illisible : on ne poste pas — mieux vaut un récap en retard
  // qu'un salon spammé à chaque heure.
  let posted;
  try { posted = await readPosted(mem); }
  catch (e) { if (post) return { status: "mémoire des récaps illisible : rien n'est envoyé (" + String((e && e.message) || e) + ")" }; posted = []; }
  // Dans l'ordre : une session de squad terminée, le bilan de la journée, puis
  // (le lundi matin) le récap de la semaine. Un seul envoi par passage : les
  // suivants partent au quart d'heure d'après.
  let s = null, recap = null;
  if (week) {
    recap = pickWeek(per, { now, tz, posted, force, monday: typeof week === "string" ? week : null });
  } else {
    const sessions = day ? [] : squadSessions(per);
    s = session ? sessions.find((x) => x.key === session) || null
      : pickSession(sessions, { now, posted, force, ...(minMembers ? { minMembers } : {}) });
    if (session && !s) return { status: "session introuvable" };
    if (!s) s = pickDay(per, { now, tz, posted, force: force && !!day, date: typeof day === "string" ? day : null });
    if (s) recap = buildRecap(s);
    else if (!day) recap = pickWeek(per, { now, tz, posted });
  }
  if (!recap) return { status: "rien à poster" };
  s = s || { key: recap.key };

  // Portraits d'agents (valorant-api), intégrés à l'image.
  const icons = {};
  await Promise.all([...new Set(recap.members.map((m) => m.agentId).filter(Boolean))].map(async (id) => {
    try {
      const r = await fetchImpl(`https://media.valorant-api.com/agents/${id}/displayicon.png`);
      if (r.ok) icons[id] = "data:image/png;base64," + Buffer.from(await r.arrayBuffer()).toString("base64");
    } catch (e) { /* pas de portrait : un carré neutre à la place */ }
  }));
  const fonts = [400, 600, 800].map((w) => readFile(`Inter-${w}.ttf`));
  const extra = await fallbackFont(missingChars(recap.members.map((m) => m.name).concat(recap.best && recap.best.name ? [recap.best.name] : [])), fetchImpl);
  if (extra) fonts.push(extra);
  const host = new URL(site).host;

  // Un changement de rang : GIF animé. Dans le bilan du jour, seulement ceux
  // qu'un récap de session n'a pas déjà montrés.
  let anim = null, png = null;
  if (gif && recap.kind !== "week") {
    let events = rankEvents(recap);
    if (recap.kind === "day") {
      const id = (e) => `${e.name}|${e.up}|${e.to.id}`;
      const seen = new Set(squadSessions(per).filter((x) => posted.includes(x.key) && x.start < recap.end && x.end > recap.start).flatMap((x) => rankEvents(buildRecap(x)).map(id)));
      events = events.filter((e) => !seen.has(id(e))).map((e) => ({ ...e, span: "sur la journée" }));
    }
    if (events.length) anim = await animate(recap, events, { icons, tz, site: host, fonts, wasm: wasmBytes, resvg, fetchImpl, deadline: began + gifMs });
  }
  if (!anim) {
    let svg;
    if (recap.kind === "week") {
      const ids = new Set();
      recap.members.forEach((m) => [m.startElo, m.endElo].forEach((e) => { if (e != null) ids.add(tierIdOfElo(e)); }));
      const tierIcons = await tierIconsFor(ids, fetchImpl);
      svg = weeklySVG(recap, { icons, tierIcons, colors: memberColors(members), tz, site: host });
    } else svg = recapSVG(recap, { icons, tz, site: host });
    png = await renderPNG(svg, { wasm: wasmBytes, fonts, resvg });
  }
  const file = anim ? { bytes: anim.gif, type: "image/gif", ext: "gif" } : { bytes: png, type: "image/png", ext: "png" };

  if (!post) return { status: "aperçu", recap, png, file };
  if (!webhook) return { status: "DISCORD_WEBHOOK_URL absent : rien n'est envoyé", recap, png, file };
  const mvp = recap.mvp && members.find((m) => m.name === recap.mvp.name && m.tag === recap.mvp.tag);
  const form = new FormData();
  const link = recap.kind === "week" ? site : (recap.kind === "day" ? "" : (mvp ? shareURL(site, mvp, recap.start) : ""));
  form.append("payload_json", JSON.stringify({ content: discordContent(recap, link, tz), allowed_mentions: { parse: [] } }));
  form.append("files[0]", new Blob([file.bytes], { type: file.type }), `${recap.kind === "week" ? "recap-semaine-cosmo" : "recap-cosmo"}.${file.ext}`);
  const res = await fetchImpl(webhook + (webhook.includes("?") ? "&" : "?") + "wait=true", { method: "POST", body: form });
  if (!res.ok) return { status: `Discord a refusé l'envoi (HTTP ${res.status})`, recap, png, file };
  // On ne se souvient de la session qu'une fois l'envoi réussi.
  try { await mem.setJSON("posted", [...posted.filter((k) => k !== s.key), s.key].slice(-POSTED_KEEP)); }
  catch (e) { return { status: "posté, mais pas mémorisé : risque de doublon (" + String((e && e.message) || e) + ")", recap, png, file, posted: s.key }; }
  return { status: "posté", recap, png, file, posted: s.key };
}
