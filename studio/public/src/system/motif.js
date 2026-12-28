/**
 * Duplex · Parametric Geometric Motif Engine (v2.2 — Museum-Grade Swiss / Bauhaus Edition)
 *
 * Six distinct sculptural geometric grammars, each carefully proportioned for:
 *   poster  → full-bleed corner composition (~26–32% solid mass + interlocking negative-space cuts)
 *   banner  → centred architectural emblem inside the 1:1 forward-safe square
 *   article → clean opening motif strip
 *
 * Every call returns `{ svg, mask30, mask10 }` so display typography layered on top flips
 * its ink crisply right along every 30% and 10% colour-field edge.
 */

export const GRAMMARS = [
  { id: 'arc', name: '环弧', hint: '轨道环弧 · 学院 / 理性' },
  { id: 'slant', name: '锋切', hint: '阶梯锋刃 · 速度 / 夜场' },
  { id: 'bands', name: '叠廊', hint: '建筑叠廊 · 活力 / 招新' },
  { id: 'truchet', name: '弧格', hint: '包豪斯弧格 · 文学 / 展览' },
  { id: 'prism', name: '晶面', hint: '折面棱镜 · 建筑 / 先锋' },
  { id: 'grid', name: '经纬', hint: '瑞士经纬 · 峰会 / 系统' },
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

function quarter(x, y, cs, corner) {
  const pts = [[x, y], [x + cs, y], [x + cs, y + cs], [x, y + cs]];
  const [cx, cy] = pts[corner];
  const a = pts[(corner + 1) % 4], b = pts[(corner + 3) % 4];
  return `<path d="M${f(cx)},${f(cy)} L${f(b[0])},${f(b[1])} A${f(cs)},${f(cs)} 0 0 0 ${f(a[0])},${f(a[1])} Z"/>`;
}

/** Annular ring sector between angles a0..a1 (radians) and radii rIn..rOut. */
function arcSector(cx, cy, rIn, rOut, a0, a1) {
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  const x0 = cx + rOut * Math.cos(a0), y0 = cy + rOut * Math.sin(a0);
  const x1 = cx + rOut * Math.cos(a1), y1 = cy + rOut * Math.sin(a1);
  const x2 = cx + rIn * Math.cos(a1), y2 = cy + rIn * Math.sin(a1);
  const x3 = cx + rIn * Math.cos(a0), y3 = cy + rIn * Math.sin(a0);
  return `<path d="M${f(x0)},${f(y0)} A${f(rOut)},${f(rOut)} 0 ${large} 1 ${f(x1)},${f(y1)} L${f(x2)},${f(y2)} A${f(rIn)},${f(rIn)} 0 ${large} 0 ${f(x3)},${f(y3)} Z"/>`;
}

function crosshair(x, y, arm, sw) {
  return [
    { k: 'l30', d: `<line x1="${f(x - arm)}" y1="${f(y)}" x2="${f(x + arm)}" y2="${f(y)}" stroke-width="${f(sw)}"/>` },
    { k: 'l30', d: `<line x1="${f(x)}" y1="${f(y - arm)}" x2="${f(x)}" y2="${f(y + arm)}" stroke-width="${f(sw)}"/>` },
  ];
}

/* ---------------- corner compositions (canonical: bottom-right) ---------------- */

/** 01 · 环弧 (Orbital Eclipse): primary quarter-disc + stepped orbital crescent band + precision hairlines + orbiting spark */
function arcCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const R = Math.sqrt(((wide ? 0.72 : 0.88) * W * H) / Math.PI);
  const cx = W * 1.0, cy = H * 1.02;
  const gap = S * 0.022;
  const bandW = S * (wide ? 0.068 : 0.072);
  const rIn = R + gap;
  const rOut = rIn + bandW;
  const aStart = (182 * Math.PI) / 180;
  const aMid = ((226 + r() * 14) * Math.PI) / 180;
  const out = [
    { k: '30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(R)}"/>` },
    { k: '30', d: arcSector(cx, cy, rIn, rOut, aStart, aMid) },
  ];
  for (let i = 1; i <= 2; i++) {
    out.push({ k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(rOut + i * S * 0.032)}" fill="none" stroke-width="${f(S * 0.0032)}"/>` });
  }
  // Radial precision tick
  const tickA = (242 * Math.PI) / 180;
  out.push({
    k: 'l30',
    d: `<line x1="${f(cx + (rOut + S * 0.01) * Math.cos(tickA))}" y1="${f(cy + (rOut + S * 0.01) * Math.sin(tickA))}" x2="${f(cx + (rOut + S * 0.11) * Math.cos(tickA))}" y2="${f(cy + (rOut + S * 0.11) * Math.sin(tickA))}" stroke-width="${f(S * 0.0032)}"/>`,
  });
  // Orbiting 10% planetary spark seated cleanly past the crescent notch
  const sDeg = wide ? (204 + r() * 16) : (234 + r() * 18);
  const sa = (sDeg * Math.PI) / 180;
  const sr = S * (wide ? 0.072 : 0.078);
  const orbitR = rIn + bandW * 0.55;
  out.push({ k: '10', d: `<circle cx="${f(cx + orbitR * Math.cos(sa))}" cy="${f(cy + orbitR * Math.sin(sa))}" r="${f(sr)}"/>` });
  return out;
}

/** 02 · 锋切 (Stepped Kinetic Blades): multi-tier staggered Constructivist blades with crisp air-slits + locked spark wedge */
function slantCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const diag = Math.hypot(W, H);
  const theta = (-(27 + r() * 6) * Math.PI) / 180;
  const dx = Math.cos(theta), dy = Math.sin(theta);
  const nx = -dy, ny = dx;

  // Primary heavy blade anchored bottom-right + stepped secondary blade separated by a crisp air-slit
  const bMain = (wide ? 0.25 : 0.22) * W * H / diag;
  const bSub = bMain * 0.44;
  const slit = Math.max(6, S * 0.026);
  const px = W * (wide ? 0.82 : 0.80);
  const py = H * (wide ? 0.84 : 0.82);

  // Sculpted stepped blade polygon (terminated cleanly instead of raw infinite edge)
  const makeBlade = (offset, width, lenNeg, lenPos) => {
    const cx = px + nx * offset, cy = py + ny * offset;
    const pts = [
      [cx - dx * lenNeg - nx * width / 2, cy - dy * lenNeg - ny * width / 2],
      [cx + dx * lenPos - nx * width / 2, cy + dy * lenPos - ny * width / 2],
      [cx + dx * lenPos + nx * width / 2, cy + dy * lenPos + ny * width / 2],
      [cx - dx * lenNeg + nx * width / 2, cy - dy * lenNeg + ny * width / 2],
    ];
    return `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`;
  };

  const offSub = -(bMain / 2 + slit + bSub / 2);
  const offSpark = -(bMain / 2 + slit + bSub + slit * 0.85 + bSub * 0.36);

  const out = [
    { k: '30', d: makeBlade(0, bMain, diag * 0.65, diag * 0.9) },
    { k: '30', d: makeBlade(offSub, bSub, diag * 0.36, diag * 0.85) },
    // Crisp 10% kinetic parallelogram locked cleanly into the step notch
    { k: '10', d: makeBlade(offSpark, bSub * 0.72, diag * 0.14, diag * 0.16) },
  ];

  // Precision parallel architectural guide rails
  for (let i = 1; i <= 2; i++) {
    out.push({
      k: 'l30',
      d: band(px, py, theta, diag * 1.4, Math.max(1.1, S * 0.003), offSub - bSub / 2 - slit * (1.2 + i * 1.35)),
    });
  }
  return out;
}

/** 03 · 叠廊 (Bauhaus Terraced Arches): sculptural golden-ratio architectural ribbons with quarter-round vaults & keystone spark */
function bandsCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const baseW = W * (wide ? 0.48 : 0.56);
  const h1 = H * (wide ? 0.15 : 0.115);
  const h2 = h1 * 0.82;
  const h3 = h1 * 0.66;
  const gap = Math.max(6, S * 0.022);
  const y1 = H - h1;
  const y2 = y1 - gap - h2;
  const y3 = y2 - gap - h3;
  const w1 = baseW;
  const w2 = baseW * (0.78 + r() * 0.05);
  const w3 = baseW * (0.52 + r() * 0.05);

  // Architectural single-corner quarter-vault ribbon (flat base, sculptural top-left arc!)
  const archBar = (x, y, w, h, rad) => {
    const rr = Math.min(rad, h, w * 0.5);
    return `<path d="M${f(x)},${f(y + rr)} A${f(rr)},${f(rr)} 0 0 1 ${f(x + rr)},${f(y)} H${f(x + w + 2)} V${f(y + h + 2)} H${f(x)} Z"/>`;
  };

  const out = [
    { k: '30', d: archBar(W - w1, y1, w1, h1, h1 * 0.88) },
    { k: '30', d: archBar(W - w2, y2, w2, h2, h2 * 0.88) },
    { k: '30', d: archBar(W - w3, y3, w3, h3, h3 * 0.88) },
  ];

  // Crisp architectural elevation hairlines extending leftward from terrace decks
  out.push({ k: 'l30', d: `<line x1="${f(W - w1 - S * 0.12)}" y1="${f(y1)}" x2="${f(W)}" y2="${f(y1)}" stroke-width="${f(S * 0.0032)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(W - w2 - S * 0.10)}" y1="${f(y2)}" x2="${f(W)}" y2="${f(y2)}" stroke-width="${f(S * 0.0032)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(W - w2)}" y1="${f(y3 - S * 0.06)}" x2="${f(W - w2)}" y2="${f(H)}" stroke-width="${f(S * 0.003)}"/>` });

  // Single 10% circular-arch keystone nested cleanly in the stepped pocket beside Tier 3
  const ks = h2 * 0.92;
  const kx = W - w3 - gap - ks;
  const ky = y2 - gap - ks;
  out.push({ k: '10', d: `<rect x="${f(kx)}" y="${f(ky)}" width="${f(ks)}" height="${f(ks)}" rx="${f(ks * 0.5)}"/>` });
  return out;
}

