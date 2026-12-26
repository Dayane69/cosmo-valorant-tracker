// Agents, cartes, armes, rangs et actes officiels (valorant-api.com), réduits à
// ce que le site affiche : 4 Mo -> une vingtaine de Ko.

const API = "https://valorant-api.com/v1/";
const FALLBACK = { icon: null };

export async function loadMeta(fetchImpl = fetch) {
  const read = async (p) => { const r = await fetchImpl(API + p); if (!r.ok) throw new Error("valorant-api : HTTP " + r.status); return (await r.json()).data || []; };
  const [agents, maps, weapons, tiers, seasons] = await Promise.all([
    read("agents?isPlayableCharacter=true&language=fr-FR"), read("maps"), read("weapons"), read("competitivetiers"), read("seasons")]);
  const last = tiers[tiers.length - 1] || { tiers: [] };
  return {
    agents: agents.map((a) => ({ name: a.displayName, uuid: a.uuid, role: (a.role || {}).displayName || "", icon: a.displayIcon, portrait: a.fullPortrait || a.bustPortrait }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr")),
    maps: Object.fromEntries(maps.map((m) => [m.displayName.toLowerCase(), m.splash || m.listViewIcon])),
    weapons: Object.fromEntries(weapons.map((w) => [w.displayName.toLowerCase(), w.killStreamIcon || w.displayIcon || FALLBACK.icon])),
    tiers: Object.fromEntries((last.tiers || []).filter((t) => !/^unused/i.test(t.tierName)).map((t) => [t.tier, { name: title(t.tierName), color: "#" + String(t.color).slice(0, 6), icon: t.largeIcon }])),
    seasons: seasons.filter((s) => s.type).map((s) => ({ type: s.type, name: s.displayName, start: Date.parse(s.startTime), end: Date.parse(s.endTime) })),
  };
}
const title = (s) => String(s || "").toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
