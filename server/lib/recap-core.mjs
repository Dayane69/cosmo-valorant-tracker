// Récap Discord d'une session de la squad — la logique, sans réseau ni rendu.
//
// Entrée : l'historique stocké de chaque membre (blobs cosmo-history, cosmo-rr,
// cosmo-perf), le même que lisent le dashboard et les alertes. Sortie : la
// session à poster (terminée, jouée à plusieurs, jamais postée) et son bilan.
// Tout est injecté et pur : testable sans stockage ni Discord.

const MIN = 60000, HOUR = 3600000;
export const RECAP = {
  GAP_MS: 120 * MIN,        // même écart de coupure que les sessions du site
  MAX_AGE_MS: 24 * HOUR,    // on ne poste pas une session de la semaine dernière
  MIN_MEMBERS: 2,           // une session « squad » : au moins deux membres ENSEMBLE
};

const num = (v, f = 0) => (v === undefined || v === null || Number.isNaN(Number(v)) ? f : Number(v));
const isRanked = (mode) => /competitive|class[ée]|comp[ée]titif/i.test(String(mode || ""));
const key = (m) => `${String(m.name).toLowerCase()}#${String(m.tag).toLowerCase()}`;

/* RR « hors partie » : bonus de montée de palier, ou protection de rang (une
   défaite arrêtée à 0). Même règle que le site (app.js, rrBonus) : l'écart
   d'elo avec la partie précédente, moins le ±RR annoncé, retenu seulement si
   le palier a changé ou si la défaite s'est arrêtée à 0. Cas réel : Gogemine,
   Platine 2 · 87 -> Platine 3 · 13, soit +26, quand ses parties annonçaient
   +13, −14, +13 = +12. */
export function rrBonuses(rr) {
  const tid = (x) => (x && x.tier && x.tier.id != null && !Number.isNaN(Number(x.tier.id)) ? Number(x.tier.id) : null);
  const out = {};
  let prev = null;
  (rr || []).filter((e) => e && num(e.ts) > 0).slice().sort((a, b) => num(a.ts) - num(b.ts)).forEach((e) => {
    if (e.id && prev && e.elo != null && e.change != null && prev.elo != null) {
      const diff = (num(e.elo) - num(prev.elo)) - num(e.change);
      const moved = tid(prev) != null && tid(e) != null && tid(prev) !== tid(e);
      const shield = num(e.change) < 0 && diff > 0 && e.rr != null && num(e.rr) === 0;
      if (diff && Math.abs(diff) <= 40 && (moved || shield)) out[e.id] = diff;
    }
    if (e.elo != null) prev = e;
  });
  return out;
}

/* Le palier AVANT et APRÈS chaque partie classée : { id: { before, after } },
   chacun { id, name }. « Avant », c'est le palier de la partie précédente de la
   série. Si elle manque ou date d'un autre acte (les rangs sont remis à zéro :
   ce n'est pas une descente), on le retrouve par l'elo d'avant la partie. */
const TIER_NAMES = ["Iron 1", "Iron 2", "Iron 3", "Bronze 1", "Bronze 2", "Bronze 3", "Silver 1", "Silver 2", "Silver 3",
  "Gold 1", "Gold 2", "Gold 3", "Platinum 1", "Platinum 2", "Platinum 3", "Diamond 1", "Diamond 2", "Diamond 3",
  "Ascendant 1", "Ascendant 2", "Ascendant 3", "Immortal 1", "Immortal 2", "Immortal 3", "Radiant"];