/** 04 · 弧格 (Bauhaus Truchet Modular Curves): crisp architectural quarter-circle tiles with subtle grid frame & jewel spark */
function truchetCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const cs = S / (wide ? 3.1 : 4.0);
  const cols = Math.ceil((W * (wide ? 0.46 : 0.54)) / cs);
  const rows = Math.ceil((H * (wide ? 0.50 : 0.44)) / cs);
  const maxSum = Math.min(cols, rows) + (wide ? 0.1 : 0.25);
  const cells = [];
  for (let c = 0; c < cols; c++) {
    for (let rr = 0; rr < rows; rr++) {
      if (c + rr > maxSum) continue;
      cells.push([W - (c + 1) * cs, H - (rr + 1) * cs, c, rr]);
    }
  }
  const spark = Math.min(cells.length - 1, Math.max(0, Math.floor(cells.length * (0.22 + r() * 0.24))));
  const out = [];
  // Subtle structural module guide lines
  for (let c = 1; c <= Math.min(cols, 3); c++) {
    const lx = W - c * cs;
    out.push({ k: 'l30', d: `<line x1="${f(lx)}" y1="${f(H - rows * cs * 0.85)}" x2="${f(lx)}" y2="${f(H)}" stroke-width="${f(S * 0.0028)}"/>` });
  }
  for (let rr = 1; rr <= Math.min(rows, 3); rr++) {
    const ly = H - rr * cs;
    out.push({ k: 'l30', d: `<line x1="${f(W - cols * cs * 0.85)}" y1="${f(ly)}" x2="${f(W)}" y2="${f(ly)}" stroke-width="${f(S * 0.0028)}"/>` });
  }
  cells.forEach(([x, y], i) => {
    out.push({ k: i === spark ? '10' : '30', d: quarter(x, y, cs, Math.floor(r() * 4)) });
  });
  return out;
}

