import { useEffect, useRef, useState } from 'react';
import { giphyVariants, tierIconFor, TIER_BY_NUM, tierShort } from '../core/assets.js';
import { calm } from '../router.js';
import { useStore } from '../data.js';

const AGENT_ART = 'https://media.valorant-api.com/agents/';

/* Le visuel d'une carte : GIF (lu en vidéo, dix fois plus léger), image, ou agent.
   Hors écran, la vidéo s'arrête. */
export function Media({ member, className = '' }) {
  const v = giphyVariants(member.customImg), ref = useRef(null), [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [member.customImg]);
  useEffect(() => {
    const el = ref.current;
    if (!el || el.tagName !== 'VIDEO') return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !calm()) el.play().catch(() => {}); else el.pause(); }, { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, [v && v.mp4, broken]);
  if (v && !broken) return <video ref={ref} className={'media ' + className} src={v.mp4} poster={v.small} muted loop playsInline preload="metadata" onError={() => setBroken(true)} />;
  if (member.customImg && !broken) return <img className={'media ' + className} src={member.customImg} alt="" onError={() => setBroken(true)} draggable="false" />;
  if (member.uuid) return <img className={'media agent ' + className} src={`${AGENT_ART}${member.uuid}/fullportrait.png`} alt="" draggable="false" />;
  return <span className={'media blank ' + className}>{member.name.slice(0, 2)}</span>;
}

/* Miniature ronde ou carrée d'un membre. */
export function Face({ member, size = 32 }) {
  const v = giphyVariants(member.customImg);
  const src = v ? v.small : member.customImg || (member.uuid ? `${AGENT_ART}${member.uuid}/displayicon.png` : null);
  return <span className="face-mini" style={{ width: size, height: size }}>{src ? <img src={src} alt="" loading="lazy" /> : member.name.slice(0, 1)}</span>;
}

/* L'inclinaison : un ressort par axe, qui poursuit le pointeur. La vitesse est
   conservée d'une image à l'autre : pas d'à-coup, même en entrant et sortant vite. */
const STIFF = 170, DAMP = 17;
export function useTilt(ref, max = 13) {
  useEffect(() => {
    const el = ref.current;
    if (!el || calm() || !matchMedia('(hover: hover)').matches) return;
    const cur = { x: 0, y: 0, k: 0 }, vel = { x: 0, y: 0, k: 0 }, goal = { x: 0, y: 0, k: 0 };
    let raf = 0, last = 0, box = null;
    const step = (now) => {
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016); last = now;
      let moving = false;
      for (const a of ['x', 'y', 'k']) {
        vel[a] += ((goal[a] - cur[a]) * STIFF - vel[a] * DAMP) * dt;
        cur[a] += vel[a] * dt;
        if (Math.abs(vel[a]) > 0.002 || Math.abs(goal[a] - cur[a]) > 0.002) moving = true;
      }
      const s = el.style;
      s.setProperty('--ry', (cur.x * max).toFixed(2) + 'deg'); s.setProperty('--rx', (-cur.y * max).toFixed(2) + 'deg');
      s.setProperty('--px', (50 + cur.x * 50).toFixed(1) + '%'); s.setProperty('--py', (50 + cur.y * 50).toFixed(1) + '%');
      s.setProperty('--lift', cur.k.toFixed(3));
      if (moving) raf = requestAnimationFrame(step);
      else { raf = 0; if (!goal.k) { el.classList.remove('live'); } }
    };
    const wake = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); } };
    const enter = () => { box = el.getBoundingClientRect(); goal.k = 1; el.classList.add('live'); wake(); };
    const move = (e) => {
      if (!box) enter();
      goal.x = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1));
      goal.y = Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height) * 2 - 1));
      wake();
    };
    const leave = () => { goal.x = goal.y = goal.k = 0; box = null; wake(); };
    el.addEventListener('pointerenter', enter); el.addEventListener('pointermove', move); el.addEventListener('pointerleave', leave);
    return () => { cancelAnimationFrame(raf); el.removeEventListener('pointerenter', enter); el.removeEventListener('pointermove', move); el.removeEventListener('pointerleave', leave); };
  }, []);
}

