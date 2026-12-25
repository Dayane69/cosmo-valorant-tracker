// L'animation RANK UP / RANK DOWN du récap Discord.
//
// La carte du récap reste lisible en permanence ; une bannière animée est posée
// en haut. Pour chaque joueur qui a changé de palier sur la session :
//   - MONTÉE : l'emblème de l'ancien rang se charge, tremble, blanchit, explose ;
//     le nouveau surgit dans un flash, avec onde de choc, rayons et étincelles.
//   - DESCENTE : l'ancien emblème se fissure et se brise en éclats ; le nouveau
//     tombe lourdement à sa place, dans des braises rouges.
// À plusieurs, les joueurs passent l'un après l'autre, puis tous ensemble.
//
// La première image est toujours l'état FINAL (noms et rangs lisibles) : c'est
// elle qu'on voit là où les GIF ne se lancent pas tout seuls.
//
// resvg ne dessine que les éléments fixes (textes, emblèmes, décors), une fois.
// Les images de l'animation sont composées ici, au pixel : redessiner la carte
// entière en SVG à chaque image prendrait plusieurs minutes.

import { GifWriter, scene } from "./gif.mjs";
import { xml, tierFr } from "./recap-card.mjs";

export const HERO = { W: 1200, H: 420 };
const W = HERO.W, H = HERO.H, CX = 262, CY = 212;            // centre de l'emblème
const FONT = "Inter, 'Noto Sans JP', sans-serif";
const RED = [255, 70, 85];
const FAMILY = [[150, 156, 162], [201, 138, 82], [206, 218, 222], [246, 205, 84], [74, 203, 220], [203, 146, 246], [68, 224, 158], [240, 72, 104], [255, 240, 150]];
export const tierColor = (id) => FAMILY[Math.max(0, Math.min(8, Math.floor((id - 3) / 3)))];
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const seg = (t, a, b) => clamp((t - a) / (b - a));
const outCubic = (x) => 1 - Math.pow(1 - x, 3);
const inCubic = (x) => x * x * x;
const outBack = (x, s = 2.2) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
const bounce = (x) => { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) { x -= 1.5 / d; return n * x * x + 0.75; } if (x < 2.5 / d) { x -= 2.25 / d; return n * x * x + 0.9375; } x -= 2.625 / d; return n * x * x + 0.984375; };
// Hasard reproductible : la même session donne toujours le même GIF.
const rng = (seed) => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h | 0; };

/* ------------------------------------------------------------ Composition */

// Image entière posée telle quelle (décor).
const put = (buf, src) => buf.set(src);

// Calque aligné sur les pixels (textes). x, y : décalage ; clip : ne dessine que
// jusqu'à cette abscisse (révélation de gauche à droite).
function blitAt(buf, s, x, y, alpha = 1, clip = W) {
  if (alpha <= 0) return;
  const X = Math.round(s.x + x), Y = Math.round(s.y + y), a256 = Math.round(alpha * 256);
  const x0 = Math.max(0, -X), x1 = Math.min(s.w, Math.min(W, Math.round(clip)) - X);
  for (let j = Math.max(0, -Y), je = Math.min(s.h, H - Y); j < je; j++) {
    let i = (j * s.w + x0) * 4, o = ((Y + j) * W + X + x0) * 4;
    for (let k = x0; k < x1; k++, i += 4, o += 4) {
      const sa = s.px[i + 3]; if (!sa) continue;
      const q = 65280 - sa * a256;                              // 255 * 256 - alpha
      buf[o] = (s.px[i] * a256 * 255 + buf[o] * q) / 65280;
      buf[o + 1] = (s.px[i + 1] * a256 * 255 + buf[o + 1] * q) / 65280;
      buf[o + 2] = (s.px[i + 2] * a256 * 255 + buf[o + 2] * q) / 65280;
    }
  }
}

/* Calque tourné et mis à l'échelle autour de son centre (cx, cy), interpolé.
   white : 0 = normal, 1 = silhouette blanche ; tint : couleur mêlée (force tintA) ;
   shard : ne dessine que l'éclat n° k de la carte `map`, autour du pivot (px, py). */