export function tierSteps(rr) {
  const tierOf = (e) => {
    const id = e && e.tier && e.tier.id != null ? Number(e.tier.id) : NaN;
    return id >= 3 && id <= 27 ? { id, name: e.tier.name || TIER_NAMES[id - 3] } : null;   // 0-2 : non classé
  };
  const out = {};
  let prev = null;
  (rr || []).filter((e) => e && num(e.ts) > 0).slice().sort((a, b) => num(a.ts) - num(b.ts)).forEach((e) => {
    const after = tierOf(e);
    if (e.id && after) {
      let before = prev && prev.season === e.season ? tierOf(prev) : null;
      if (!before && e.elo != null && e.change != null) {
        const id = Math.floor((num(e.elo) - num(e.change)) / 100) + 3;
        // Au-delà d'Immortel 1, l'elo ne suit plus les paliers par tranches de 100.
        if (id >= 3 && id < 24) before = { id, name: TIER_NAMES[id - 3] };
      }
      out[e.id] = { before: before || after, after };
    }
    prev = e;
  });
  return out;
}

/* Partie compacte (stored-matches v1) -> ce dont le récap a besoin. */
export function normCompact(e) {
  const meta = (e && e.meta) || {}, st = (e && e.stats) || {}, tms = (e && e.teams) || {};
  const id = meta.id || meta.match_id || null;
  const t = Date.parse(meta.started_at || meta.game_start_iso || "") || 0;
  if (!id || !t) return null;
  const team = String(st.team || "").toLowerCase();
  const my = num(tms[team]), opp = num(tms[team === "red" ? "blue" : "red"]);
  const rounds = my + opp || 24;
  const shots = st.shots || {}, dmg = st.damage || {}, ch = st.character || {};
  return {
    id, t, mode: meta.mode || "", map: (meta.map && meta.map.name) || meta.map || "",
    season: (meta.season && meta.season.short) || null,
    team, myScore: my, oppScore: opp, rounds,
    result: my > opp ? "w" : (my < opp ? "l" : "d"),
    k: num(st.kills), d: num(st.deaths), a: num(st.assists), score: num(st.score),
    dmg: num(dmg.made), head: num(shots.head), body: num(shots.body), leg: num(shots.leg),
    agentId: ch.id || "", agent: ch.name || "",
    durMs: rounds * 100 * 1000,   // ~100 s par round : l'historique compact n'a pas la durée
  };
}

/* Sessions de la squad.
   1. Le CŒUR : les parties classées JOUÉES ENSEMBLE (au moins deux membres dans
      la même équipe), coupées à l'écart GAP_MS. C'est lui qui dit quand la
      squad a joué : en enchaînant les parties solo de chacun, la chaîne ne se
      coupait jamais (l'un à 11 h, l'autre à 12 h 30, un troisième à 14 h…) et
      la « session » du samedi 17 octobre durait 14 heures.
   2. Puis TOUT ce qu'ont joué les présents autour (withSolo, par défaut) :
      chaque membre qui a joué pendant le cœur (avec la squad ou en même temps
      qu'elle) compte toutes ses parties classées jouées jusqu'à GAP_MS avant
      ou après. Lundi 19 octobre : SevenDayy avait 2 parties avec Gogemine et 3
      en solo autour ; le récap n'en montrait que 2.
      La marge ne s'enchaîne pas : une partie à 4 h de la squad n'y entre pas.
   La clé (s.key) reste celle du cœur : un récap déjà posté ne repart pas.
   perMember = [{ member, matches (compactes), rr, perf }]. */
/* Toutes les parties classées des membres, normalisées, triées, chacune
   marquée « ensemble » (M.together) si un autre membre était dans son équipe. */
