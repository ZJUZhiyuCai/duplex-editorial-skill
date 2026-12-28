/**
 * Duplex · Motif engine
 *
 * One parametric geometric motif per brand kit, re-cropped per medium:
 *   poster  → full-bleed corner composition (tamed to ~30% corner footprint so body/meta zones stay crisp)
 *   banner  → centred emblem inside the 1:1 forward-safe square (with clean inscribed reading field)
 *   article → wide strip whose shapes carve upward in reading-paper colour
 *
 * Every call returns the visible SVG plus two masks (solid 30 shapes / solid 10 shapes) so display
 * typography layered on top flips its ink cleanly right along the colour-field edge.
 */

export const GRAMMARS = [
  { id: 'arc', name: '圆弧', hint: '圆润轮廓 · 学院 / 理性' },
  { id: 'slant', name: '斜切', hint: '锐角轮廓 · 速度 / 夜场' },
  { id: 'bands', name: '条带', hint: '块面轮廓 · 活力 / 运动' },
  { id: 'truchet', name: '弧格', hint: '复合轮廓 · 文学 / 展览' },
  { id: 'prism', name: '棱切', hint: '折面轮廓 · 建筑 / 先锋' },
  { id: 'grid', name: '矩阵', hint: '结构模块 · 峰会 / 系统' },
];

function rng(seed = 7) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n) => Math.round(n * 10) / 10;

/* ---------------- corner compositions (canonical: bottom-right) ---------------- */

function arcCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const R = Math.sqrt(((wide ? 0.84 : 1.04) * W * H) / Math.PI);
  const cx = W * 0.99, cy = H * 1.02;
  const out = [{ k: '30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}"/>` }];
  for (let i = 1; i <= 2; i++) {
    out.push({ k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R + i * S * 0.028)}" fill="none" stroke-width="${f(S * 0.0032)}"/>` });
  }
  // Keep satellite spark away from top headline zone on wide banners
  const deg = wide ? (196 + r() * 20) : (208 + r() * 26);
  const a = (deg * Math.PI) / 180;
  const sr = S * (wide ? 0.075 : 0.082);
  out.push({ k: '10', d: `<circle cx="${f(cx + R * Math.cos(a))}" cy="${f(cy + R * Math.sin(a))}" r="${f(sr)}"/>` });
  return out;
}

function band(px, py, theta, len, width, offset = 0) {
  const dx = Math.cos(theta), dy = Math.sin(theta);
  const nx = -dy, ny = dx;
  const cx = px + nx * offset, cy = py + ny * offset;
  const pts = [
    [cx - dx * len - nx * width / 2, cy - dy * len - ny * width / 2],
    [cx + dx * len - nx * width / 2, cy + dy * len - ny * width / 2],
    [cx + dx * len + nx * width / 2, cy + dy * len + ny * width / 2],
    [cx - dx * len + nx * width / 2, cy - dy * len + ny * width / 2],
  ];
  return `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`;
}

function slantCorner(W, H, r) {
  const diag = Math.hypot(W, H);
  const theta = (-(26 + r() * 5) * Math.PI) / 180;
  const b = (0.28 * W * H) / diag;
  const px = W * 0.79, py = H * 0.79;
  const out = [{ k: '30', d: band(px, py, theta, diag * 1.5, b) }];
  // Spark hugs the outer edge of the 30 band so it never slashes into opposite-side numerals
  out.push({ k: '10', d: band(px, py, theta, diag * 1.5, b * 0.14, -(b / 2 + b * 0.09)) });
  for (let i = 1; i <= 2; i++) {
    out.push({ k: 'l30', d: band(px, py, theta, diag * 1.5, Math.max(1, b * 0.011), b / 2 + i * b * 0.075) });
  }
  return out;
}

function pill(x, y, w, h) {
  const rr = h / 2;
  return `<path d="M${f(x + rr)},${f(y)} H${f(x + w)} V${f(y + h)} H${f(x + rr)} A${f(rr)},${f(rr)} 0 0 1 ${f(x + rr)},${f(y)} Z"/>`;
}

function bandsCorner(W, H, r) {
  const wide = W / H > 1.5;
  const n = wide ? 5 : 6;
  const bh = H * (wide ? 0.068 : 0.045);
  const gap = bh * 0.44;
  const spark = 1 + Math.floor(r() * Math.max(1, n - 3));
  const maxFrac = wide ? 0.50 : 0.54;
  const stepFrac = wide ? 0.06 : 0.055;
  const out = [];
  for (let i = 0; i < n; i++) {
    const y = H - H * 0.045 - (i + 1) * bh - i * gap;
    const len = W * (maxFrac - i * stepFrac - r() * 0.025);
    out.push({ k: i === spark ? '10' : '30', d: pill(W - len, y, len + 2, bh) });
  }
  return out;
}

function quarter(x, y, cs, corner) {
  const pts = [[x, y], [x + cs, y], [x + cs, y + cs], [x, y + cs]];
  const [cx, cy] = pts[corner];
  const a = pts[(corner + 1) % 4], b = pts[(corner + 3) % 4];
  return `<path d="M${f(cx)},${f(cy)} L${f(b[0])},${f(b[1])} A${f(cs)},${f(cs)} 0 0 0 ${f(a[0])},${f(a[1])} Z"/>`;
}

function truchetCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const cs = S / (wide ? 3.2 : 4.1);
  const cols = Math.ceil((W * (wide ? 0.46 : 0.54)) / cs);
  const rows = Math.ceil((H * (wide ? 0.48 : 0.44)) / cs);
  const maxSum = Math.min(cols, rows) + (wide ? 0.1 : 0.25);
  const cells = [];
  for (let c = 0; c < cols; c++) {
    for (let rr = 0; rr < rows; rr++) {
      if (c + rr > maxSum) continue;
      cells.push([W - (c + 1) * cs, H - (rr + 1) * cs]);
    }
  }
  // Place spark deep in the corner cluster (away from headline edge)
  const spark = Math.min(cells.length - 1, Math.max(0, Math.floor(cells.length * (0.2 + r() * 0.25))));
  return cells.map(([x, y], i) => ({ k: i === spark ? '10' : '30', d: quarter(x, y, cs, Math.floor(r() * 4)) }));
}

function prismCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const shift = (r() - 0.5) * 0.04;
  const apexX = W * ((wide ? 0.56 : 0.48) + shift);
  const apexY = H * ((wide ? 0.46 : 0.54) - shift);
  const topY = H * (wide ? 0.24 : 0.34);
  const botX = W * (wide ? 0.44 : 0.32);
  const out = [
    { k: '30', d: `<polygon points="${f(W)},${f(H)} ${f(W)},${f(topY)} ${f(apexX)},${f(apexY)} ${f(botX)},${f(H)}"/>` },
  ];
  for (let i = 1; i <= 2; i++) {
    const d = i * S * 0.026;
    out.push({
      k: 'l30',
      d: `<polyline points="${f(W)},${f(topY - d)} ${f(apexX - d * 0.85)},${f(apexY - d * 0.85)} ${f(botX - d)},${f(H)}" fill="none" stroke-width="${f(S * 0.0032)}"/>`,
    });
  }
  // Crisp spark triangle nested cleanly along the lower-right facet (never stabbing into display type)
  const tri = S * 0.115;
  const sx = apexX + (W - apexX) * 0.32;
  const sy = apexY + (H - apexY) * 0.28;
  out.push({
    k: '10',
    d: `<polygon points="${f(sx)},${f(sy - tri * 0.65)} ${f(sx + tri * 0.72)},${f(sy + tri * 0.45)} ${f(sx - tri * 0.52)},${f(sy + tri * 0.45)}"/>`,
  });
  return out;
}

function gridCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const w1 = W * ((wide ? 0.44 : 0.52) + r() * 0.05);
  const h1 = H * ((wide ? 0.38 : 0.32) + r() * 0.04);
  const w2 = W * ((wide ? 0.26 : 0.30) + r() * 0.04);
  const h2 = H * ((wide ? 0.58 : 0.48) + r() * 0.05);
  const gap = S * 0.022;
  const x1 = W - w1, y1 = H - h1;
  const x2 = W - w2, y2 = H - h2;
  const sq = S * 0.125;
  return [
    { k: '30', d: `<rect x="${f(x1)}" y="${f(y1)}" width="${f(w1 + 2)}" height="${f(h1 + 2)}"/>` },
    { k: '30', d: `<rect x="${f(x2)}" y="${f(y2)}" width="${f(w2 + 2)}" height="${f(h2 + 2)}"/>` },
    { k: 'l30', d: `<line x1="${f(x1)}" y1="${f(y2 - S * 0.08)}" x2="${f(x1)}" y2="${f(H)}" stroke-width="${f(S * 0.003)}"/>` },
    { k: 'l30', d: `<line x1="${f(x1 - S * 0.08)}" y1="${f(y1)}" x2="${f(W)}" y2="${f(y1)}" stroke-width="${f(S * 0.003)}"/>` },
    { k: '10', d: `<rect x="${f(x2 - sq - gap)}" y="${f(y1 - sq - gap)}" width="${f(sq)}" height="${f(sq)}"/>` },
  ];
}