function blit(buf, s, cx, cy, scale, { rot = 0, alpha = 1, white = 0, tint = null, tintA = 0, map = null, k = 0, pivot = null, box = null } = {}) {
  if (alpha <= 0 || scale <= 0.01) return;
  const px = pivot ? pivot[0] : s.w / 2, py = pivot ? pivot[1] : s.h / 2, b = box || [0, 0, s.w, s.h];
  const co = Math.cos(rot), si = Math.sin(rot);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [u, v] of [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]) {
    const dx = (u - px) * scale, dy = (v - py) * scale, X = cx + dx * co - dy * si, Y = cy + dx * si + dy * co;
    x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W - 1, Math.ceil(x1)); y1 = Math.min(H - 1, Math.ceil(y1));
  const ic = co / scale, is = si / scale, P = s.px, sw = s.w, sh = s.h;
  for (let y = y0; y <= y1; y++) {
    let o = (y * W + x0) * 4;
    for (let x = x0; x <= x1; x++, o += 4) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = dx * ic + dy * is + px - 0.5, v = -dx * is + dy * ic + py - 0.5;
      const iu = Math.floor(u), iv = Math.floor(v);
      if (iu < 0 || iv < 0 || iu >= sw - 1 || iv >= sh - 1) continue;
      if (map && map[iv * sw + iu] !== k) continue;
      const fu = u - iu, fv = v - iv, i = (iv * sw + iu) * 4, n = i + sw * 4;
      const w0 = (1 - fu) * (1 - fv), w1 = fu * (1 - fv), w2 = (1 - fu) * fv, w3 = fu * fv;
      const sa = P[i + 3] * w0 + P[i + 7] * w1 + P[n + 3] * w2 + P[n + 7] * w3;
      if (sa < 1) continue;
      let r = P[i] * w0 + P[i + 4] * w1 + P[n] * w2 + P[n + 4] * w3, g = P[i + 1] * w0 + P[i + 5] * w1 + P[n + 1] * w2 + P[n + 5] * w3, bl = P[i + 2] * w0 + P[i + 6] * w1 + P[n + 2] * w2 + P[n + 6] * w3;
      if (tintA) { const q = sa / 255; r += (tint[0] * q - r) * tintA; g += (tint[1] * q - g) * tintA; bl += (tint[2] * q - bl) * tintA; }
      if (white) { r += (sa - r) * white; g += (sa - g) * white; bl += (sa - bl) * white; }
      const q = 1 - sa * alpha / 255;
      buf[o] = r * alpha + buf[o] * q; buf[o + 1] = g * alpha + buf[o + 1] * q; buf[o + 2] = bl * alpha + buf[o + 2] * q;
    }
  }
}

// Coordonnées polaires autour de l'emblème, calculées une fois pour toutes.
let POLAR = null;
function polar() {
  if (POLAR) return POLAR;
  const R = new Float32Array(W * H), A = new Uint16Array(W * H), rays = new Float32Array(1024), fall = new Float32Array(1400), halo = new Float32Array(1400), spot = new Float32Array(1400);
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) { const dx = x - CX, dy = y - CY; R[p] = Math.hypot(dx, dy); A[p] = Math.round((Math.atan2(dy, dx) / Math.PI + 1) * 512) & 1023; }
  for (let i = 0; i < 1024; i++) { const a = i / 512 * Math.PI; rays[i] = Math.pow(Math.max(0, Math.cos(a * 5)), 5) * 0.9 + Math.pow(Math.max(0, Math.cos(a * 7 + 1.3)), 9) * 0.7; }
  for (let r = 0; r < 1400; r++) { fall[r] = Math.pow(clamp(1 - r / 430), 1.3) * clamp((r - 60) / 90); halo[r] = Math.exp(-(r * r) / (2 * 150 * 150)); spot[r] = 0.94 * Math.exp(-(r * r) / (2 * 190 * 190)) + 0.10 * clamp(1 - r / 1100); }
  return (POLAR = { R, Ri: Uint16Array.from(R), A, rays, fall, halo, spot });
}

// Lumière ajoutée autour de l'emblème : halo + rayons tournants.
const GL = { h: new Float32Array(1400), f: new Float32Array(1400) };
function glow(buf, col, halo, ray, rot) {
  const P = polar(), xm = Math.min(W, CX + 440), ro = Math.round(rot / (2 * Math.PI) * 1024) & 1023, { Ri, A, rays } = P, { h, f } = GL;
  for (let r = 0; r < 1400; r++) { h[r] = P.halo[r] * halo; f[r] = P.fall[r] * ray; }
  const [cr, cg, cb] = col;
  for (let y = 0; y < H; y++) {
    let p = y * W, o = p * 4;
    for (let x = 0; x < xm; x++, p++, o += 4) {
      const r = Ri[p], v = h[r] + f[r] * rays[(A[p] + ro) & 1023];
      if (v < 0.004) continue;
      buf[o] += cr * v; buf[o + 1] += cg * v; buf[o + 2] += cb * v;       // Uint8Clamped : sature tout seul
    }
  }
}

function ring(buf, col, radius, width, a) {
  if (a <= 0) return;
  const P = polar();
  for (let p = 0, o = 0; p < W * H; p++, o += 4) {
    const d = Math.abs(P.R[p] - radius); if (d > width) continue;
    const v = (1 - d / width); const k = v * v * a;
    buf[o] += col[0] * k; buf[o + 1] += col[1] * k; buf[o + 2] += col[2] * k;
  }
}

// Éclair CENTRÉ sur l'emblème : plein écran, il éblouissait (Discord est sombre).
function flash(buf, col, a) {
  if (a <= 0.01) return;
  const P = polar();
  for (let p = 0, o = 0; o < buf.length; p++, o += 4) {
    const k = a * P.spot[P.Ri[p]]; if (k < 0.01) continue;
    buf[o] += (col[0] - buf[o]) * k; buf[o + 1] += (col[1] - buf[o + 1]) * k; buf[o + 2] += (col[2] - buf[o + 2]) * k;
  }
}

