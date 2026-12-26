// Objectifs d'acte des membres : { "pseudo#tag": { act, tier, note, setAt } }.

const ACT_RE = /^e\d+a\d+$/i;
// Un palier Valorant : « Platinum 3 », « Radiant ». Rien d'autre ne passe.
const TIER_RE = /^(iron|bronze|silver|gold|platinum|diamond|ascendant|immortal) [1-3]$|^radiant$/i;

// null = requête invalide.
export function cleanGoal(b) {
  if (!b || typeof b !== "object") return null;
  const name = typeof b.name === "string" ? b.name.trim() : "";
  const tag = typeof b.tag === "string" ? b.tag.trim() : "";
  const act = typeof b.act === "string" ? b.act.trim().toLowerCase() : "";
  const tier = typeof b.tier === "string" ? b.tier.trim().replace(/\s+/g, " ") : "";
  if (!name || !tag || name.length > 32 || tag.length > 16 || !ACT_RE.test(act)) return null;
  if (tier && !TIER_RE.test(tier)) return null;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 140) : "";
  return { key: `${name}#${tag}`.toLowerCase(), act, tier, note };
}