/* ---------------- centred emblems (for the 1:1 forward-safe square & centre layouts) ---------------- */

function arcEmblem(x, y, s, r) {
  const cx = x + s * 0.5, cy = y + s * 0.5;
  // Place 10% satellite orbiting on the outer hairline ring so the inner disc stays 100% pure for centre type
  const a = ((-56 + r() * 18) * Math.PI) / 180;
  return [
    { k: '30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.35)}"/>` },
    { k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.43)}" fill="none" stroke-width="${f(s * 0.0045)}"/>` },
    { k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.47)}" fill="none" stroke-width="${f(s * 0.0035)}"/>` },
    { k: '10', d: `<circle cx="${f(cx + s * 0.42 * Math.cos(a))}" cy="${f(cy + s * 0.42 * Math.sin(a))}" r="${f(s * 0.078)}"/>` },
  ];
}

function slantEmblem(x, y, s, r) {
  const theta = (-(26 + r() * 6) * Math.PI) / 180;
  const b = s * 0.36, px = x + s / 2, py = y + s / 2;
  const out = [{ k: '30', d: band(px, py, theta, s, b) }];
  out.push({ k: '10', d: band(px, py, theta, s, b * 0.14, -(b / 2 + b * 0.14 + b * 0.07)) });
  for (let i = 1; i <= 2; i++) out.push({ k: 'l30', d: band(px, py, theta, s, Math.max(1, s * 0.0035), b / 2 + i * b * 0.1) });
  return out;
}

function bandsEmblem(x, y, s, r) {
  const mainH = s * 0.38, mainW = s * 0.88;
  const subH = s * 0.092, gap = s * 0.055;
  const cy = y + s * 0.5;
  const sparkTop = r() > 0.5;
  const topW = s * 0.54, botW = s * 0.60;
  const sparkW = s * 0.34;
  return [
    { k: sparkTop ? '10' : '30', d: `<rect x="${f(x + (s - (sparkTop ? sparkW : topW)) / 2 + (sparkTop ? s * 0.12 : 0))}" y="${f(cy - mainH / 2 - gap - subH)}" width="${f(sparkTop ? sparkW : topW)}" height="${f(subH)}" rx="${f(subH / 2)}"/>` },
    { k: '30', d: `<rect x="${f(x + (s - mainW) / 2)}" y="${f(cy - mainH / 2)}" width="${f(mainW)}" height="${f(mainH)}" rx="${f(mainH / 2)}"/>` },
    { k: sparkTop ? '30' : '10', d: `<rect x="${f(x + (s - (sparkTop ? botW : sparkW)) / 2 + (sparkTop ? 0 : -s * 0.12))}" y="${f(cy + mainH / 2 + gap)}" width="${f(sparkTop ? botW : sparkW)}" height="${f(subH)}" rx="${f(subH / 2)}"/>` },
  ];
}

/**
 * Architectural 2×2 Bauhaus lotus-arch emblem for `truchet`:
 * All 4 inward-facing quarter-discs meet cleanly to form ONE unified solid central silhouette (zero
 * crosshair gaps under centred Banner text!) with a crisp orbiting corner spark.
 */