/** 05 · 晶面 (Multi-Facet Constructivist Fold): twin interlocking angular facets + razor air-channel + axonometric rays + diamond keystone */
function prismCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const shift = (r() - 0.5) * 0.04;
  const split = Math.max(6, S * 0.024);

  const vX = W * ((wide ? 0.58 : 0.52) + shift);
  const vY = H * ((wide ? 0.44 : 0.56) - shift);
  const topY = H * (wide ? 0.14 : 0.30);
  const leftX = W * (wide ? 0.42 : 0.30);
  const midX = W * (wide ? 0.72 : 0.66);

  // Facet A (lower-right monumental prism) & Facet B (upper stepped shard separated by crisp diagonal light seam)
  const out = [
    { k: '30', d: `<polygon points="${f(W + 2)},${f(H + 2)} ${f(W + 2)},${f(vY + split)} ${f(midX + split)},${f(vY + split * 0.4)} ${f(leftX + split)},${f(H + 2)}"/>` },
    { k: '30', d: `<polygon points="${f(W + 2)},${f(topY)} ${f(W + 2)},${f(vY - split * 0.5)} ${f(vX)},${f(vY - split * 0.5)} ${f(midX)},${f(topY + (vY - topY) * 0.36)}"/>` },
  ];

  // Axonometric architectural projection lines extending outward
  const sw = S * 0.0032;
  out.push({ k: 'l30', d: `<polyline points="${f(W)},${f(topY - S * 0.055)} ${f(vX - S * 0.065)},${f(vY - S * 0.04)} ${f(leftX - S * 0.05)},${f(H)}" fill="none" stroke-width="${f(sw)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(vX - S * 0.12)}" y1="${f(vY - split * 0.5)}" x2="${f(W)}" y2="${f(vY - split * 0.5)}" stroke-width="${f(sw)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(midX)}" y1="${f(topY - S * 0.09)}" x2="${f(midX)}" y2="${f(H)}" stroke-width="${f(sw)}"/>` });

  // Sharp 10% diamond facet locked at the crease vertex
  const dR = S * (wide ? 0.088 : 0.092);
  const dx = vX - dR * 0.15;
  const dy = vY + dR * 0.15;
  out.push({
    k: '10',
    d: `<polygon points="${f(dx)},${f(dy - dR)} ${f(dx + dR * 0.85)},${f(dy)} ${f(dx)},${f(dy + dR)} ${f(dx - dR * 0.85)},${f(dy)}"/>`,
  });
  return out;
}

