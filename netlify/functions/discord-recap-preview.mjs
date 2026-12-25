// Aperçu du récap Discord, protégé par REFRESH_TOKEN :
//   GET ?key=…          -> l'image PNG de la dernière session squad terminée
//                          (même déjà postée : c'est un aperçu)
//   GET ?key=…&post=1   -> la poste vraiment sur le webhook
//   GET ?key=…&state=1  -> les sessions déjà postées (rien n'est envoyé)
//   GET ?key=…&day=1    -> l'image du bilan de la dernière journée terminée
//   GET ?key=…&day=2026-10-19 -> celle d'une journée précise (aperçu seulement)
//   GET ?key=…&session=s1798037564730 -> une session précise (GIF si quelqu'un
//                          a changé de rang) ; &gif=0 -> l'image fixe
//   GET ?key=…&week=1   -> l'image du récap de la dernière semaine terminée
//   GET ?key=…&week=2026-10-26 -> celle d'une semaine précise (un lundi)
// Une fonction planifiée ne s'appelle pas par URL : celle-ci sert à voir la
// carte et à tester le webhook sans attendre la prochaine heure.
import { getStore } from "@netlify/blobs";
import { runRecap, readPosted } from "./lib/recap-run.mjs";
import { readFont, readWasm } from "./lib/recap-assets.mjs";

const json = (o, s) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req) => {
  const url = new URL(req.url);
  const token = process.env.REFRESH_TOKEN;
  if (!token) return json({ ok: false, error: "REFRESH_TOKEN non configuré côté serveur" }, 500);
  if ((url.searchParams.get("key") || "") !== token) return json({ ok: false, error: "non autorisé" }, 401);
  const post = url.searchParams.get("post") === "1";
  if (url.searchParams.get("state") === "1") {
    try { return json({ ok: true, posted: await readPosted(getStore("cosmo-discord")) }, 200); }
    catch (e) { return json({ ok: false, error: String((e && e.message) || e) }, 500); }
  }
  const t0 = Date.now();
  try {
    const dayQ = url.searchParams.get("day");
    const day = !dayQ ? null : (/^\d{4}-\d{2}-\d{2}$/.test(dayQ) ? dayQ : true);
    const weekQ = url.searchParams.get("week");
    const week = !weekQ ? null : (/^\d{4}-\d{2}-\d{2}$/.test(weekQ) ? weekQ : true);
    const r = await runRecap({ getStore, webhook: process.env.DISCORD_WEBHOOK_URL, post, force: !post, day: post ? null : day, week: post ? null : week,
      session: post ? null : url.searchParams.get("session"), gif: url.searchParams.get("gif") !== "0",
      readFile: readFont, wasmBytes: readWasm(), site: process.env.URL || "https://cosmo-valo.netlify.app/",
      tz: process.env.RECAP_TZ || "Europe/Paris", minMembers: Number(process.env.DISCORD_MIN_PLAYERS) || undefined });
    if (!r.file) return json({ ok: true, status: r.status }, 200);
    if (post) return json({ ok: !!r.posted, status: r.status, session: r.posted || null }, r.posted ? 200 : 502);
    // En flux : une réponse envoyée d'un bloc est limitée à 6 Mo chez Netlify, et
    // un GIF à plusieurs changements de rang les dépasse.
    const bytes = r.file.bytes; let at = 0;
    const body = new ReadableStream({ pull(c) { if (at >= bytes.length) return c.close(); c.enqueue(bytes.subarray(at, at + 262144)); at += 262144; } });
    return new Response(body, { status: 200, headers: { "content-type": r.file.type, "cache-control": "no-store", "x-recap-ms": String(Date.now() - t0) } });
  } catch (e) {
    return json({ ok: false, error: String((e && e.message) || e) }, 500);
  }
};