function truchetEmblem(x, y, s, r) {
  const cs = s * 0.38;
  const ox = x + (s - cs * 2) / 2, oy = y + (s - cs * 2) / 2;
  // Inward corners [2, 3, 1, 0] form a monumental solid circular/petal core surrounded by architectural corners
  const pat = [2, 3, 1, 0];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const cx = ox + (i % 2) * cs, cy = oy + Math.floor(i / 2) * cs;
    out.push({ k: '30', d: quarter(cx, cy, cs, pat[i]) });
  }
  out.push({ k: 'l30', d: `<rect x="${f(ox - s * 0.04)}" y="${f(oy - s * 0.04)}" width="${f(cs * 2 + s * 0.08)}" height="${f(cs * 2 + s * 0.08)}" fill="none" stroke-width="${f(s * 0.004)}"/>` });
  // Single crisp quarter-disc spark tucked into one outer corner of the architectural frame
  const cornerIdx = r() > 0.5 ? 1 : 2;
  const sx = cornerIdx === 1 ? ox + cs * 1.44 : ox + cs * 0.08;
  const sy = cornerIdx === 1 ? oy + cs * 0.04 : oy + cs * 1.44;
  out.push({ k: '10', d: quarter(sx, sy, cs * 0.52, cornerIdx === 1 ? 1 : 3) });
  return out;
}

function prismEmblem(x, y, s, r) {
  const cx = x + s * 0.5, cy = y + s * 0.5;
  const rx = s * 0.45, ry = s * 0.41;
  const tilt = (r() - 0.5) * s * 0.03;
  return [
    { k: '30', d: `<polygon points="${f(cx + tilt)},${f(cy - ry)} ${f(cx + rx)},${f(cy + tilt * 0.4)} ${f(cx - tilt)},${f(cy + ry)} ${f(cx - rx)},${f(cy - tilt * 0.4)}"/>` },
    { k: 'l30', d: `<polygon points="${f(cx + tilt)},${f(cy - ry * 1.15)} ${f(cx + rx * 1.13)},${f(cy + tilt * 0.4)} ${f(cx - tilt)},${f(cy + ry * 1.15)} ${f(cx - rx * 1.13)},${f(cy - tilt * 0.4)}" fill="none" stroke-width="${f(s * 0.004)}"/>` },
    { k: '10', d: `<polygon points="${f(cx + rx * 0.62)},${f(cy - ry * 0.98)} ${f(cx + rx * 1.06)},${f(cy - ry * 0.52)} ${f(cx + rx * 0.56)},${f(cy - ry * 0.48)}"/>` },
  ];
}

function gridEmblem(x, y, s, r) {
  const ox = x + s * 0.14, oy = y + s * 0.17;
  const bw = s * 0.68, bh = s * 0.64;
  const sq = s * 0.18;
  const flip = r() > 0.5;
  const sx = flip ? ox + bw - sq * 0.5 : ox - sq * 0.5;
  const sy = flip ? oy - sq * 0.5 : oy + bh - sq * 0.5;
  return [
    { k: '30', d: `<rect x="${f(ox)}" y="${f(oy)}" width="${f(bw)}" height="${f(bh)}"/>` },
    { k: 'l30', d: `<line x1="${f(x + s * 0.06)}" y1="${f(oy + bh * 0.5)}" x2="${f(x + s * 0.94)}" y2="${f(oy + bh * 0.5)}" stroke-width="${f(s * 0.0038)}"/>` },
    { k: 'l30', d: `<line x1="${f(ox + bw * 0.5)}" y1="${f(y + s * 0.06)}" x2="${f(ox + bw * 0.5)}" y2="${f(y + s * 0.94)}" stroke-width="${f(s * 0.0038)}"/>` },
    { k: '10', d: `<rect x="${f(sx)}" y="${f(sy)}" width="${f(sq)}" height="${f(sq)}"/>` },
  ];
}

const CORNER = {
  arc: arcCorner,
  slant: slantCorner,
  bands: bandsCorner,
  truchet: truchetCorner,
  prism: prismCorner,
  grid: gridCorner,
};

const EMBLEM = {
  arc: arcEmblem,
  slant: slantEmblem,
  bands: bandsEmblem,
  truchet: truchetEmblem,
  prism: prismEmblem,
  grid: gridEmblem,
};

const FLIP = {
  br: '',
  bl: (W) => `translate(${W} 0) scale(-1 1)`,
  tr: (W, H) => `translate(0 ${H}) scale(1 -1)`,
  tl: (W, H) => `translate(${W} ${H}) scale(-1 -1)`,
};

/**
 * @returns {{ svg: string, mask30: string, mask10: string }} full SVG documents
 */
