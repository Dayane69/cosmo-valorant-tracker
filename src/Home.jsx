import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { keyOf } from './core/pack.js';
import { gamingDayStart, sessionStats } from './core/sessions.js';
import { rrGain, modeFr, isFFA, scoreText } from './core/match.js';
import { members, player, useStore } from './data.js';
import { go, profilePath } from './router.js';
import { Card, deal, spin } from './ui/Card.jsx';
import { Ago, Loading, RR, Score, Section, cx, mapBg } from './ui/bits.jsx';
import { MatchModal } from './ui/MatchModal.jsx';

/* Les chiffres d'une carte : indice et forme des dernières classées, RR du jour. */
export function cardStats(p) {
  const last = p.ranked.slice(0, 8), today = gamingDayStart(Date.now());
  const now = p.ranked.filter((M) => gamingDayStart(M.startedMs) === today && M.rr && M.rr.change != null);
  return { index: last.length ? Math.round(sessionStats(last).index) : null, form: last.slice(0, 5).reverse().map((M) => M.result), today: now.length ? now.reduce((a, M) => a + rrGain(M.rr), 0) : null };
}

let dealt = false, opened = null;

export function Home() {
  const squad = useStore((s) => s.squad), played = useStore((s) => s.played), ref = useRef(null);
  useStore((s) => s.meta);
  const list = useMemo(() => (squad ? members().map((p) => ({ p, stats: cardStats(p) })) : null), [squad]);
  useLayoutEffect(() => {
    if (!list || dealt) return;
    dealt = true;
    deal([...ref.current.children]);
  }, [!!list]);
  useEffect(() => { Object.keys(played).forEach((k) => spin(ref.current && ref.current.querySelector(`[data-key="${CSS.escape(k)}"]`))); }, [played]);
  useEffect(() => { const t = setTimeout(() => { opened = null; ref.current && ref.current.querySelectorAll('a').forEach((a) => { a.style.viewTransitionName = ''; }); }, 700); return () => clearTimeout(t); }, []);
  if (!list) return <Loading />;
  const open = (e, p) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    opened = p.key; e.currentTarget.style.viewTransitionName = 'card';
    go(profilePath(p.member));
  };
  return (
    <main className="home">
      <div className="deck" ref={ref}>{list.map(({ p, stats }) => (
        <a key={p.key} data-key={p.key} href={profilePath(p.member)} onClick={(e) => open(e, p)} style={opened === p.key ? { viewTransitionName: 'card' } : undefined} aria-label={p.member.name}><Card p={p} stats={stats} /></a>))}</div>
      <Feed squad={squad} />
    </main>
  );
}

/* Les dernières parties de la squad, une ligne par partie même à cinq dedans. */
function Feed({ squad }) {
  const [n, setN] = useState(8), [open, setOpen] = useState(null);
  const games = useMemo(() => {
    const by = new Map();
    squad.members.forEach((m) => { const p = player(keyOf(m)); p.matches.slice(0, 60).forEach((M) => { const k = M.id + M.myTeamId; if (!by.has(k)) by.set(k, { M, who: [] }); by.get(k).who.push({ p, M }); }); });
    return [...by.values()].filter((g) => !isFFA(g.M) && modeFr(g.M.mode) !== 'Partie perso').sort((a, b) => b.M.startedMs - a.M.startedMs).slice(0, 60);
  }, [squad]);
  if (!games.length) return null;
  return (
    <Section title="Dernières parties">
      <div className="feed">{games.slice(0, n).map(({ M, who }) => (
        <button key={M.id + M.myTeamId} type="button" className={cx('game', M.result)} style={mapBg(M.map)} onClick={() => setOpen(who[0])}>
          <span className="what"><b>{M.map}</b><small>{modeFr(M.mode)} · <Ago ms={M.startedMs} /></small></span>
          <span className="res">{scoreText(M)}</span>
          <span className="crew">{who.sort((a, b) => b.M.me.score100 - a.M.me.score100).map(({ p, M: x }) => <span key={p.key}><Score v={x.me.score100} />{p.member.name}{x.rr && <RR rr={x.rr} />}</span>)}</span>
        </button>))}</div>
      {games.length > n && <button type="button" className="btn wide" onClick={() => setN(n + 12)}>Plus de parties</button>}
      {open && <MatchModal p={open.p} M={open.M} onClose={() => setOpen(null)} />}
    </Section>
  );
}
