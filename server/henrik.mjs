// Appels à HenrikDev. La clé de la squad vient de HENRIK_KEY ; un visiteur peut
// fournir la sienne (en-tête x-henrik-key), qui n'est ni stockée ni journalisée.

const BASE = "https://api.henrikdev.xyz";
const enc = encodeURIComponent;
const REGIONS = new Set(["eu", "na", "ap", "kr", "latam", "br"]);
export const cleanRegion = (r) => (REGIONS.has(String(r || "").toLowerCase()) ? String(r).toLowerCase() : "eu");

export function henrik({ key = process.env.HENRIK_KEY, fetchImpl = fetch, retries = 1, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const calls = { n: 0, remaining: null };
  async function get(path) {
    if (!key) { const e = new Error("clé HenrikDev absente"); e.status = 401; throw e; }
    for (let attempt = 0; ; attempt++) {
      calls.n++;
      const r = await fetchImpl(BASE + path, { headers: { Authorization: key } });
      const left = r.headers && r.headers.get && r.headers.get("x-ratelimit-remaining");
      if (left != null) calls.remaining = Number(left);
      if (r.ok) return (await r.json()).data;
      const retryable = r.status === 429 || r.status >= 500;
      if (!retryable || attempt >= retries) { const e = new Error("HenrikDev : HTTP " + r.status); e.status = r.status; throw e; }
      const after = Number(r.headers && r.headers.get && r.headers.get("retry-after")) || 0;
      await sleep(after ? Math.min(after * 1000, 4000) : 900 * (attempt + 1));
    }
  }
  const who = (p) => `${enc(p.name)}/${enc(p.tag)}`;
  return {
    calls,
    account: (p) => get(`/valorant/v2/account/${who(p)}`),
    accountById: (puuid) => get(`/valorant/v1/by-puuid/account/${enc(puuid)}`),
    mmr: (p, region) => get(`/valorant/v3/mmr/${region}/pc/${who(p)}`),
    rrHistory: async (p, region) => { const d = await get(`/valorant/v2/mmr-history/${region}/pc/${who(p)}`); return (d && d.history) || (Array.isArray(d) ? d : []); },
    recent: async (p, region, size = 10) => (await get(`/valorant/v4/matches/${region}/pc/${who(p)}?size=${size}`)) || [],
    stored: async (p, region) => (await get(`/valorant/v1/stored-matches/${region}/${who(p)}`)) || [],
    match: (id, region) => get(`/valorant/v4/match/${region}/${enc(id)}`),
  };
}

/* Une partie complète sans ce que le site n'utilise pas (positions, cosmétiques) :
   370 Ko -> une trentaine. Même forme, le calcul d'origine la lit telle quelle. */
export function slimMatch(raw) {
  const d = (raw && raw.data) || raw;
  if (!d || !d.metadata) return null;
  const md = d.metadata, who = (p) => (p ? { puuid: p.puuid, name: p.name, tag: p.tag, team: p.team } : null);
  return {
    metadata: { match_id: md.match_id, map: md.map && { name: md.map.name }, queue: md.queue, started_at: md.started_at, game_length_in_ms: md.game_length_in_ms,
      season: md.season, region: md.region, mvp: md.mvp, is_completed: md.is_completed },
    players: (d.players || []).map((p) => ({ puuid: p.puuid, name: p.name, tag: p.tag, team_id: p.team_id, party_id: p.party_id, agent: p.agent, tier: p.tier,
      stats: p.stats, economy: p.economy, ability_casts: p.ability_casts, performance: p.performance, account_level: p.account_level })),
    teams: d.teams,
    rounds: (d.rounds || []).map((r) => ({ result: r.result, ceremony: r.ceremony, winning_team: r.winning_team,
      plant: r.plant && { site: r.plant.site, player: who(r.plant.player) }, defuse: r.defuse && { player: who(r.defuse.player) },
      stats: (r.stats || []).map((s) => ({ player: who(s.player), was_afk: s.was_afk, stats: s.stats && { score: s.stats.score },
        economy: s.economy && { loadout_value: s.economy.loadout_value, weapon: s.economy.weapon && { name: s.economy.weapon.name }, armor: s.economy.armor && { name: s.economy.armor.name } },
        damage_events: (s.damage_events || []).map((e) => ({ player: who(e.player), damage: e.damage })) })) })),
    kills: (d.kills || []).map((k) => ({ round: k.round, time_in_round_in_ms: k.time_in_round_in_ms, killer: who(k.killer), victim: who(k.victim),
      weapon: k.weapon && { name: k.weapon.name }, assistants: (k.assistants || []).map(who) })),
  };
}