export function motif({ grammar = 'arc', w, h, c30, c10, anchor = 'br', box = null, seed = 7 }) {
  const r = rng(seed);
  let shapes;
  let transform = '';
  if (anchor === 'center') {
    const b = box || { x: (w - Math.min(w, h)) / 2, y: (h - Math.min(w, h)) / 2, s: Math.min(w, h) };
    shapes = (EMBLEM[grammar] || arcEmblem)(b.x, b.y, b.s, r);
  } else {
    shapes = (CORNER[grammar] || arcCorner)(w, h, r);
    const t = FLIP[anchor];
    transform = typeof t === 'function' ? t(w, h) : '';
  }
  const doc = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none"><g${transform ? ` transform="${transform}"` : ''}>${inner}</g></svg>`;
  const paint = (s) => {
    if (s.k === '30') return s.d.replace(/^<(\w+)/, `<$1 fill="${c30}"`);
    if (s.k === '10') return s.d.replace(/^<(\w+)/, `<$1 fill="${c10}"`);
    // Subtle hairline opacity prevents structural echoes from slashing across typography
    return s.d.replace(/^<(\w+)/, `<$1 stroke="${c30}" stroke-opacity="0.28"`);
  };
  const only = (k) => shapes.filter((s) => s.k === k).map((s) => s.d.replace(/^<(\w+)/, '<$1 fill="#fff"')).join('');
  return {
    svg: doc(shapes.map(paint).join('')),
    mask30: doc(only('30')),
    mask10: doc(only('10')),
  };
}

export const svgUrl = (svg) => `url('data:image/svg+xml;utf8,${encodeURIComponent(svg).replace(/'/g, '%27')}')`;
export const svgSrc = (svg) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

/* ---------------- Logo analysis & rasterisation helpers ---------------- */

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('图片读取失败'));
    img.src = src;
  });
}

/**
 * Reads any logo (transparent PNG / SVG / JPG on white) and returns:
 *   seedHex   dominant chromatic colour (null for monochrome logos)
 *   grammar   recommended motif grammar from contour orientation statistics
 *   maskUrl   PNG data URL whose alpha = logo silhouette (preserving interior white cutouts!)
 */