/* Rang actuel d'un joueur, d'après son dernier point RR. */
export function rankOf(p) {
  const e = p.series[p.series.length - 1];
  if (!e || !e.tier || !e.tier.id) return null;
  const t = TIER_BY_NUM[e.tier.id];
  return { id: e.tier.id, name: e.tier.name, rr: e.rr, elo: e.elo, icon: tierIconFor(e.tier.id, e.tier.name), color: (t && t.color) || '#8fa3b8' };
}

export function CardBack() {
  return <div className="side back" aria-hidden="true"><i className="line" /><img src="/star.webp" alt="" draggable="false" /></div>;
}

/* La carte. `stats` : { index, form: ['w','l'…], today } ; `back` remplace le dos. */
export function Card({ p, stats, flipped = false, back = null, big = false, tilt = 13 }) {
  const ref = useRef(null), m = p.member, rank = rankOf(p);
  useStore((s) => s.meta);
  useTilt(ref, tilt);
  const sub = [m.agent, m.role].filter(Boolean).join(' · ');
  return (
    <div className={'tilt' + (big ? ' big' : '')} ref={ref} style={{ '--tier': rank ? rank.color : '#8fa3b8' }}>
      <div className={'card' + (flipped ? ' flipped' : '')}>
        <div className="side front">
          <Media member={m} />
          <i className="shade" /><i className="foil" /><i className="gleam" /><i className="line" />
          <div className="corner">
            {rank && rank.icon && <img src={rank.icon} alt={tierShort(rank.name)} />}
            {rank && rank.rr != null && <b>{rank.rr}</b>}
          </div>
          {stats && stats.index != null && <div className="mark">{stats.index}</div>}
          <div className="plate">
            <strong>{m.name}</strong>
            {sub && <span>{sub}</span>}
            {stats && <div className="form">
              {stats.form.map((r, i) => <i key={i} className={r} />)}
              {stats.today != null && <em className={stats.today >= 0 ? 'up' : 'dn'}>{stats.today > 0 ? '+' : stats.today < 0 ? '−' : ''}{Math.abs(stats.today)} RR</em>}
            </div>}
          </div>
        </div>
        {back ? <div className="side back info"><i className="line" />{back}</div> : <CardBack />}
      </div>
    </div>
  );
}

/* Courbe d'un vrai ressort, échantillonnée pour CSS linear(). */
export const spring = (() => {
  const k = 120, c = 15.5, out = []; let x = 0, v = 0;
  for (let i = 0; i <= 240; i++) { if (i % 6 === 0) out.push(x.toFixed(4)); v += ((1 - x) * k - v * c) / 240; x += v / 240; }
  out[out.length - 1] = '1';
  return `linear(${out.join(',')})`;
})();

/* Distribution : les cartes partent d'un même paquet, face cachée, et se
   retournent en arrivant à leur place. */
export function deal(slots) {
  if (calm() || !slots.length) return;
  const cx = window.innerWidth / 2, cy = window.innerHeight * 0.62;
  slots.forEach((el, i) => {
    const r = el.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2), delay = 120 + i * 62;
    const card = el.querySelector('.card');
    el.style.zIndex = String(slots.length - i);
    el.animate([{ transform: `translate3d(${dx}px, ${dy - i * 1.5}px, 0) rotate(${(i % 2 ? 1 : -1) * (2 + (i * 7) % 5)}deg) scale(.86)` }, { transform: 'none' }], { duration: 1000, delay, easing: spring, fill: 'backwards' }).finished
      .then(() => { el.style.zIndex = ''; }, () => {});
    card.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], { duration: 1000, delay: delay + 150, easing: spring, fill: 'backwards' });
  });
}
/* Une partie vient de finir : la carte fait un tour complet. */
export function spin(el) {
  const card = el && el.querySelector('.card');
  if (card && !calm()) card.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(360deg)' }], { duration: 1300, easing: spring });
}