// Étincelle : un point brillant, étiré dans le sens du mouvement.
function spark(buf, col, x, y, vx, vy, size, a) {
  if (a <= 0.01) return;
  const len = Math.min(26, Math.hypot(vx, vy) * 0.028), n = Math.max(1, Math.ceil(len / (size * 0.7))), l = Math.hypot(vx, vy) || 1, ux = vx / l, uy = vy / l, rad = Math.ceil(size * 2);
  for (let s = 0; s < n; s++) {
    const cx = x - ux * len * s / n, cy = y - uy * len * s / n, f = a * (1 - s / n * 0.8);
    for (let j = Math.max(0, Math.floor(cy - rad)); j <= Math.min(H - 1, cy + rad); j++) for (let i = Math.max(0, Math.floor(cx - rad)); i <= Math.min(W - 1, cx + rad); i++) {
      const d2 = ((i - cx) ** 2 + (j - cy) ** 2) / (size * size); if (d2 > 4) continue;
      const v = f * Math.exp(-d2 * 1.6), w = v * clamp(1.2 - d2) * 0.8, o = (j * W + i) * 4;    // cœur presque blanc
      buf[o] += col[0] * v + 255 * w; buf[o + 1] += col[1] * v + 255 * w; buf[o + 2] += col[2] * v + 255 * w;
    }
  }
}

/* Rideau diagonal : révèle `next` par-dessus `buf`, avec un liseré lumineux. */
function wipe(buf, next, p, col) {
  const slope = 0.55, edge = p * (W + H * slope + 80) - 40;
  for (let y = 0; y < H; y++) {
    const e = Math.round(edge - y * slope), a = y * W * 4;
    if (e > 0) buf.set(next.subarray(a, a + Math.min(W, e) * 4), a);
    for (let x = Math.max(0, e - 70); x < Math.min(W, e + 6); x++) {
      const v = x > e ? 1 - (x - e) / 6 : Math.pow(1 - (e - x) / 70, 2.4), o = a + x * 4;
      buf[o] += (col[0] * 0.5 + 128) * v; buf[o + 1] += (col[1] * 0.5 + 128) * v; buf[o + 2] += (col[2] * 0.5 + 128) * v;
    }
  }
}

/* --------------------------------------------------- Éléments fixes (SVG) */