/** 06 · 经纬 (Vignelli Swiss Modular Matrix): asymmetric modular cluster + carved quarter-tile + crosshair registration ticks + keystone module */
function gridCorner(W, H, r) {
  const S = Math.min(W, H);
  const wide = W / H > 1.5;
  const cell = S * (wide ? 0.21 : 0.185);
  const gap = Math.max(4, S * 0.016);
  const step = cell + gap;

  const gx = (col) => W - (col + 1) * cell - col * gap;
  const gy = (row) => H - (row + 1) * cell - row * gap;

  // Swiss modernist asymmetric cluster: solid anchor block + L-bracket step + carved quarter-arc tile!
  const variant = r() > 0.5;
  const out = [
    // Solid 2×1 corner anchor
    { k: '30', d: `<rect x="${f(gx(1))}" y="${f(gy(0))}" width="${f(cell * 2 + gap + 2)}" height="${f(cell + 2)}"/>` },
    // Tall right vertical column module
    { k: '30', d: `<rect x="${f(gx(0))}" y="${f(gy(2))}" width="${f(cell + 2)}" height="${f(cell * 2 + gap)}"/>` },
    // Stepped mid-left sculpted quarter-circle tile (bridges Swiss grid + geometric warmth!)
    { k: '30', d: quarter(gx(2), gy(0), cell, 2) },
    // Mid architectural module
    { k: '30', d: variant ? quarter(gx(1), gy(1), cell, 1) : `<rect x="${f(gx(1))}" y="${f(gy(1))}" width="${f(cell)}" height="${f(cell)}"/>` },
  ];

  // Extended Swiss grid hairlines & micro registration crosshairs (+)
  const sw = S * 0.003;
  const leftLineX = gx(2);
  const topLineY = gy(2);
  out.push({ k: 'l30', d: `<line x1="${f(leftLineX)}" y1="${f(topLineY - cell * 0.45)}" x2="${f(leftLineX)}" y2="${f(H)}" stroke-width="${f(sw)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(gx(1))}" y1="${f(topLineY - cell * 0.25)}" x2="${f(gx(1))}" y2="${f(H)}" stroke-width="${f(sw)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(leftLineX - cell * 0.45)}" y1="${f(gy(1))}" x2="${f(W)}" y2="${f(gy(1))}" stroke-width="${f(sw)}"/>` });
  out.push({ k: 'l30', d: `<line x1="${f(leftLineX - cell * 0.25)}" y1="${f(topLineY)}" x2="${f(W)}" y2="${f(topLineY)}" stroke-width="${f(sw)}"/>` });
  out.push(...crosshair(leftLineX, topLineY, S * 0.022, sw * 1.2));
  out.push(...crosshair(gx(1), topLineY, S * 0.022, sw * 1.2));

  // Razor-sharp 10% keystone square snapping cleanly into cell (1, 2) or (2, 1)
  const spCol = variant ? 1 : 2;
  const spRow = variant ? 2 : 1;
  out.push({ k: '10', d: `<rect x="${f(gx(spCol))}" y="${f(gy(spRow))}" width="${f(cell * 0.72)}" height="${f(cell * 0.72)}"/>` });
  return out;
}

