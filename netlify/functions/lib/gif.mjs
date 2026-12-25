// Encodeur GIF animé, sans dépendance, pensé pour la qualité.
//
// Un GIF n'a que 256 couleurs PAR IMAGE. Ce qui fait la différence entre un GIF
// sale et un GIF propre, et que ce fichier fait :
//   - une palette calculée sur mesure pour chaque scène (coupe médiane), pas une
//     palette fixe ;
//   - un tramage ordonné (motif FIXE) : les dégradés sombres ne font pas de
//     bandes, et comme le motif ne bouge pas, rien ne grésille entre deux images ;
//   - seules les zones qui changent sont réécrites (rectangle + transparence) :
//     le poids part dans le mouvement, pas dans le décor.
//
// Tout travaille sur des images RGBA (Uint8Array, 4 octets par pixel, opaques).

/* ---------------------------------------------------------------- Palette */

/* Coupe médiane pondérée. samples : images RGBA. Renvoie au plus `max` couleurs
   [r,g,b]. Les couleurs sont regroupées à 5 bits par canal pour compter vite,
   mais la moyenne de chaque boîte garde la précision d'origine. */
export function buildPalette(samples, max = 255, step = 1) {
  const N = 32768, cnt = new Float64Array(N), sr = new Float64Array(N), sg = new Float64Array(N), sb = new Float64Array(N);
  for (const px of samples) {
    for (let i = 0; i < px.length; i += 4 * step) {
      const r = px[i], g = px[i + 1], b = px[i + 2], k = (r >> 3) << 10 | (g >> 3) << 5 | b >> 3;
      cnt[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
    }
  }
  const pts = [];
  // Racine carrée du nombre : un grand fond uni ne doit pas manger toute la
  // palette au détriment d'un petit emblème coloré.
  for (let k = 0; k < N; k++) if (cnt[k]) pts.push([sr[k] / cnt[k], sg[k] / cnt[k], sb[k] / cnt[k], Math.sqrt(cnt[k])]);
  const W = [0.9, 1.2, 0.7];                                   // l'œil voit mieux le vert que le bleu
  const box = (list) => {
    const lo = [255, 255, 255], hi = [0, 0, 0]; let w = 0;
    for (const p of list) { w += p[3]; for (let c = 0; c < 3; c++) { if (p[c] < lo[c]) lo[c] = p[c]; if (p[c] > hi[c]) hi[c] = p[c]; } }
    let ax = 0, sp = -1; for (let c = 0; c < 3; c++) { const d = (hi[c] - lo[c]) * W[c]; if (d > sp) { sp = d; ax = c; } }
    return { list, w, ax, score: list.length > 1 ? sp * Math.pow(w, 0.35) : -1 };
  };
  const boxes = pts.length ? [box(pts)] : [];
  while (boxes.length < max) {
    let bi = -1, bs = 0;
    boxes.forEach((b, i) => { if (b.score > bs) { bs = b.score; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi], L = b.list.sort((x, y) => x[b.ax] - y[b.ax]);
    let acc = 0, cutAt = 1;
    for (let i = 0; i < L.length - 1; i++) { acc += L[i][3]; cutAt = i + 1; if (acc >= b.w / 2) break; }
    boxes.splice(bi, 1, box(L.slice(0, cutAt)), box(L.slice(cutAt)));
  }
  return boxes.map((b) => [0, 1, 2].map((c) => Math.round(b.list.reduce((a, p) => a + p[c] * p[3], 0) / b.w)));
}

/* La plus proche couleur de la palette, mémorisée à 6 bits par canal. */
export function paletteLookup(pal) {
  const memo = new Int16Array(262144).fill(-1), n = pal.length;
  const R = Int32Array.from(pal, (p) => p[0]), G = Int32Array.from(pal, (p) => p[1]), B = Int32Array.from(pal, (p) => p[2]);
  return (r, g, b) => {
    const k = (r >> 2) << 12 | (g >> 2) << 6 | b >> 2;
    let v = memo[k];
    if (v >= 0) return v;
    let best = Infinity; v = 0;
    const cr = (r & 252) + 2, cg = (g & 252) + 2, cb = (b & 252) + 2;
    for (let i = 0; i < n; i++) {
      const dr = R[i] - cr, dg = G[i] - cg, db = B[i] - cb, d = dr * dr * 3 + dg * dg * 5 + db * db * 2;
      if (d < best) { best = d; v = i; }
    }
    memo[k] = v;
    return v;
  };
}

// Matrice de Bayer 8x8, centrée sur 0 (de -0,5 à +0,5).
const BAYER = (() => {
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length;
    m = Array.from({ length: n * 2 }, (_, y) => Array.from({ length: n * 2 }, (_, x) =>
      4 * m[y % n][x % n] + (y < n ? (x < n ? 0 : 2) : (x < n ? 3 : 1))));
  }
  return Float32Array.from(m.flat(), (v) => (v + 0.5) / 64 - 0.5);
})();

/* ---------------------------------------------------------------- Écriture */

class Bytes {
  constructor(n = 1 << 20) { this.b = new Uint8Array(n); this.n = 0; }
  room(k) { if (this.n + k > this.b.length) { const c = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); c.set(this.b.subarray(0, this.n)); this.b = c; } }
  u8(...v) { this.room(v.length); for (const x of v) this.b[this.n++] = x; }
  u16(...v) { for (const x of v) this.u8(x & 255, x >> 8 & 255); }
  str(s) { for (const c of s) this.u8(c.charCodeAt(0)); }
  done() { return this.b.slice(0, this.n); }
}

// LZW (variante GIF), dictionnaire en table de hachage ouverte.
const HK = new Int32Array(8192), HV = new Int16Array(8192);
function lzw(out, idx, bits) {
  const clear = 1 << bits, eoi = clear + 1;
  let size = bits + 1, next = eoi + 1, acc = 0, nb = 0;
  out.u8(bits);
  let lenAt = out.n; out.u8(0); let blk = 0;
  const byte = (v) => {
    out.room(2); out.b[out.n++] = v;
    if (++blk === 255) { out.b[lenAt] = 255; lenAt = out.n; out.b[out.n++] = 0; blk = 0; }
  };
  const code = (c) => { acc |= c << nb; nb += size; while (nb >= 8) { byte(acc & 255); acc >>>= 8; nb -= 8; } };
  HK.fill(-1);
  code(clear);
  let cur = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = cur << 8 | k;
    let h = (key * 40503 >>> 4) & 8191;
    while (HK[h] !== -1 && HK[h] !== key) h = (h + 1) & 8191;
    if (HK[h] === key) { cur = HV[h]; continue; }
    code(cur);
    if (next < 4096) {
      HK[h] = key; HV[h] = next;
      if (next++ === 1 << size && size < 12) size++;
    } else { code(clear); HK.fill(-1); next = eoi + 1; size = bits + 1; }
    cur = k;
  }
  code(cur); code(eoi);
  if (nb > 0) byte(acc & 255);
  if (blk) { out.b[lenAt] = blk; out.u8(0); }                    // sinon l'octet 0 déjà écrit ferme le bloc
}