export function collectEntries(perMember) {
  const entries = [];
  (perMember || []).forEach(({ member, matches, rr, perf }) => {
    const rrBy = {}; (rr || []).forEach((e) => { if (e && e.id) rrBy[e.id] = e; });
    const bonusBy = rrBonuses(rr), stepBy = tierSteps(rr);
    const pfBy = {}; (perf || []).forEach((e) => { if (e && e.id) pfBy[e.id] = e; });
    (matches || []).forEach((raw) => {
      const M = normCompact(raw);
      if (!M || !isRanked(M.mode)) return;
      const r = rrBy[M.id], p = pfBy[M.id];
      // RR réellement gagné : ±RR de la partie + bonus éventuel (montée, protection).
      M.rrBonus = r && r.change != null ? num(bonusBy[M.id]) : 0;
      M.rr = r && r.change != null ? num(r.change) + M.rrBonus : null;
      M.tierAfter = r && r.tier ? r.tier.name : null;
      M.step = stepBy[M.id] || null;
      M.rrNow = r && r.rr != null ? num(r.rr) : null;
      M.ps = p && p.ps != null ? num(p.ps) : null;
      M.grade = p ? p.g || null : null;
      M.mvp = !!(p && p.mvp);
      entries.push({ member, M });
    });
  });
  const all = entries.sort((a, b) => a.M.t - b.M.t);
  const by = {};
  all.forEach((en) => { const k = en.M.id + "|" + en.M.team; (by[k] = by[k] || new Set()).add(key(en.member)); });
  all.forEach((en) => { en.M.together = by[en.M.id + "|" + en.M.team].size >= 2; });
  return all;
}

export function squadSessions(perMember, gapMs = RECAP.GAP_MS, { togetherOnly = true, withSolo = true } = {}) {
  const all = collectEntries(perMember);
  const core = togetherOnly ? all.filter((en) => en.M.together) : all;
  const out = []; let cur = null;
  core.forEach((en) => {
    if (!cur || en.M.t - cur.end > gapMs) { cur = { start: en.M.t, end: 0, entries: [] }; out.push(cur); }
    cur.entries.push(en);
    cur.end = Math.max(cur.end, en.M.t + en.M.durMs);
  });
  out.forEach((s) => { s.key = "s" + s.start; s.coreStart = s.start; s.coreEnd = s.end; });

  if (togetherOnly && withSolo) {
    const taken = new Set(core);
    out.forEach((s) => {
      // Présents : ceux qui ont joué pendant le cœur, ensemble ou à côté.
      const present = new Set(s.entries.map((e) => key(e.member)));
      all.forEach((en) => { if (en.M.t >= s.coreStart && en.M.t <= s.coreEnd) present.add(key(en.member)); });
      all.forEach((en) => {
        if (taken.has(en) || !present.has(key(en.member))) return;
        if (en.M.t < s.coreStart - gapMs || en.M.t > s.coreEnd + gapMs) return;
        taken.add(en); s.entries.push(en);
      });
      s.entries.sort((a, b) => a.M.t - b.M.t);
      s.start = s.entries[0].M.t;
      s.end = Math.max(...s.entries.map((e) => e.M.t + e.M.durMs));
    });
  }
  return out;
}

/* Deux membres sont « ensemble » sur une partie : même id ET même équipe. */
export function playedTogether(s) {
  const by = {};
  s.entries.forEach(({ member, M }) => { const k = M.id + "|" + M.team; (by[k] = by[k] || new Set()).add(key(member)); });
  return Object.values(by).some((set) => set.size >= 2);
}

/* La session à poster : terminée (plus rien depuis GAP_MS), récente, jouée
   par au moins MIN_MEMBERS membres dont deux ensemble, jamais postée. La plus
   récente qui remplit tout. */
export function pickSession(sessions, { now, posted = [], gapMs = RECAP.GAP_MS, maxAgeMs = RECAP.MAX_AGE_MS, minMembers = RECAP.MIN_MEMBERS, force = false } = {}) {
  const done = new Set(posted || []);
  const ok = (sessions || []).filter((s) => {
    if (!force && done.has(s.key)) return false;
    if (now - s.end < gapMs) return false;                 // la session n'est peut-être pas finie
    if (!force && now - s.end > maxAgeMs) return false;
    const members = new Set(s.entries.map((e) => key(e.member)));
    return members.size >= minMembers && playedTogether(s);
  });
  return ok.length ? ok[ok.length - 1] : null;
}

/* ===================== BILAN DU JOUR =====================
   Quand personne ne joue ensemble, il n'y a pas de session de squad, donc pas
   de récap (lundi 19 : joker et DN4 ont joué chacun de leur côté, rien n'est
   parti). Le bilan du jour couvre toutes les parties classées de tout le monde.
   Une « journée » va de 6 h à 6 h le lendemain (heure locale) : une partie à
   2 h du matin appartient à la soirée de la veille. Le bilan part après 6 h. */