/* ---------------- centred emblems (for the 1:1 forward-safe square & centre layouts) ---------------- */

function arcEmblem(x, y, s, r) {
  const cx = x + s * 0.5, cy = y + s * 0.5;
  const a0 = ((-145 + r() * 20) * Math.PI) / 180;
  const a1 = a0 + (120 * Math.PI) / 180;
  const sa = ((-42 + r() * 20) * Math.PI) / 180;
  return [
    { k: '30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.33)}"/>` },
    { k: '30', d: arcSector(cx, cy, s * 0.365, s * 0.415, a0, a1) },
    { k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.45)}" fill="none" stroke-width="${f(s * 0.0042)}"/>` },
    { k: 'l30', d: `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(s * 0.485)}" fill="none" stroke-width="${f(s * 0.0032)}"/>` },
    { k: '10', d: `<circle cx="${f(cx + s * 0.425 * Math.cos(sa))}" cy="${f(cy + s * 0.425 * Math.sin(sa))}" r="${f(s * 0.072)}"/>` },
  ];
}

function slantEmblem(x, y, s, r) {
  const theta = (-(26 + r() * 6) * Math.PI) / 180;
  const b = s * 0.36, px = x + s / 2, py = y + s / 2;
  const sub = s * 0.085, slit = s * 0.032;
  return [
    { k: '30', d: band(px, py, theta, s * 0.48, b) },
    { k: '30', d: band(px, py, theta, s * 0.38, sub, b / 2 + slit + sub / 2) },
    { k: '10', d: band(px, py, theta, s * 0.24, sub * 0.95, -(b / 2 + slit + sub / 2)) },
    { k: 'l30', d: band(px, py, theta, s * 0.56, Math.max(1, s * 0.0038), -(b / 2 + slit * 2.5 + sub)) },
    { k: 'l30', d: band(px, py, theta, s * 0.56, Math.max(1, s * 0.0038), b / 2 + slit * 2.5 + sub) },
  ];
}

function bandsEmblem(x, y, s, r) {
  const mainH = s * 0.38, mainW = s * 0.84;
  const subH = s * 0.10, gap = s * 0.048;
  const cy = y + s * 0.5;
  const flip = r() > 0.5;
  const archW = s * 0.52;
  const dot = s * 0.11;
  return [
    { k: '30', d: `<rect x="${f(x + (s - archW) / 2 - (flip ? s * 0.08 : -s * 0.08))}" y="${f(cy - mainH / 2 - gap - subH)}" width="${f(archW)}" height="${f(subH)}" rx="${f(subH / 2)}"/>` },
    { k: '30', d: `<rect x="${f(x + (s - mainW) / 2)}" y="${f(cy - mainH / 2)}" width="${f(mainW)}" height="${f(mainH)}" rx="${f(mainH * 0.28)}"/>` },
    { k: '30', d: `<rect x="${f(x + (s - archW) / 2 + (flip ? s * 0.08 : -s * 0.08))}" y="${f(cy + mainH / 2 + gap)}" width="${f(archW)}" height="${f(subH)}" rx="${f(subH / 2)}"/>` },
    { k: 'l30', d: `<line x1="${f(x + s * 0.04)}" y1="${f(cy)}" x2="${f(x + s * 0.96)}" y2="${f(cy)}" stroke-width="${f(s * 0.0038)}"/>` },
    { k: '10', d: `<circle cx="${f(x + s * (flip ? 0.78 : 0.22))}" cy="${f(cy - mainH / 2 - gap - subH / 2)}" r="${f(dot / 2)}"/>` },
  ];
}

