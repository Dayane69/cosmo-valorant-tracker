import { AGENT_LIST, ROLES } from './assets.js';
import { memberKey } from './sessions.js';

/* ===================== ROULETTE =====================
   Le destin choisit qui joue et avec quel agent, pour les modes autres que la
   ranked. Toute la logique de tirage est ici, séparée de l'animation : elle est
   ainsi testable, et l'animation ne fait que la mettre en scène. */

// Tirage sans remise. `rnd` est injectable pour rendre les tests déterministes.
export function pickMany(pool, n, rnd){
  const r = rnd || Math.random;
  const left = (pool||[]).slice();
  const out = [];
  while(out.length < n && left.length) out.push(left.splice(Math.floor(r()*left.length), 1)[0]);
  return out;
}
export const pickOne = (pool, rnd) => pickMany(pool, 1, rnd)[0] || null;

// Agents disponibles, éventuellement restreints à un rôle.
export function agentsForRole(role, list){
  const all = list || AGENT_LIST;
  if(!role || role==='all') return all.slice();
  return all.filter(a=>a.role===role);
}

// Combien de fois chaque agent a été joué, d'après l'historique déjà chargé.
// Sert au mode « à tester » : le but est de sortir de ses habitudes.
export function agentPlayCounts(matches){
  const c={};
  (matches||[]).forEach(M=>{ const a=M && M.me && M.me.agent; if(a) c[a]=(c[a]||0)+1; });
  return c;
}

/* Restreint un vivier aux agents les MOINS joués. On ne se contente pas de
   filtrer les inconnus : quand tout a déjà été joué, on garde ceux qui le sont
   le moins, sinon le mode « à tester » ne renverrait plus rien. */
export function freshAgents(pool, counts){
  if(!pool || !pool.length) return [];
  const c = counts || {};
  const min = Math.min(...pool.map(a=>c[a.name]||0));
  return pool.filter(a=>(c[a.name]||0)===min);
}

/* Répartit des rôles sur `total` places : autant de places que demandé par rôle,
   le reste en « libre » (n'importe quel agent). */
export function compoSlots(counts, total){
  const slots=[];
  ROLES.forEach(r=>{ for(let i=0;i<((counts&&counts[r])||0);i++) slots.push(r); });
  while(slots.length < total) slots.push(null);
  return slots.slice(0, total);
}

/* Attribue un agent à CHAQUE personne fournie. Les joueurs ne sont plus tirés au
   sort — le groupe est déjà formé, c'est l'appelant qui décide qui joue. Ce qui
   est tiré, c'est la répartition des rôles sur les joueurs, puis l'agent.
   opts : { slots:[role|null], fresh, counts:{clé->comptes}, list, rnd } */
export function rollComposition(people, opts){
  opts = opts || {};
  const rnd = opts.rnd || Math.random;
  const list = opts.list || AGENT_LIST;
  const team = (people||[]).slice();
  if(!team.length) return [];
  // Les places sont mélangées : à compo identique, ce n'est pas toujours la même
  // personne qui hérite du même rôle.
  const base = opts.slots && opts.slots.length ? opts.slots.slice(0, team.length) : [];
  while(base.length < team.length) base.push(null);
  const slots = pickMany(base, base.length, rnd);
  const counts = opts.counts || {};
  const used = {};                    // deux joueurs ne prennent pas le même agent

  return team.map((p,i)=>{
    const role = slots[i] || null;
    let pool = agentsForRole(role, list).filter(a=>!used[a.name]);
    if(!pool.length) pool = agentsForRole(role, list);   // plus assez d'agents : doublon toléré
    if(opts.fresh) pool = freshAgents(pool, counts[memberKey(p)] || {});
    const agent = pickOne(pool, rnd);
    if(agent) used[agent.name] = true;
    return { person:p, agent, role: agent ? agent.role : role };
  });
}