export const DAY_CUT_HOUR = 6;

// Décalage du fuseau à un instant donné (ms), sans bibliothèque.
export function tzOffsetMs(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUTC - Math.floor(ms / 1000) * 1000;
}
// Instant UTC de « date locale à hh:00 » dans le fuseau.
function localToUTC(y, m, d, h, tz) {
  const guess = Date.UTC(y, m, d, h);
  return guess - tzOffsetMs(guess - tzOffsetMs(guess, tz), tz);
}
/* La journée (6 h -> 6 h) : celle d'une date « AAAA-MM-JJ », ou la dernière
   terminée à l'instant `now`. */
export function dayWindow({ now, tz = "Europe/Paris", date = null, cutHour = DAY_CUT_HOUR }) {
  let y, m, d;
  if (date) { [y, m, d] = String(date).split("-").map(Number); m -= 1; }
  else {
    const local = new Date(now - cutHour * 3600000 + tzOffsetMs(now, tz));   // « jour de jeu » en cours
    const prev = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 1));
    y = prev.getUTCFullYear(); m = prev.getUTCMonth(); d = prev.getUTCDate();
  }
  const start = localToUTC(y, m, d, cutHour, tz);
  const next = new Date(Date.UTC(y, m, d + 1));
  const end = localToUTC(next.getUTCFullYear(), next.getUTCMonth(), next.getUTCDate(), cutHour, tz);
  const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { key: "d" + iso, date: iso, start, end };
}

/* Le bilan à poster, ou null :
   - aucune partie classée ce jour-là : rien ;
   - déjà posté : rien ;
   - toutes les parties du jour étaient déjà dans des récaps de squad postés :
     rien (le bilan répéterait la même chose) ;
   - une session de squad du jour pas encore postée et pas finie : on attend
     qu'elle parte d'abord. */
export function pickDay(perMember, { now, tz = "Europe/Paris", posted = [], date = null, force = false, gapMs = RECAP.GAP_MS } = {}) {
  const w = dayWindow({ now, tz, date });
  if (!force && now < w.end) return null;
  const done = new Set(posted || []);
  if (!force && done.has(w.key)) return null;
  const entries = collectEntries(perMember).filter((en) => en.M.t >= w.start && en.M.t < w.end);
  if (!entries.length) return null;
  if (!force) {
    const sessions = squadSessions(perMember, gapMs).filter((s) => s.coreStart < w.end && s.end > w.start);
    if (sessions.some((s) => !done.has(s.key) && now - s.end < gapMs)) return null;
    const covered = new Set();
    sessions.filter((s) => done.has(s.key)).forEach((s) => s.entries.forEach((e) => covered.add(key(e.member) + "|" + e.M.id)));
    if (entries.every((e) => covered.has(key(e.member) + "|" + e.M.id))) return null;
  }
  return { key: w.key, kind: "day", date: w.date, dayStart: w.start, start: entries[0].M.t,
    end: Math.max(...entries.map((e) => e.M.t + e.M.durMs)), entries };
}

const mostCommon = (arr) => {
  const c = {}; let best = null;
  arr.forEach((x) => { if (!x) return; c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; });
  return best;
};

/* Le changement de rang d'un joueur sur la session : du palier d'avant sa
   première partie à celui d'après la dernière. Un aller-retour (monté puis
   redescendu) ne compte pas : il finit où il a commencé. */
export function rankChange(games) {
  const G = games.filter((g) => g.step).sort((a, b) => a.t - b.t);
  if (!G.length) return null;
  const from = G[0].step.before, last = G[G.length - 1], to = last.step.after;
  return from.id === to.id ? null : { up: to.id > from.id, from, to, rr: last.rrNow };
}

