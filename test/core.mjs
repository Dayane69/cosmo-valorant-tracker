// Tout le moteur de calcul du site, en un seul objet, avec de quoi poser le décor.
import * as util from "../src/core/util.js";
import * as score from "../src/core/score.js";
import * as assets from "../src/core/assets.js";
import * as match from "../src/core/match.js";
import * as sessions from "../src/core/sessions.js";
import * as compos from "../src/core/compos.js";
import * as roulette from "../src/core/roulette.js";
import * as stats from "../src/core/stats.js";
import * as dash from "../src/core/dash.js";
import * as goals from "../src/core/goals.js";
import * as pack from "../src/core/pack.js";

export const core = {
  ...util, ...score, ...assets, ...match, ...sessions, ...compos, ...roulette, ...stats, ...dash, ...goals, ...pack,
  setMe: (name, tag) => { util.STATE.name = name; util.STATE.tag = tag; },
  setAgents: (agents) => assets.setMeta({ agents }),
  setPeople: (members, guests) => { sessions.setSquad(members, guests); core.setPuuidMap({}); },
  setRoster: (members) => sessions.setSquad(members, []),
  setPuuidMap: (map) => { Object.keys(sessions.PUUID_MEMBER).forEach((k) => delete sessions.PUUID_MEMBER[k]); Object.assign(sessions.PUUID_MEMBER, map); },
  getPuuidMap: () => JSON.stringify(sessions.PUUID_MEMBER),
};
