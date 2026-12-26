// Le roster : celui édité depuis le site s'il existe, sinon celui livré avec le code.

import seed from "../seed-roster.json" with { type: "json" };

// roster.json accepte deux formes historiques : un objet {region, members} ou
// directement le tableau de membres.
const membersOf = (r) => (r && Array.isArray(r.members) ? r.members : Array.isArray(r) ? r : []);

/* Une panne de lecture remonte en erreur : retomber en silence sur le roster
   livré ferait travailler tout le site sur une vieille liste. */
export async function loadRoster(getStore) {
  const stored = await getStore("cosmo-roster").get("roster", { type: "json" });
  const src = membersOf(stored).length ? stored : seed;
  return { members: membersOf(src), guests: src.guests || [], region: src.region || "eu", source: src === seed ? "seed" : "blob" };
}

/* Retrouve un joueur par pseudo#tag, insensible à la casse. */
export function findMember(members, name, tag) {
  const n = String(name || "").toLowerCase(), t = String(tag || "").toLowerCase();
  if (!n || !t) return null;
  return (members || []).find(
    (m) => m && String(m.name).toLowerCase() === n && String(m.tag).toLowerCase() === t
  ) || null;
}