const TOL = Float32Array.from({ length: 256 }, (_, v) => 0.4 + v / 210);

/* Écrit un GIF image par image. Garde en mémoire ce qui est affiché pour
   n'envoyer que les pixels qui changent vraiment. */
export class GifWriter {
  constructor(w, h, { tolerance = 9 } = {}) {
    this.w = w; this.h = h; this.tol = tolerance; this.frames = 0; this.ms = 0;
    this.shown = new Uint8Array(w * h * 3);
    const o = this.out = new Bytes();
    o.str("GIF89a"); o.u16(w, h); o.u8(0x70, 0, 0);               // pas de palette globale : une par image
    o.u8(0x21, 0xff, 11); o.str("NETSCAPE2.0"); o.u8(3, 1); o.u16(0); o.u8(0);   // boucle sans fin
  }
  get size() { return this.out.n; }

  /* Ajoute une image : px RGBA de w x h posée en (x, y), affichée `cs` centièmes
     de seconde. scene : voir scene(). dither : amplitude du tramage (0 = aucun) ;
     tol : écart de couleur en dessous duquel un pixel n'est pas réécrit. */
  add(px, x, y, w, h, scene, cs, { dither = 10, full = false, tol = this.tol } = {}) {
    const { pal, flat, look } = scene, T = pal.length, W = this.w, S = this.shown, n = w * h;
    const cur = new Uint32Array(px.buffer, px.byteOffset, n), idx = new Uint8Array(n);
    // Même décor, mêmes réglages que l'image d'avant : un pixel source identique
    // donnerait le même résultat, inutile de le recalculer.
    const how = [x, y, w, h, dither, tol].join(), P = this.prev, same = !full && P && P.how === how && P.scene === scene ? P.px : null;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    if (full) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
    for (let j = 0, i = 0; j < h; j++) {
      const row = ((y + j) & 7) << 3;
      let s = ((y + j) * W + x) * 3;
      for (let k = 0; k < w; k++, i++, s += 3) {
        if (same !== null && same[i] === cur[i]) { idx[i] = T; continue; }
        const q = i * 4, d0 = BAYER[row | ((x + k) & 7)] * dither;
        let r = px[q] + d0, g = px[q + 1] + d0, b = px[q + 2] + d0;
        r = r < 0 ? 0 : r > 255 ? 255 : r; g = g < 0 ? 0 : g > 255 ? 255 : g; b = b < 0 ? 0 : b > 255 ? 255 : b;
        const v = look(r | 0, g | 0, b | 0), c = v * 3;
        r = flat[c]; g = flat[c + 1]; b = flat[c + 2];
        if (!full) {
          const d = Math.abs(r - S[s]) + Math.abs(g - S[s + 1]) + Math.abs(b - S[s + 2]);
          // Déjà (presque) à l'écran. Le seuil suit la luminosité : dans le noir, un
          // petit écart se voit et laisserait des traces fantômes.
          if (d === 0 || d <= tol * TOL[r > g ? (r > b ? r : b) : (g > b ? g : b)]) { idx[i] = T; continue; }
        }
        idx[i] = v; S[s] = r; S[s + 1] = g; S[s + 2] = b;
        if (k < x0) x0 = k; if (k > x1) x1 = k; if (j < y0) y0 = j; if (j > y1) y1 = j;
      }
    }
    this.prev = { how, scene, px: cur.slice() };
    if (x1 < 0) { x0 = y0 = x1 = y1 = 0; }                        // rien n'a bougé : un pixel transparent, pour la durée
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1;
    let sub = idx;
    if (fw !== w || fh !== h) { sub = new Uint8Array(fw * fh); for (let j = 0; j < fh; j++) sub.set(idx.subarray((y0 + j) * w + x0, (y0 + j) * w + x0 + fw), j * fw); }
    let bits = 2; while (1 << bits < T + 1) bits++;
    const o = this.out;
    o.u8(0x21, 0xf9, 4, 1 << 2 | 1); o.u16(cs); o.u8(T, 0);       // garder l'image précédente dessous ; index T = transparent
    o.u8(0x2c); o.u16(x + x0, y + y0, fw, fh); o.u8(0x80 | bits - 1);
    for (let i = 0; i < 1 << bits; i++) { const c = pal[i] || [0, 0, 0]; o.u8(c[0], c[1], c[2]); }
    lzw(o, sub, bits);
    this.frames++; this.ms += cs * 10;
  }
  finish() { this.out.u8(0x3b); return this.out.done(); }
}

/* Une « scène » : la palette commune à une suite d'images, tirée d'échantillons. */
export function scene(samples, step = 3) {
  const pal = buildPalette(samples, 255, step);
  return { pal, flat: Uint8Array.from(pal.flat()), look: paletteLookup(pal) };
}