export async function analyzeLogo(src) {
  const img = await loadImage(src);
  const maxW = 640;
  const k = Math.min(1, maxW / img.naturalWidth);
  const W = Math.max(1, Math.round(img.naturalWidth * k)), H = Math.max(1, Math.round(img.naturalHeight * k));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const im = ctx.getImageData(0, 0, W, H);
  const d = im.data;
  const px = (x, y) => (y * W + x) * 4;
  const corners = [px(1, 1), px(W - 2, 1), px(1, H - 2), px(W - 2, H - 2)];
  const transparent = corners.some((i) => d[i + 3] < 30);
  const bg = [0, 1, 2].map((c) => corners.reduce((s, i) => s + d[i + c], 0) / 4);

  // Two-pass check when transparent: if logo has dark/chromatic ink (>25% of opaque pixels),
  // knock out opaque near-white interior cutouts (like ZJUAI's white A-arch & 灯塔读书会's white doorway)
  let darkPx = 0, opaquePx = 0;
  if (transparent) {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 128) {
        opaquePx++;
        const l = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        if (l < 0.78) darkPx++;
      }
    }
  }
  const knockoutWhite = transparent && opaquePx > 0 && (darkPx / opaquePx) > 0.25;

  const alpha = new Float32Array(W * H);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (transparent) {
      let a = d[i + 3] / 255;
      if (knockoutWhite && a > 0.05) {
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const lumPx = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (sat < 0.14 && lumPx > 0.80) {
          a *= Math.max(0, Math.min(1, (0.93 - lumPx) / 0.13));
        }
      }
      alpha[p] = a;
    } else {
      const dist = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
      alpha[p] = Math.min(1, Math.max(0, (dist - 18) / 60));
    }
  }

  const mk = ctx.createImageData(W, H);
  let filled = 0, lum = 0;
  const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    mk.data[i] = 0; mk.data[i + 1] = 0; mk.data[i + 2] = 0;
    mk.data[i + 3] = Math.round(alpha[p] * 255);
    if (alpha[p] > 0.5) {
      filled++;
      const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
      lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx - mn;
      if (sat > 0.18) {
        let hh;
        if (mx === r) hh = ((g - b) / sat) % 6; else if (mx === g) hh = (b - r) / sat + 2; else hh = (r - g) / sat + 4;
        hh = (hh * 60 + 360) % 360;
        const bin = bins[Math.floor(hh / 30) % 12];
        bin.w += sat; bin.r += r * sat; bin.g += g * sat; bin.b += b * sat;
      }
    }
  }
  ctx.putImageData(mk, 0, 0);
  const maskUrl = cv.toDataURL('image/png');
  bins.sort((a, b) => b.w - a.w);
  const top = bins[0];
  const seedHex = top.w > filled * 0.04
    ? '#' + [top.r, top.g, top.b].map((v) => Math.round((v / top.w) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
    : null;

  // Contour orientation statistics on emblem region (left square for horizontal lockups)
  const RX = W / H > 2.0 ? Math.min(W, Math.round(H * 1.15)) : W;
  const step = Math.max(1, Math.floor(RX / 140));
  const hist = new Float32Array(18);
  let oblique = 0, horiz = 0, vert = 0, total = 0;
  for (let y = step; y < H - step; y += step) {
    for (let x = step; x < RX - step; x += step) {
      const a = (xx, yy) => alpha[yy * W + xx];
      const gx = a(x + step, y - step) + 2 * a(x + step, y) + a(x + step, y + step) - a(x - step, y - step) - 2 * a(x - step, y) - a(x - step, y + step);
      const gy = a(x - step, y + step) + 2 * a(x, y + step) + a(x + step, y + step) - a(x - step, y - step) - 2 * a(x, y - step) - a(x + step, y - step);
      const mag = Math.hypot(gx, gy);
      if (mag < 0.4) continue;
      const ang = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180;
      hist[Math.floor(ang / 10) % 18] += mag;
      total += mag;
      const mVertEdge = Math.min(ang, 180 - ang);
      const mHorizEdge = Math.abs(ang - 90);
      if (mHorizEdge < 14) horiz += mag;
      else if (mVertEdge < 14) vert += mag;
      else oblique += mag; // covers steep 68° slashes, 60° prisms & 45° diagonals
    }
  }
  let entropy = 0;
  for (const v of hist) if (v > 0) { const p = v / total; entropy -= p * Math.log(p); }
  entropy = total ? entropy / Math.log(18) : 0;
  const obliqueFrac = total ? oblique / total : 0;
  const horizFrac = total ? horiz / total : 0;
  const vertFrac = total ? vert / total : 0;
  const hvFrac = horizFrac + vertFrac;
  const fill = filled / (W * H);

  // Measure asymmetry between left-leaning and right-leaning oblique edges (slashes vs symmetric triangles)
  let obPos = 0, obNeg = 0;
  for (let b = 2; b <= 7; b++) obPos += hist[b];
  for (let b = 11; b <= 16; b++) obNeg += hist[b];
  const obSkew = (obPos + obNeg) > 0 ? Math.abs(obPos - obNeg) / (obPos + obNeg) : 0;

  let grammar = 'truchet';
  if (entropy > 0.86) grammar = 'arc';
  else if (obliqueFrac > 0.46 && obSkew > 0.42) grammar = 'slant';
  else if (obliqueFrac > 0.42 && obSkew <= 0.42) grammar = 'prism';
  else if (hvFrac > 0.56) grammar = horizFrac > vertFrac * 1.22 ? 'bands' : 'grid';
  else if (fill > 0.42) grammar = 'bands';

  return {
    seedHex, grammar, maskUrl, aspect: W / H,
    isLight: filled ? lum / filled > 0.72 : false,
    metrics: { obliqueFrac: +obliqueFrac.toFixed(2), hvFrac: +hvFrac.toFixed(2), roundness: +entropy.toFixed(2), fill: +fill.toFixed(2) },
  };
}

/** Rasterises the logo silhouette in a single ink (for WeChat inline export, where CSS masks are unavailable). */
export async function tintLogo(maskUrl, color, height = 64) {
  const img = await loadImage(maskUrl);
  const w = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * height * 2));
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = height * 2;
  const ctx = cv.getContext('2d');
  ctx.drawImage(img, 0, 0, w, height * 2);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, height * 2);
  return cv.toDataURL('image/png');
}

/** Rasterises any SVG string into a crisp 2× PNG data URL (required for mp.weixin.qq.com compatibility). */
export async function rasterizeSvgToPng(svg, width, height, bgColor = null) {
  const img = await loadImage(svgSrc(svg));
  const cv = document.createElement('canvas');
  cv.width = width; cv.height = height;
  const ctx = cv.getContext('2d');
  if (bgColor) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(img, 0, 0, width, height);
  return cv.toDataURL('image/png');
}