const svgOf = (w, h, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`;
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${o.size}" font-weight="${o.weight || 800}" fill="${o.fill || "#fff"}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""}${o.ls ? ` letter-spacing="${o.ls}"` : ""}${o.op ? ` opacity="${o.op}"` : ""}>${xml(s)}</text>`;
// Corps qui fait tenir un texte dans une largeur (Inter ExtraBold : ~0,63 em par lettre).
const fit = (s, size, width, em = 0.63) => Math.min(size, Math.floor(width / (Math.max(1, [...String(s)].length) * em)));

// Dessine un calque et le rogne à ce qu'il contient.
function layer(raster, inner, w = W, h = H) {
  const im = raster(svgOf(w, h, inner)), P = im.px;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (P[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return { x: 0, y: 0, w: 0, h: 0, px: new Uint8Array(0) };
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1, px = new Uint8Array(cw * ch * 4);
  for (let y = 0; y < ch; y++) px.set(P.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + cw) * 4), y * cw * 4);
  return { x: x0, y: y0, w: cw, h: ch, px };
}

function backdrop(raster, col, ghost, side = true) {
  const slashes = [[640, 90, 0.10], [752, 26, 0.16], [800, 8, 0.30], [1010, 150, 0.06], [1178, 10, 0.22]];
  const im = raster(svgOf(W, H, `<defs>
      <linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${css(mix([13, 20, 29], col, 0.13))}"/><stop offset="0.55" stop-color="#0d151e"/><stop offset="1" stop-color="${css(mix([9, 14, 20], col, 0.08))}"/></linearGradient>
      <linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${css(col)}" stop-opacity="0.9"/><stop offset="1" stop-color="${css(col)}" stop-opacity="0"/></linearGradient>
      <linearGradient id="l" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${css(col)}"/><stop offset="1" stop-color="${css(col)}" stop-opacity="0.15"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#b)"/>
    ${slashes.map(([x, w, o]) => `<path d="M${x} 0 h${w} l-${H * 0.45} ${H} h-${w} Z" fill="url(#f)" opacity="${o}"/>`).join("")}
    ${ghost ? `<text x="${W - 24}" y="${H - 26}" font-family="${FONT}" font-size="${fit(ghost, 210, 1100, 0.68)}" font-weight="800" text-anchor="end" fill="none" stroke="${css(col)}" stroke-width="2" opacity="0.13">${xml(ghost)}</text>` : ""}
    <rect width="${W}" height="3" fill="url(#l)"/><rect y="${H - 3}" width="${W}" height="3" fill="url(#l)"/>
    ${side ? `<rect width="6" height="${H}" fill="${css(col)}"/>` : ""}`));
  return im.px;
}

// Découpe l'emblème en éclats (cellules de Voronoï) : carte pixel -> éclat.
function shatter(em, rand, n = 13) {
  const pts = [[em.w / 2 + (rand() - 0.5) * 40, em.h / 2 + (rand() - 0.5) * 40]];
  for (let i = 1; i < n; i++) { const a = (i + rand() * 0.7) / (n - 1) * Math.PI * 2, r = em.w * (0.19 + rand() * 0.22); pts.push([em.w / 2 + Math.cos(a) * r, em.h / 2 + Math.sin(a) * r]); }
  const map = new Uint8Array(em.w * em.h), crack = new Float32Array(em.w * em.h);
  const shards = pts.map(() => ({ box: [em.w, em.h, 0, 0], n: 0, sx: 0, sy: 0 }));
  for (let y = 0, p = 0; y < em.h; y++) for (let x = 0; x < em.w; x++, p++) {
    let a = 1e9, b = 1e9, k = 0;
    const jx = x + Math.sin(y * 0.09) * 5 + Math.sin(y * 0.31) * 2, jy = y + Math.sin(x * 0.11) * 5 + Math.sin(x * 0.27) * 2;   // arêtes irrégulières
    for (let i = 0; i < pts.length; i++) { const d = Math.hypot(jx - pts[i][0], jy - pts[i][1]); if (d < a) { b = a; a = d; k = i; } else if (d < b) b = d; }
    map[p] = k; crack[p] = clamp(1 - (b - a) / 7);
    if (em.px[p * 4 + 3] > 40) { const s = shards[k]; s.n++; s.sx += x; s.sy += y; if (x < s.box[0]) s.box[0] = x; if (y < s.box[1]) s.box[1] = y; if (x + 1 > s.box[2]) s.box[2] = x + 1; if (y + 1 > s.box[3]) s.box[3] = y + 1; }
  }
  const list = [];
  shards.forEach((s, k) => {
    if (s.n < 60) return;
    const cx = s.sx / s.n, cy = s.sy / s.n, dx = cx - em.w / 2, dy = cy - em.h / 2, l = Math.hypot(dx, dy) || 1, v = 170 + rand() * 260;
    list.push({ k, pivot: [cx, cy], box: s.box, dx, dy, vx: dx / l * v + (rand() - 0.5) * 80, vy: dy / l * v - 190 - rand() * 160, spin: (rand() - 0.5) * 9 });
  });
  // Les fissures : un calque clair, dessiné du centre vers les bords.
  const cpx = new Uint8Array(em.w * em.h * 4);
  for (let p = 0; p < crack.length; p++) { const a = crack[p] * em.px[p * 4 + 3]; if (a < 8) continue; cpx[p * 4] = a; cpx[p * 4 + 1] = a * 0.86; cpx[p * 4 + 2] = a * 0.82; cpx[p * 4 + 3] = a; }
  return { map, list, cracks: { w: em.w, h: em.h, px: cpx } };
}

/* -------------------------------------------------------------- Une scène */

export const TIMING = { hit: 0.76, fast: 1.96, end: 3.7 };     // impact, fin des images rapides, fin (secondes)
const EM = 480, SIZE = 268;                                     // emblème : calque source, taille à l'écran

/* ev : { name, up, from:{id,name}, to:{id,name}, rr, gain, color }. emblem(id) -> calque. */
function buildEvent(ev, raster, emblem) {
  const rand = rng(hash(ev.name + ev.from.id + ">" + ev.to.id)), up = ev.up;
  const col = up ? tierColor(ev.to.id) : RED, tcol = tierColor(ev.to.id), old = emblem(ev.from.id), neu = emblem(ev.to.id);
  const big = up ? "RANK UP" : "RANK DOWN", X = 540, room = W - X - 50;
  const kick = fit(big, 124, room, 0.7);
  const E = {
    ev, up, col, tcol, old, neu,
    bg: backdrop(raster, col, tierFr(ev.to.name).replace(/\s*\d$/, "").toUpperCase()),
    name: layer(raster, `<rect x="${X}" y="66" width="7" height="46" fill="${xml(ev.color || css(col))}"/>` + T(X + 24, 106, ev.name, { size: fit(ev.name, 50, room - 30) })),
    before: layer(raster, T(X, 252, tierFr(ev.from.name), { size: 40, weight: 600, fill: "#a9b6c3" })),
    kick: layer(raster, `<defs><linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0.15" stop-color="${up ? "#ffffff" : "#ffdfe1"}"/><stop offset="1" stop-color="${css(up ? col : [255, 74, 86])}"/></linearGradient></defs><g transform="translate(${X - 4} 238) skewX(-9)">${T(0, 0, big, { size: kick, fill: "url(#k)", ls: -1 })}</g>`),
    line: layer(raster, `<text x="${X}" y="306" font-family="${FONT}" font-size="36" font-weight="600" fill="#93a2b1">${xml(tierFr(ev.from.name))}<tspan fill="#5d6b79">\u00A0\u00A0→\u00A0\u00A0</tspan><tspan font-weight="800" fill="${css(mix(tcol, [255, 255, 255], 0.25))}">${xml(tierFr(ev.to.name))}</tspan></text>`),
    foot: layer(raster, T(X, 350, [ev.rr != null ? `${ev.rr} RR` : "", ev.gain != null ? `${ev.gain > 0 ? "+" : ev.gain < 0 ? "−" : "±"}${Math.abs(Math.round(ev.gain))} RR ${ev.span || "sur la session"}` : ""].filter(Boolean).join("\u00A0\u00A0·\u00A0\u00A0"), { size: 23, weight: 600, fill: "#8696a6" })),
    parts: [], amb: [], conv: [],
  };
  if (!up) E.sh = shatter(old, rand);
  for (let i = 0; i < (up ? 90 : 46); i++) {
    const a = rand() * Math.PI * 2, v = up ? 260 + rand() * rand() * 1300 : 120 + rand() * 620;
    E.parts.push(up ? { vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.5 + rand() * 0.95, size: 1.6 + rand() * 2.6 }
      : { vx: v, vy: -rand() * 300, life: 0.4 + rand() * 0.6, size: 1.5 + rand() * 1.8 });
  }
  if (!up) for (const p of E.parts) { p.x0 = (rand() - 0.5) * 190; if (p.x0 < 0) p.vx = -p.vx; }
  for (let i = 0; i < 40; i++) E.conv.push({ a: rand() * Math.PI * 2, r: 250 + rand() * 170, t: rand() * 0.42, size: 1.5 + rand() * 1.8 });
  // Ambiance de fin, en boucle sur elle-même : étincelles qui montent, braises qui tombent.
  for (let i = 0; i < 20; i++) E.amb.push({ x: 40 + rand() * 450, y: rand(), v: 0.10 + rand() * 0.16, size: 1.3 + rand() * 1.7, ph: rand() * 6.3 });
  return E;
}

/* Dessine la scène à l'instant t (secondes) dans buf. */
export function drawEvent(E, t, buf) {
  const { up, col, ev } = E, hit = TIMING.hit, s = SIZE / EM;
  const still = E.calm && t >= TIMING.fast;                     // lumière figée : décor + lumière gardés d'une image à l'autre
  put(buf, still && E.lit ? E.lit : E.bg);
  const u = t - hit;                                            // temps depuis l'impact
  // La lumière. calm : elle se fige une fois l'emblème posé (à plusieurs joueurs,
  // des rayons qui tournent sans fin pèseraient un tiers du fichier).
  const lu = E.calm ? Math.min(u, TIMING.fast - hit) : u, spin = E.calm ? 0.5 * (1 - Math.pow(1 - lu / (TIMING.fast - hit), 2)) : lu * 0.32;
  const shake = up ? 0 : 13 * Math.exp(-Math.max(0, u) * 7) * (u >= 0 ? 1 : 0);
  const sx = Math.sin(t * 91) * shake, sy = Math.cos(t * 77) * shake;

  if (u < 0) {
    // Avant l'impact : l'ancien rang.
    const c = seg(t, 0.1, hit), k = inCubic(c);
    glow(buf, up ? col : RED, 0.10 + 0.55 * k, 0, 0);
    const j = k * (up ? 5 : 3.5), jx = Math.sin(t * 143) * j, jy = Math.cos(t * 119) * j;
    if (up) for (const p of E.conv) {                           // l'énergie converge
      const q = seg(t, p.t, p.t + 0.34); if (q <= 0 || q >= 1) continue;
      const r = p.r * (1 - inCubic(q)) + 30, v = 500 + 1300 * q;
      spark(buf, col, CX + Math.cos(p.a) * r, CY + Math.sin(p.a) * r, -Math.cos(p.a) * v, -Math.sin(p.a) * v, p.size, Math.sin(q * Math.PI));
    }
    const sc = s * (up ? 1 - 0.13 * k : 1 + 0.03 * k);
    blit(buf, E.old, CX + jx, CY + jy, sc, { white: up ? k * 0.95 : 0, tint: RED, tintA: up ? 0 : k * 0.35 });
    if (!up) blit(buf, E.sh.cracks, CX + jx, CY + jy, sc, { alpha: seg(t, 0.18, 0.62) });
    blitAt(buf, E.name, 0, 0);
    blitAt(buf, E.before, 0, 0, 1 - seg(t, hit - 0.12, hit));
    return buf;
  }

  // Après l'impact.
  if (up) {
    const settle = Math.exp(-lu * 2.2);
    if (!still || !E.lit) glow(buf, col, 0.34 + 0.8 * settle + 0.03 * Math.sin(lu * 2.6), 0.42 * outCubic(seg(u, 0, 0.3)) + 0.5 * settle, spin + 0.5 * (1 - settle));
    if (still && !E.lit) E.lit = buf.slice();
    ring(buf, col, 40 + 1150 * outCubic(seg(u, 0, 0.75)), 52 * (1 - seg(u, 0, 0.75)) + 5, 0.95 * (1 - seg(u, 0.1, 0.75)));
    ring(buf, [255, 255, 255], 20 + 640 * outCubic(seg(u, 0.07, 0.7)), 16, 0.6 * (1 - seg(u, 0.07, 0.6)));
    const pop = outBack(seg(u, 0, 0.36), 2.6);
    blit(buf, E.neu, CX, CY + Math.sin(u * 1.9) * 3 * seg(u, 0.5, 1.2), s * (0.35 + 0.65 * pop), { white: 1 - seg(u, 0.03, 0.34) });
    for (const p of E.parts) {
      if (u >= p.life) continue;
      const d = (1 - Math.exp(-u * 3)) / 3, f = Math.exp(-u * 3);
      const v = Math.hypot(p.vx, p.vy) || 1;
      spark(buf, col, CX + p.vx / v * 95 + p.vx * d, CY + p.vy / v * 95 + p.vy * d + 90 * u * u, p.vx * f, p.vy * f + 180 * u, p.size, Math.pow(1 - u / p.life, 0.7));
    }
  } else {
    const land = 0.42;                                          // le nouveau rang touche le sol
    if (!still || !E.lit) glow(buf, RED, 0.16 + 0.75 * Math.exp(-lu * 5) + 0.05 * Math.sin(lu * 3), 0, 0);
    if (still && !E.lit) E.lit = buf.slice();
    ring(buf, RED, 30 + 700 * outCubic(seg(u, 0, 0.6)), 26, 0.5 * (1 - seg(u, 0, 0.5)));
    if (u < 1.15) for (const h of E.sh.list) {
      const x = CX + sx + h.dx * s + h.vx * u, y = CY + sy + h.dy * s + h.vy * u + 760 * u * u;
      blit(buf, E.old, x, y, s * (1 - 0.12 * u), { rot: h.spin * u, map: E.sh.map, k: h.k, pivot: h.pivot, box: h.box, alpha: 1 - seg(u, 0.55, 1.1), tint: RED, tintA: 0.3 });
    }
    const drop = bounce(seg(u, land - 0.24, land + 0.4));
    if (u > land - 0.24) blit(buf, E.neu, CX + sx * 0.4, CY - 430 * (1 - drop), s, { tint: [30, 12, 18], tintA: 0.35 * (1 - seg(u, land, land + 0.5)) });
    if (u > land) for (const p of E.parts) {
      const q = u - land; if (q >= p.life) continue;
      const d = (1 - Math.exp(-q * 3.4)) / 3.4, f = Math.exp(-q * 3.4);
      spark(buf, RED, CX + p.x0 + p.vx * d, CY + SIZE * 0.46 + p.vy * d + 160 * q * q, p.vx * f, p.vy * f, p.size, 1 - q / p.life);
    }
  }
  // Ambiance. Elle fait un tour complet entre TIMING.fast et la fin.
  for (const p of E.amb) {
    const q = (p.y + p.v * u) % 1, a = Math.sin(q * Math.PI) * seg(u, 0.35, 0.9) * 0.75;
    const x = p.x + Math.sin(u * 1.4 + p.ph) * 12;
    spark(buf, up ? col : [255, 96, 60], x, up ? H * (1.02 - q) : H * q, 0, 0, p.size, a);
  }

  // Textes.
  blitAt(buf, E.name, sx * 0.5, sy * 0.5);
  const kin = seg(u, 0.05, 0.27);
  if (kin > 0) {
    if (up) {
      const z = 1 + 0.75 * Math.pow(1 - kin, 3);
      if (kin < 1) blit(buf, E.kick, E.kick.x + E.kick.w / 2, E.kick.y + E.kick.h / 2, z, { alpha: kin, white: 1 - kin });
      else blitAt(buf, E.kick, 0, 0);
      sheen(buf, E.kick, seg(u, 0.45, 1.0));
    } else glitch(buf, E.kick, u, sx, sy);
  }
  const l = seg(u, 0.26, 0.6);
  if (l > 0) blitAt(buf, E.line, (1 - outCubic(l)) * 40 + sx * 0.3, 0, l, E.line.x + E.line.w * outCubic(l) + 40);
  blitAt(buf, E.foot, 0, (1 - outCubic(seg(u, 0.45, 0.8))) * 14, seg(u, 0.45, 0.8));

  flash(buf, up ? [255, 255, 255] : [255, 60, 70], (up ? 0.92 : 0.55) * Math.exp(-u * (up ? 11 : 10)));
  return buf;
}

// Reflet qui balaie le grand titre.
function sheen(buf, s, p) {
  if (p <= 0 || p >= 1) return;
  const c = -80 + p * (s.w + 220);
  for (let j = 0; j < s.h; j++) for (let k = Math.max(0, Math.floor(c - 60 - j * 0.4)); k < Math.min(s.w, c + 60 - j * 0.4); k++) {
    const a = s.px[(j * s.w + k) * 4 + 3]; if (!a) continue;
    const v = (1 - Math.abs(k + j * 0.4 - c) / 60) * a / 255 * 0.95; if (v <= 0) continue;
    const o = ((s.y + j) * W + s.x + k) * 4;
    buf[o] += 200 * v; buf[o + 1] += 200 * v; buf[o + 2] += 200 * v;
  }
}

// Titre brouillé : bandes décalées et dédoublement rouge / cyan, qui se calment.
function glitch(buf, s, u, sx, sy) {
  const g = Math.max(Math.exp(-(u - 0.05) * 4.2), 0.55 * Math.exp(-Math.pow((u - 1.02) * 14, 2)));    // une rechute vers la fin
  const step = Math.floor(u * 25), rand = rng(step * 7919 + 17), bands = [];
  for (let y = 0; y < s.h;) { const h = 6 + Math.floor(rand() * 22); bands.push([y, Math.min(s.h, y + h), rand() < 0.55 ? (rand() - 0.5) * 150 * g : 0]); y += h; }
  const band = (dx, tint, a) => {
    for (const [a0, a1, off] of bands) for (let j = a0; j < a1; j++) {
      const Y = Math.round(s.y + j + sy); if (Y < 0 || Y >= H) continue;
      const X = Math.round(s.x + dx + off + sx);
      for (let k = 0; k < s.w; k++) {
        const x = X + k; if (x < 0 || x >= W) continue;
        const i = (j * s.w + k) * 4, sa = s.px[i + 3]; if (!sa) continue;
        const o = (Y * W + x) * 4;
        if (tint) { const v = sa / 255 * a; buf[o] += tint[0] * v; buf[o + 1] += tint[1] * v; buf[o + 2] += tint[2] * v; }
        else { const q = 1 - sa / 255; buf[o] = s.px[i] + buf[o] * q; buf[o + 1] = s.px[i + 1] + buf[o + 1] * q; buf[o + 2] = s.px[i + 2] + buf[o + 2] * q; }
      }
    }
  };
  if (g > 0.03) { band(-16 * g - 2, [255, 20, 60], 0.8); band(16 * g + 2, [0, 190, 220], 0.7); }
  band(0, null, 1);
}

/* Tout le monde d'un coup d'œil (2 changements ou plus). */
function buildSummary(events, raster, emblemURI) {
  const list = events.slice(0, 5), n = list.length, cw = (W - 80) / n, em = Math.min(168, cw * 0.62);
  const ups = events.filter((e) => e.up).length, downs = events.length - ups;
  const col = downs === 0 ? tierColor(Math.max(...events.map((e) => e.to.id))) : ups === 0 ? RED : [140, 156, 176];
  const buf = new Uint8ClampedArray(backdrop(raster, col, "", false));
  const head = [ups ? `${ups} RANK UP` : "", downs ? `${downs} RANK DOWN` : ""].filter(Boolean);
  const inner = `<defs>${list.map((e, i) => { const c = e.up ? tierColor(e.to.id) : RED; return `<radialGradient id="h${i}"><stop offset="0" stop-color="${css(c)}" stop-opacity="0.55"/><stop offset="1" stop-color="${css(c)}" stop-opacity="0"/></radialGradient>`; }).join("")}</defs>`
    + `<text x="${W / 2}" y="62" font-family="${FONT}" font-size="30" font-weight="800" text-anchor="middle" letter-spacing="5" fill="#fff"><tspan fill="${ups ? "#56d8c9" : "#ff5d5d"}">${head[0]}</tspan>${head[1] ? `<tspan fill="#5d6b79">\u00A0\u00A0·\u00A0\u00A0</tspan><tspan fill="#ff5d5d">${head[1]}</tspan>` : ""}</text>`
    + list.map((e, i) => {
      const x = 40 + cw * (i + 0.5), cy = 176, c = e.up ? "#56d8c9" : "#ff5d5d", up = e.up;
      const tri = up ? `M${x - 9} ${cy + em / 2 + 22} h18 l-9 -14 Z` : `M${x - 9} ${cy + em / 2 + 9} h18 l-9 14 Z`;
      const uri = emblemURI(e.to.id);
      return `<circle cx="${x}" cy="${cy}" r="${em * 0.95}" fill="url(#h${i})"/>`
        + (uri ? `<image href="${uri}" x="${x - em / 2}" y="${cy - em / 2}" width="${em}" height="${em}"/>` : "")
        + `<path d="${tri}" fill="${c}"/>`
        + T(x, 322, e.name, { size: fit(e.name, 34, cw - 24), anchor: "middle" })
        + T(x, 356, `${tierFr(e.from.name)} → ${tierFr(e.to.name)}`, { size: Math.min(22, Math.floor(cw / 13)), weight: 600, fill: "#a9b6c3", anchor: "middle" })
        + T(x, 386, e.rr != null ? `${e.rr} RR` : "", { size: 18, weight: 600, fill: "#66768a", anchor: "middle" });
    }).join("")
    + (events.length > list.length ? T(W - 30, H - 18, `+ ${events.length - list.length} autre${events.length - list.length > 1 ? "s" : ""}`, { size: 18, weight: 600, fill: "#8696a6", anchor: "end" }) : "");
  blitAt(buf, layer(raster, inner), 0, 0);
  return { buf, col };
}

/* ------------------------------------------------------------------ Le GIF */

/* Réglages, du plus beau au plus léger. Un joueur : tout. Deux : lumière figée au
   repos. Trois et plus : 20 images par seconde. acts : au-delà, les joueurs ne
   sont que dans la vue d'ensemble. */
export const TIERS = [
  { acts: 1, fastCs: 4, moveDither: 4, moveTol: 14, restDither: 8, tolerance: 9, calm: false },
  { acts: 2, fastCs: 4, moveDither: 2, moveTol: 14, restDither: 7, tolerance: 10, calm: true },
  { acts: 4, fastCs: 5, moveDither: 0, moveTol: 20, restDither: 5, tolerance: 14, calm: true },
  { acts: 2, fastCs: 6, moveDither: 0, moveTol: 28, restDither: 3, tolerance: 18, calm: true },
];
export const tierFor = (n) => (n <= 1 ? 0 : n === 2 ? 1 : 2);

/* card : la carte entière déjà dessinée { w, h, px }, avec un trou de HERO.H à
   heroY pour la bannière. emblems : { tierId: dataURI }. raster(svg) -> { w, h, px }.
   check() : appelé à chaque image ; lève une erreur si le temps est écoulé.
   left() : temps restant (ms) ; s'il n'y en a plus assez pour animer un joueur de
   plus, on passe à la vue d'ensemble, où tout le monde figure.
   Renvoie { gif, frames, ms, acts, still } ; still : la première image (RGBA). */
export function rankGIF({ card, heroY, events, emblems = {}, raster, check = () => {}, left = () => Infinity, tier = tierFor(events.length) }) {
  const { fastCs, tolerance, moveDither, moveTol, restDither, calm } = TIERS[tier], slowCs = 10;
  const cache = {};
  const emblem = (id) => cache[id] || (cache[id] = emblems[id]
    ? raster(svgOf(EM, EM, `<image href="${emblems[id]}" width="${EM}" height="${EM}"/>`))
    : raster(svgOf(EM, EM, `<path d="M240 30 L420 130 V330 L240 450 L60 330 V130 Z" fill="${css(tierColor(id), 0.9)}"/>`)));   // icône absente : un écusson à la couleur du rang
  const acts = events.slice(0, Math.max(1, TIERS[tier].acts)), G = new GifWriter(card.w, card.h, { tolerance });
  const buf = new Uint8ClampedArray(W * H * 4), end = TIMING.end;

  const make = (ev) => Object.assign(buildEvent(ev, raster, emblem), { calm });
  let cur = make(acts[0]);
  const summary = events.length > 1 ? buildSummary(events, raster, (id) => emblems[id]) : null;
  const home = new Uint8ClampedArray(W * H * 4);
  if (summary) home.set(summary.buf); else drawEvent(cur, end, home);

  // En mouvement, moins de tramage et plus de tolérance : invisible sur 4
  // centièmes de seconde, et c'est là que part tout le poids. Au repos : le soin maximal.
  const move = { dither: moveDither, tol: moveTol }, rest = { dither: restDither, tol: tolerance },
    clean = { dither: restDither, tol: 4 };                     // une image « ménage » à l'arrivée au repos

  // 1re image : la carte complète avec la bannière dans son état final.
  const still = new Uint8Array(card.px);
  for (let y = 0; y < H; y++) still.set(home.subarray(y * W * 4, (y + 1) * W * 4), (heroY + y) * card.w * 4);
  G.add(still, 0, 0, card.w, card.h, scene([still], 2), 4, { dither: 7, full: true });
  // La bannière tout de suite repeinte avec 255 couleurs rien que pour elle.
  G.add(home, 0, heroY, W, H, scene([home], 2), summary ? 170 : 90, { dither: 8, tol: 0 });
  check();

  const last = new Uint8ClampedArray(home), tmp = new Uint8ClampedArray(W * H * 4);
  const cross = (next, col, sc) => {                            // passage d'une scène à l'autre
    for (let i = 1; i <= 8; i++) { buf.set(last); wipe(buf, next, Math.pow(i / 8, 0.85), col); G.add(buf, 0, heroY, W, H, sc, fastCs, i < 8 ? move : clean); check(); }
    last.set(next);
  };
  let played = 0, cost = 0;
  for (const [i, ev] of acts.entries()) {
    if (i && left() < cost * 1.4) break;                        // celui-ci + la fermeture
    const t0 = left();
    const E = i ? make(ev) : cur; cur = null;
    // Palette de la scène : ses moments les plus différents.
    const samples = [last.slice()];
    for (const t of [0, 0.6, 0.8, 0.88, 1.0, 1.3, 1.8, 3]) samples.push(new Uint8ClampedArray(drawEvent(E, t, tmp)));
    const sc = scene(samples, 5);
    check();
    drawEvent(E, 0, tmp); cross(tmp, E.col, sc);
    let rested = false;
    for (let cs = fastCs; cs / 100 < end - 0.001;) {
      const t = cs / 100, d = t < TIMING.fast ? fastCs : slowCs;
      drawEvent(E, t, buf); G.add(buf, 0, heroY, W, H, sc, d, t < TIMING.fast ? move : (rested ? rest : clean)); check();
      if (t >= TIMING.fast) rested = true;
      cs += d;
    }
    drawEvent(E, end, last);
    played++; cost = Math.max(cost, t0 - left() || 0);
  }
  if (summary) cross(summary.buf, summary.col, scene([last, summary.buf], 3));
  return { gif: G.finish(), frames: G.frames, ms: G.ms, acts: played, still };
}