/* Les changements de rang à animer, montées d'abord, la plus haute en premier. */
export function rankEvents(recap) {
  return (recap.members || []).filter((m) => m.rank)
    .map((m) => ({ name: m.name, color: m.color, gain: m.rr, ...m.rank }))
    .sort((a, b) => b.up - a.up || b.to.id - a.to.id);
}

/* Le bilan de la session, prêt à dessiner. */
export function buildRecap(s) {
  const per = {};
  s.entries.forEach(({ member, M }) => {
    const k = key(member);
    const r = per[k] || (per[k] = { name: member.name, tag: member.tag, color: member.color || "#8696a6", games: [] });
    r.games.push(M);
  });
  const members = Object.values(per).map((r) => {
    const G = r.games, n = G.length, rounds = G.reduce((a, g) => a + g.rounds, 0) || 1;
    const k = G.reduce((a, g) => a + g.k, 0), d = G.reduce((a, g) => a + g.d, 0);
    const shots = G.reduce((a, g) => a + g.head + g.body + g.leg, 0), head = G.reduce((a, g) => a + g.head, 0);
    const rrG = G.filter((g) => g.rr != null), psG = G.filter((g) => g.ps != null);
    const agent = mostCommon(G.map((g) => g.agentId));
    return {
      name: r.name, tag: r.tag, color: r.color, n,
      w: G.filter((g) => g.result === "w").length, l: G.filter((g) => g.result === "l").length,
      rr: rrG.length ? rrG.reduce((a, g) => a + g.rr, 0) : null,
      rrBonus: rrG.reduce((a, g) => a + num(g.rrBonus), 0),
      ps: psG.length ? psG.reduce((a, g) => a + g.ps, 0) / psG.length : null,
      acs: G.reduce((a, g) => a + g.score, 0) / rounds,
      kd: d ? k / d : k, k, d,
      hs: shots ? head / shots * 100 : null,
      adr: G.reduce((a, g) => a + g.dmg, 0) / rounds,
      agentId: agent, agent: (G.find((g) => g.agentId === agent) || {}).agent || "",
      mvps: G.filter((g) => g.mvp).length,
      together: G.filter((g) => g.together).length,
      tierAfter: (G.filter((g) => g.tierAfter).slice(-1)[0] || {}).tierAfter || null,
      rank: rankChange(G),
    };
  });
  // Le meilleur de la session : la note Riot si tout le monde en a, sinon l'ACS.
  const allPS = members.every((m) => m.ps != null);
  const metric = (m) => (allPS ? m.ps : m.acs);
  members.sort((a, b) => metric(b) - metric(a));
  // Parties de la session (une fois chacune, même jouée à plusieurs).
  const seen = new Map();
  s.entries.forEach(({ M }) => { if (!seen.has(M.id)) seen.set(M.id, M); });
  const games = [...seen.values()];
  const togetherIds = new Set(s.entries.filter(({ M }) => M.together).map(({ M }) => M.id));
  // La meilleure partie individuelle.
  let best = null;
  s.entries.forEach(({ member, M }) => {
    const v = M.ps != null ? M.ps : M.score / (M.rounds || 1);
    if (!best || v > best.v) best = { v, ps: M.ps != null, name: member.name, map: M.map, k: M.k, d: M.d, a: M.a, agent: M.agent };
  });
  const rrRank = members.filter((m) => m.rr != null).slice().sort((a, b) => b.rr - a.rr);
  return {
    key: s.key, kind: s.kind || "session", dayStart: s.dayStart || null, start: s.start, end: s.end,
    games: games.length,
    together: togetherIds.size,
    wins: games.filter((g) => g.result === "w").length,
    losses: games.filter((g) => g.result === "l").length,
    maps: [...new Set(games.map((g) => g.map).filter(Boolean))],
    members, metric: allPS ? "ps" : "acs",
    mvp: members[0] || null,
    best, topRR: rrRank[0] && rrRank[0].rr > 0 ? rrRank[0] : null,
    worstRR: rrRank.length > 1 && rrRank[rrRank.length - 1].rr < 0 ? rrRank[rrRank.length - 1] : null,
  };
}
