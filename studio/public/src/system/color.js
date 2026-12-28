/**
 * Duplex · OKLCH colour engine
 *
 * - Perceptually uniform OKLab/OKLCH conversions with sRGB gamut mapping (chroma reduction).
 * - 60-30-10 is treated as AREA, not as text colour: c60 = ground, c30 = solid mass, c10 = one solid spark.
 * - Readability never mutates c10; instead we choose which ink sits ON each colour field.
 * - "Lift meter" scores whether the three colours actually separate (the anti-mud check).
 */

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToRgb(hex) {
  let s = String(hex || '#000').replace('#', '').trim();
  if (s.length === 3) s = s.split('').map((x) => x + x).join('');
  const n = parseInt(s.slice(0, 6), 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]) {
  const h = (v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

function linToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function hexToOklch(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const [L, A, B] = linToOklab(r, g, b);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c: Math.hypot(A, B), h };
}

const inGamut = (rgb) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);

/** OKLCH → hex, reducing chroma until the colour fits sRGB (keeps hue + lightness honest). */
export function oklch(l, c, h) {
  const L = clamp(l, 0, 1);
  const hr = (((h % 360) + 360) % 360) * (Math.PI / 180);
  const at = (cc) => oklabToLin(L, cc * Math.cos(hr), cc * Math.sin(hr));
  let rgb = at(c);
  if (!inGamut(rgb)) {
    let lo = 0, hi = c;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(at(mid))) lo = mid; else hi = mid;
    }
    rgb = at(lo);
  }
  return rgbToHex(rgb.map((v) => toGam(clamp(v, 0, 1))));
}

export function mix(a, b, t) {
  const A = linToOklab(...hexToRgb(a).map(toLin));
  const B = linToOklab(...hexToRgb(b).map(toLin));
  const k = clamp(t, 0, 1);
  const lab = A.map((v, i) => v + (B[i] - v) * k);
  return rgbToHex(oklabToLin(...lab).map((v) => toGam(clamp(v, 0, 1))));
}

export function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export const isDark = (hex) => hexToOklch(hex).l < 0.6;

/** First candidate that reaches `min` contrast on bg; otherwise the strongest of black/white. */
export function inkOn(bg, candidates = [], min = 4.5) {
  for (const c of candidates) if (c && contrast(c, bg) >= min) return c;
  const dark = oklch(0.2, Math.min(0.03, hexToOklch(bg).c), hexToOklch(bg).h);
  return contrast('#FFFFFF', bg) >= contrast(dark, bg) ? '#FFFFFF' : dark;
}

const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const isYellowBeige = (h) => { const hh = ((h % 360) + 360) % 360; return hh > 50 && hh < 118; };

/** Lift meter — does the 60/30/10 actually separate, or does it turn into mud? */
export function lift({ c60, c30, c10 }) {
  const a = hexToOklch(c60), b = hexToOklch(c30), s = hexToOklch(c10);
  const dGround = Math.abs(a.l - b.l);
  const dSpark = Math.max(Math.abs(s.l - b.l), Math.abs(s.l - a.l) * 0.8);
  const hueSep = b.c < 0.03 ? 90 : hueGap(b.h, s.h);
  const score = Math.round(
    100 * (0.38 * Math.min(dGround / 0.5, 1) + 0.27 * Math.min(dSpark / 0.32, 1)
      + 0.22 * Math.min(s.c / 0.16, 1) + 0.13 * Math.min(hueSep / 100, 1)),
  );
  const notes = [];
  if (dGround < 0.32) notes.push('60 与 30 明度太近，画面会发灰');
  if (dSpark < 0.18) notes.push('10 与 30 明度贴得太近，点睛色跳不出来');
  if (s.c < 0.1) notes.push('10% 色度不足，提不起气');
  if (hueSep < 30 && b.c >= 0.03) notes.push('30 与 10 色相过近，像同一种颜色');
  return { score: clamp(score, 0, 100), notes };
}

/** Chooses the c10 hue offset that can reach the most chroma at lightness L (acid / spark finder). */
function sparkHue(h, L, offsets = [120, 150, 180, 210, 240]) {
  let best = h + offsets[0], bestC = -1;
  for (const o of offsets) {
    const got = hexToOklch(oklch(L, 0.3, h + o)).c;
    if (got > bestC) { bestC = got; best = h + o; }
  }
  return best;
}

