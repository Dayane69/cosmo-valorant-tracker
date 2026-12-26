// Le paquet envoyé au navigateur : toute la squad en un seul fichier.
//
// Les historiques stockés pèsent 11 Mo. Une ligne par partie, des dictionnaires
// pour ce qui se répète (map, agent, mode, acte) : ~1 Mo, 300 Ko compressé.
// Même code des deux côtés, pour que l'écriture et la lecture ne divergent pas.

const dict = () => { const ids = new Map(), list = []; return { list, id(v) { const k = v == null ? '' : String(v); if (!ids.has(k)) { ids.set(k, list.length); list.push(k); } return ids.get(k); } }; };
const n = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));
const ms = (iso) => Date.parse(iso || '') || 0;
const AXES = ['damage', 'kill_impact', 'death_impact', 'trades', 'assists', 'utility_usage', 'plants', 'defuses'];
const LEVELS = ['double_down', 'down', 'neutral', 'up', 'double_up'];

export const keyOf = (m) => `${String(m.name).toLowerCase()}#${String(m.tag).toLowerCase()}`;

/* Les anciens pseudos d'un joueur : ses données d'avant sont rangées sous eux. */
export function identities(m) {
  const raw = Array.isArray(m.alias) ? m.alias : [];
  const out = [{ name: m.name, tag: m.tag }];
  raw.forEach((s) => { const i = String(s).lastIndexOf('#'); if (i > 0 && i < s.length - 1) out.push({ name: s.slice(0, i), tag: s.slice(i + 1) }); });
  return out;
}

export function packer() {
  const maps = dict(), modes = dict(), agents = dict(), agentIds = dict(), teams = dict(), acts = dict(), tiers = dict(), grades = dict();
  const matches = (list) => (list || []).map((e) => {
    const m = e.meta || {}, s = e.stats || {}, sh = s.shots || {}, d = s.damage || {}, c = s.character || {}, t = e.teams || {};
    if (!m.id) return null;
    return [m.id, ms(m.started_at), maps.id((m.map && m.map.name) || m.map), modes.id(m.mode), agents.id(c.name), agentIds.id(c.id), teams.id(s.team), acts.id(m.season && m.season.short),
      n(s.tier), n(s.score) || 0, n(s.kills) || 0, n(s.deaths) || 0, n(s.assists) || 0, n(sh.head) || 0, n(sh.body) || 0, n(sh.leg) || 0, n(d.made) || 0, n(d.received) || 0, n(t.red) || 0, n(t.blue) || 0];
  }).filter(Boolean);
  const rr = (list) => (list || []).map((e) => [e.id, e.ts || 0, n(e.elo), n(e.rr), n(e.change), n(e.tier && e.tier.id), tiers.id(e.tier && e.tier.name), acts.id(e.season)]);
  const perf = (list) => (list || []).map((e) => {
    const row = [e.id, n(e.ps), grades.id(e.g), AXES.map((a) => { const i = LEVELS.indexOf((e.r || {})[a]); return i < 0 ? '-' : i; }).join(''), e.mvp ? 1 : 0,
      n(e.ka), n(e.rk), n(e.ln), n(e.pl), n(e.pz), n(e.dur), n(e.fp), n(e.fn)];
    while (row.length > 5 && row[row.length - 1] == null) row.pop();
    return row;
  });
  return { matches, rr, perf, dicts: () => ({ maps: maps.list, modes: modes.list, agents: agents.list, agentIds: agentIds.list, teams: teams.list, acts: acts.list, tiers: tiers.list, grades: grades.list }) };
}

/* Rend les données d'un joueur dans leur forme d'origine : { matches, rr, ext }. */
export function unpackPlayer(d, p) {
  const matches = (p.m || []).map((r) => ({
    meta: { id: r[0], started_at: r[1] ? new Date(r[1]).toISOString() : null, map: { name: d.maps[r[2]] }, mode: d.modes[r[3]], season: { short: d.acts[r[7]] } },
    stats: { character: { name: d.agents[r[4]], id: d.agentIds[r[5]] }, team: d.teams[r[6]], tier: r[8], score: r[9], kills: r[10], deaths: r[11], assists: r[12],
      shots: { head: r[13], body: r[14], leg: r[15] }, damage: { made: r[16], received: r[17] } },
    teams: { red: r[18], blue: r[19] },
  }));
  const rr = (p.r || []).map((r) => ({ id: r[0], ts: r[1], elo: r[2], rr: r[3], change: r[4], tier: { id: r[5], name: d.tiers[r[6]] }, season: d.acts[r[7]] || null }));
  const ext = {};
  (p.p || []).forEach((r) => {
    const axes = {};
    AXES.forEach((a, i) => { const c = (r[3] || '')[i]; if (c && c !== '-') axes[a] = LEVELS[Number(c)]; });
    ext[r[0]] = { ps: r[1], g: d.grades[r[2]] || null, r: axes, mvp: !!r[4], ka: r[5], rk: r[6], ln: r[7], pl: r[8], pz: r[9], dur: r[10], fp: r[11], fn: r[12] };
  });
  return { matches, rr, ext };
}