function truchetEmblem(x, y, s, r) {
  const cs = s * 0.38;
  const ox = x + (s - cs * 2) / 2, oy = y + (s - cs * 2) / 2;
  const pat = [2, 3, 1, 0];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const cx = ox + (i % 2) * cs, cy = oy + Math.floor(i / 2) * cs;
    out.push({ k: '30', d: quarter(cx, cy, cs, pat[i]) });
  }
  out.push({ k: 'l30', d: `<rect x="${f(ox - s * 0.04)}" y="${f(oy - s * 0.04)}" width="${f(cs * 2 + s * 0.08)}" height="${f(cs * 2 + s * 0.08)}" fill="none" stroke-width="${f(s * 0.004)}"/>` });
  const cornerIdx = r() > 0.5 ? 1 : 2;
  const sx = cornerIdx === 1 ? ox + cs * 1.44 : ox + cs * 0.08;
  const sy = cornerIdx === 1 ? oy + cs * 0.04 : oy + cs * 1.44;
  out.push({ k: '10', d: quarter(sx, sy, cs * 0.52, cornerIdx === 1 ? 1 : 3) });
  return out;
}

function prismEmblem(x, y, s, r) {
  const cx = x + s * 0.5, cy = y + s * 0.5;
  const rx = s * 0.42, ry = s * 0.39;
  const tilt = (r() - 0.5) * s * 0.025;
  const cut = s * 0.14;
  // Sculpted chamfered octagonal prism (wider central reading core than a narrow diamond!)
  const oct = [
    [cx - cut + tilt, cy - ry], [cx + cut + tilt, cy - ry],
    [cx + rx, cy - cut], [cx + rx, cy + cut],
    [cx + cut - tilt, cy + ry], [cx - cut - tilt, cy + ry],
    [cx - rx, cy + cut], [cx - rx, cy - cut],
  ].map(([px, py]) => `${f(px)},${f(py)}`).join(' ');
  const out = [
    { k: '30', d: `<polygon points="${oct}"/>` },
    { k: 'l30', d: `<polygon points="${f(cx)},${f(cy - ry * 1.18)} ${f(cx + rx * 1.15)},${f(cy)} ${f(cx)},${f(cy + ry * 1.18)} ${f(cx - rx * 1.15)},${f(cy)}" fill="none" stroke-width="${f(s * 0.004)}"/>` },
    ...crosshair(cx + rx * 0.85, cy + ry * 0.85, s * 0.04, s * 0.004),
    { k: '10', d: `<polygon points="${f(cx + rx * 0.62)},${f(cy - ry * 1.04)} ${f(cx + rx * 1.05)},${f(cy - ry * 0.60)} ${f(cx + rx * 0.62)},${f(cy - ry * 0.24)} ${f(cx + rx * 0.26)},${f(cy - ry * 0.64)}"/>` },
  ];
  return out;
}

function gridEmblem(x, y, s, r) {
  const ox = x + s * 0.16, oy = y + s * 0.18;
  const bw = s * 0.68, bh = s * 0.64;
  const sq = s * 0.16;
  const flip = r() > 0.5;
  const sx = flip ? ox + bw - sq * 0.25 : ox - sq * 0.75;
  const sy = flip ? oy - sq * 0.75 : oy + bh - sq * 0.25;
  const brk = s * 0.08;
  return [
    { k: '30', d: `<rect x="${f(ox)}" y="${f(oy)}" width="${f(bw)}" height="${f(bh)}"/>` },
    // Swiss corner architectural registration brackets
    { k: '30', d: `<rect x="${f(ox - brk - s * 0.03)}" y="${f(oy)}" width="${f(brk)}" height="${f(brk * 2.2)}"/>` },
    { k: '30', d: `<rect x="${f(ox + bw + s * 0.03)}" y="${f(oy + bh - brk * 2.2)}" width="${f(brk)}" height="${f(brk * 2.2)}"/>` },
    { k: 'l30', d: `<line x1="${f(x + s * 0.04)}" y1="${f(oy + bh * 0.5)}" x2="${f(x + s * 0.96)}" y2="${f(oy + bh * 0.5)}" stroke-width="${f(s * 0.0038)}"/>` },
    { k: 'l30', d: `<line x1="${f(ox + bw * 0.5)}" y1="${f(y + s * 0.04)}" x2="${f(ox + bw * 0.5)}" y2="${f(y + s * 0.96)}" stroke-width="${f(s * 0.0038)}"/>` },
    ...crosshair(ox - s * 0.06, oy + bh + s * 0.06, s * 0.035, s * 0.004),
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
      else oblique += mag;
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