/** Six genuinely different 60-30-10 worlds from one brand seed (e.g. extracted from a Logo). */
export function proposals(seedHex) {
  const seed = seedHex ? hexToOklch(seedHex) : { l: 0.45, c: 0.15, h: 258 };
  const h = seed.c < 0.04 ? 258 : seed.h;
  const c = clamp(seed.c, 0.1, 0.2);
  // Protect pale grounds from drifting into dingy cream/beige on yellow-brown seeds
  const day60 = isYellowBeige(h) ? oklch(0.955, 0.012, h + 170) : oklch(0.95, 0.035, h);
  const mistHue = isYellowBeige(h + 45) ? h + 205 : h + 45;
  const field60 = isYellowBeige(h + 180) ? oklch(0.88, 0.165, h + 180) : oklch(0.87, 0.155, h + 180);
  const list = [
    { id: 'day', name: '晨光', c60: day60, c30: oklch(0.3, clamp(c, 0.09, 0.15), h), c10: oklch(0.72, 0.19, h + 165) },
    { id: 'field', name: '色场', c60: field60, c30: oklch(0.38, 0.18, h), c10: oklch(0.66, 0.23, h + 95) },
    { id: 'night', name: '夜场', c60: oklch(0.18, 0.03, h), c30: oklch(0.5, 0.24, h), c10: oklch(0.9, 0.2, sparkHue(h, 0.9)) },
    { id: 'spot', name: '白场', c60: oklch(0.975, 0.006, h), c30: oklch(0.21, 0.02, h), c10: oklch(clamp(seed.l, 0.54, 0.68), Math.max(seed.c, 0.18), h) },
    { id: 'mist', name: '雾色', c60: oklch(0.92, 0.05, mistHue), c30: oklch(0.33, 0.12, h + 20), c10: oklch(0.71, 0.18, h + 190) },
    { id: 'deep', name: '深底', c60: oklch(0.3, 0.13, h), c30: oklch(0.9, 0.045, isYellowBeige(h) ? h + 180 : h), c10: oklch(0.76, 0.17, h + 160) },
  ];
  return list.map((p) => ({ ...p, lift: lift(p) }));
}

/** Swap 60 ground and 30 mass polarity honestly without mutating c10. */
export function swapPolarity({ c60, c30, c10 }) {
  return { c60: c30, c30: c60, c10 };
}

/** Mix `fg` toward `bg` by `t`, backing off toward `fg` if small-text contrast falls below `min`. */
function safeMuted(fg, bg, t, min = 4.5) {
  let k = t;
  let col = mix(fg, bg, k);
  while (k > 0.04 && contrast(col, bg) < min) {
    k = Math.max(0, k - 0.06);
    col = mix(fg, bg, k);
  }
  return col;
}

/** Semantic inks for every field + article paper. Nothing here dims c10. */
export function tokens({ c60, c30, c10 }) {
  const g = hexToOklch(c60), m = hexToOklch(c30);
  const dark60 = g.l < 0.6;
  const on60 = inkOn(c60, [c30]);
  const on30 = inkOn(c30, [c60]);
  const on10 = inkOn(c10, [c30, c60]);
  const yellowZone = isYellowBeige(g.h); // avoid cream / old-newspaper paper
  const paper = dark60
    ? oklch(0.978, yellowZone ? 0.004 : 0.01, g.h)
    : (yellowZone ? oklch(0.985, 0, g.h) : oklch(Math.max(g.l, 0.974), Math.min(g.c * 0.42, 0.028), g.h));
  const inkHue = m.c >= 0.03 ? m.h : g.h;
  const body = oklch(0.24, Math.min(m.c, 0.032), inkHue);
  const deep = inkOn(paper, [c30, dark60 ? c60 : null, oklch(0.3, Math.max(m.c, g.c, 0.08), inkHue)], 4.5);
  return {
    c60, c30, c10, on60, on30, on10, dark60,
    muted60: safeMuted(on60, c60, 0.34, 4.5),
    rule60: mix(on60, c60, 0.78),
    muted30: safeMuted(on30, c30, 0.28, 4.5),
    // the spark may be used as text only when it truly reads at display size
    sparkAsText: contrast(c10, c60) >= 3,
    sparkOn30: contrast(c10, c30) >= 3,
    paper, body,
    deep,
    bodyMuted: safeMuted(body, paper, 0.4, 4.6),
    rulePaper: mix(body, paper, 0.85),
    tintPaper: mix(c60, paper, dark60 ? 0.88 : (yellowZone ? 0.66 : 0.44)),
  };
}
