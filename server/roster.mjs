// Validation du roster envoyé par les réglages.

// Anciens pseudos d'un membre, au format "Pseudo#tag".
// Les blobs (historique et RR) sont indexés par pseudo#tag : un renommage laisse
// les anciennes données orphelines. Les alias servent de pont pour les relire.
// Accepte un tableau ou une chaîne séparée par des virgules.
export function cleanAlias(raw, selfKey) {
  const list = Array.isArray(raw) ? raw : (typeof raw === "string" ? raw.split(",") : []);
  const out = [], seen = new Set();
  for (const entry of list) {
    const s = String(entry == null ? "" : entry).trim();
    const i = s.lastIndexOf("#");
    if (i < 1 || i === s.length - 1) continue;              // il faut un pseudo ET un tag
    const name = s.slice(0, i).trim(), tag = s.slice(i + 1).trim();
    if (!name || !tag) continue;
    // Hors des limites Riot (pseudo 3-16, tag 3-5) : on REJETTE plutôt que de
    // tronquer, une troncature produirait une clé de blob qui n'existe pas.
    if (name.length > 32 || tag.length > 16) continue;
    const key = `${name}#${tag}`.toLowerCase();
    if (key === selfKey || seen.has(key)) continue;         // le pseudo actuel n'est pas un alias
    seen.add(key);
    out.push(`${name}#${tag}`);
    if (out.length >= 5) break;
  }
  return out;
}

// Champs d'un membre mis en sommeil chez un invité. Mêmes bornes que pour un membre.
export function cleanWas(w) {
  if (!w || typeof w !== "object") return null;
  const out = {};
  if (w.agent) out.agent = String(w.agent).slice(0, 40);
  if (w.role) out.role = String(w.role).slice(0, 40);
  if (w.uuid) out.uuid = String(w.uuid).slice(0, 64);
  if (w.customImg) out.customImg = String(w.customImg).slice(0, 500);
  return Object.keys(out).length ? out : null;
}

export function cleanRoster(r) {
  if (!r || typeof r !== "object" || !Array.isArray(r.members)) return null;
  const members = r.members
    .filter((m) => m && typeof m.name === "string" && m.name.trim() && typeof m.tag === "string" && m.tag.trim())
    .slice(0, 50)
    .map((m) => {
      const out = {
        name: String(m.name).trim(),
        tag: String(m.tag).trim(),
        agent: m.agent ? String(m.agent).slice(0, 40) : "",
        role: m.role ? String(m.role).slice(0, 40) : "",
        color: m.color ? String(m.color).slice(0, 12) : "#8696a6",
        mono: m.mono ? String(m.mono).slice(0, 3) : String(m.agent || m.name).slice(0, 2),
      };
      if (m.uuid) out.uuid = String(m.uuid).slice(0, 64);
      if (m.customImg) out.customImg = String(m.customImg).slice(0, 500);
      const alias = cleanAlias(m.alias, `${out.name}#${out.tag}`.toLowerCase());
      if (alias.length) out.alias = alias;
      return out;
    });
  if (!members.length) return null;

  // Invités : des joueurs hors squad avec qui on joue parfois. Ils servent
  // UNIQUEMENT aux rapports de session (composition + rapport commun) ; ils
  // n'apparaissent ni sur l'accueil, ni au leaderboard, ni au tribunal.
  // Ils n'ont donc besoin que d'un pseudo, d'un tag et d'une couleur.
  const guests = (Array.isArray(r.guests) ? r.guests : [])
    .filter((g) => g && typeof g.name === "string" && g.name.trim() && typeof g.tag === "string" && g.tag.trim())
    .slice(0, 20)
    .map((g) => {
      const out = { name: String(g.name).trim(), tag: String(g.tag).trim(),
                    color: g.color ? String(g.color).slice(0, 12) : "#8696a6" };
      const alias = cleanAlias(g.alias, `${out.name}#${out.tag}`.toLowerCase());
      if (alias.length) out.alias = alias;
      // Un ancien membre passé en invité garde, À PART, ce qu'il avait comme
      // membre : un invité n'a toujours ni agent ni carte, mais son retour dans
      // la squad ne repart pas de zéro.
      const was = cleanWas(g.was);
      if (was) out.was = was;
      return out;
    });
  // Un invité qui rejoint la squad ne doit pas exister en double.
  const known = new Set(members.map((m) => `${m.name}#${m.tag}`.toLowerCase()));
  const uniqueGuests = [];
  const seen = new Set();
  for (const g of guests) {
    const k = `${g.name}#${g.tag}`.toLowerCase();
    if (known.has(k) || seen.has(k)) continue;
    seen.add(k);
    uniqueGuests.push(g);
  }

  const out = { region: (typeof r.region === "string" && r.region.trim()) || "eu", members };
  if (uniqueGuests.length) out.guests = uniqueGuests;
  return out;
}
