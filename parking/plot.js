// Perfect Parking: two-arc parallel-parking simulation and plotter-ready SVG.
// Shared by Perfect Parking, Parking Calendar, Light Brush, and Life Almanac.

/* ---------- Seeded random ---------- */
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/* ---------- Car and manoeuvre (metres; street along x, kerb at y = 0) ---------- */
function randomCar(rnd) {
  const L = 3.7 + rnd() * 1.3, W = 1.65 + rnd() * .3, b = L * (.58 + rnd() * .06), rear = L * (.2 + rnd() * .04);
  const R = 3.9 + rnd() * 1.6; // turning radius of the rear-axle centre on full lock
  return { L, W, b, rear, R };
}
// Body outline relative to the rear-axle centre, heading +x
function outline(c, per = 6) {
  const x0 = -c.rear, x1 = c.L - c.rear, y0 = -c.W / 2, y1 = c.W / 2, pts = [];
  const edge = (ax, ay, bx, by) => { for (let i = 0; i < per; i++) pts.push([ax + (bx - ax) * i / per, ay + (by - ay) * i / per]); };
  edge(x0, y0, x1, y0); edge(x1, y0, x1, y1); edge(x1, y1, x0, y1); edge(x0, y1, x0, y0);
  return pts;
}
const place = (pts, p) => { const c = Math.cos(p.th), s = Math.sin(p.th); return pts.map(([x, y]) => [p.x + x * c - y * s, p.y + x * s + y * c]); };

// Two equal arcs: reverse on right lock (rotate about the right-hand centre), then left lock. Ends at (0, park y), heading 0.
function manoeuvre(c, laneGap, steps = 160) {
  const parkY = .25 + c.W / 2, startY = .25 + 1.85 + laneGap + c.W / 2; // parked cars are 1.85 m wide
  const d = startY - parkY, phi = Math.acos(Math.max(-1, 1 - d / (2 * c.R)));
  const start = { x: 2 * c.R * Math.sin(phi), y: startY, th: 0 };
  const poses = [];
  const c1 = { x: start.x, y: start.y - c.R };
  for (let i = 0; i <= steps / 2; i++) {
    const a = phi * i / (steps / 2);
    poses.push({ x: c1.x - c.R * Math.sin(a), y: c1.y + c.R * Math.cos(a), th: a });
  }
  const mid = poses.at(-1), c2 = { x: mid.x - c.R * Math.sin(mid.th), y: mid.y + c.R * Math.cos(mid.th) };
  for (let i = 1; i <= steps / 2; i++) {
    const a = phi * (1 - i / (steps / 2));
    poses.push({ x: c2.x + c.R * Math.sin(a), y: c2.y - c.R * Math.cos(a), th: a });
  }
  // Gap needed: how far the body reaches along the street while any part of it is inside the parking lane
  const body = outline(c, 10), laneTop = .25 + 1.85;
  let lo = Infinity, hi = -Infinity;
  for (const p of poses) for (const [x, y] of place(body, p)) if (y < laneTop) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
  return { poses, phi, start, gap: hi - lo, lo, hi };
}

/* ---------- Drawing into polylines (pen 1: cars and kerb, pen 2: corner traces) ---------- */
function drawEvent(c, m, ghosts, mirror) {
  const pen1 = [], pen2 = [];
  const box = (p, car) => { const q = place([[-car.rear, -car.W / 2], [car.L - car.rear, -car.W / 2], [car.L - car.rear, car.W / 2], [-car.rear, car.W / 2]], p); return [...q, q[0]]; };
  // Ghost outlines along the path, with the front axle marked
  for (let g = 0; g < ghosts; g++) {
    const p = m.poses[Math.round(g * (m.poses.length - 1) / (ghosts - 1))];
    pen1.push(box(p, c));
    pen1.push(place([[c.b, -c.W / 2 + .15], [c.b, c.W / 2 - .15]], p));
  }
  // Corner and axle traces
  const corners = [[-c.rear, -c.W / 2], [c.L - c.rear, -c.W / 2], [c.L - c.rear, c.W / 2], [-c.rear, c.W / 2], [0, 0]];
  for (const k of corners) pen2.push(m.poses.map(p => place([k], p)[0]));
  // Parked neighbours just clear of the sweep, and the kerb
  const pc = { L: 4.3, W: 1.85, rear: .9 }, py = .25 + .925;
  pen1.push(box({ x: m.hi + pc.rear, y: py, th: 0 }, pc));
  pen1.push(box({ x: m.lo - (pc.L - pc.rear), y: py, th: 0 }, pc));
  pen1.push([[m.lo - pc.L - .6, 0], [m.hi + pc.L + .6, 0]]);
  const f = mirror ? ([x, y]) => [-x, y] : v => v;
  return { pen1: pen1.map(l => l.map(f)), pen2: pen2.map(l => l.map(f)) };
}
const bounds = lines => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const l of lines) for (const [x, y] of l) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return { x: a, y: b, w: c - a, h: d - b }; };
const tx = (lines, f) => lines.map(l => l.map(f));

/* ---------- Layouts: return { pen1, pen2, labels } in paper millimetres ---------- */
const PAPERS = { A4: [210, 297], A3: [297, 420], Square: [300, 300] };
function fitInto(ev, cell, flipY = true) {
  const all = [...ev.pen1, ...ev.pen2], b = bounds(all);
  const s = Math.min(cell.w / b.w, cell.h / b.h);
  const ox = cell.x + (cell.w - b.w * s) / 2, oy = cell.y + (cell.h - b.h * s) / 2;
  // Paper y grows down; street y grows away from the kerb, so flip to keep the kerb at the bottom
  const f = ([x, y]) => [ox + (x - b.x) * s, flipY ? oy + (b.y + b.h - y) * s : oy + (y - b.y) * s];
  return { pen1: tx(ev.pen1, f), pen2: tx(ev.pen2, f), s };
}

// o.area (optional, mm) limits the drawing to part of the sheet; by default it's the sheet minus an 18 mm margin
function build(o) {
  const rnd = mulberry32(o.seed), [PW, PH] = PAPERS[o.paper], M = 18;
  const A = o.area || { x: M, y: M, w: PW - 2 * M, h: PH - 2 * M };
  const pen1 = [], pen2 = [], labels = [];
  const events = Array.from({ length: o.count }, () => { const c = randomCar(rnd); const m = manoeuvre(c, .3 + rnd() * .9); return { c, m }; });

  if (o.layout === 'grid') {
    // Choose the column count that draws the manoeuvres largest (each one is roughly 3:1 landscape)
    const b0 = bounds([...drawEvent(events[0].c, events[0].m, 2, false).pen1]), aspect = b0.w / b0.h;
    let cols = 1, best = 0;
    for (let k = 1; k <= o.count; k++) {
      const r = Math.ceil(o.count / k), w = A.w / k - 8, h = (A.h - 10) / r - 16;
      const s = Math.min(w, h * aspect); if (s > best) { best = s; cols = k; }
    }
    const rows = Math.ceil(o.count / cols);
    const cw = A.w / cols, ch = (A.h - 10) / rows;
    events.forEach(({ c, m }, i) => {
      const cell = { x: A.x + (i % cols) * cw + 4, y: A.y + Math.floor(i / cols) * ch + 4, w: cw - 8, h: ch - 16 };
      const f = fitInto(drawEvent(c, m, o.ghosts, false), cell);
      pen1.push(...f.pen1); pen2.push(...f.pen2);
      labels.push({ x: cell.x, y: cell.y + cell.h + 7, maxW: cell.w, t: `R ${c.R.toFixed(1)} · L ${c.L.toFixed(1)} · gap ${m.gap.toFixed(2)} m` });
    });
  } else if (o.layout === 'street') {
    const rows = Math.max(1, Math.ceil(o.count / 2)), rh = A.h / rows;
    events.forEach(({ c, m }, i) => {
      const r = Math.floor(i / 2), left = i % 2 === 0;
      const cell = { x: left ? A.x : A.x + A.w / 2 + 2, y: A.y + r * rh + 2, w: A.w / 2 - 2, h: rh - 6 };
      const f = fitInto(drawEvent(c, m, o.ghosts, !left), cell);
      pen1.push(...f.pen1); pen2.push(...f.pen2);
    });
  } else { // rosette: every manoeuvre turned around the centre of the sheet
    const cx = A.x + A.w / 2, cy = A.y + A.h / 2, rad = Math.min(A.w, A.h) / 2;
    let maxR = 0; const evs = events.map(({ c, m }) => { const e = drawEvent(c, m, o.ghosts, false); e.pen1.splice(-3); for (const l of [...e.pen1, ...e.pen2]) for (const [x, y] of l) maxR = Math.max(maxR, Math.hypot(x, y + 3)); return e; });
    const s = rad / maxR;
    evs.forEach((e, i) => {
      const a = i / evs.length * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const f = ([x, y]) => { const X = x, Y = y + 3; return [cx + (X * ca - Y * sa) * s, cy + (X * sa + Y * ca) * s]; };
      pen1.push(...tx(e.pen1, f)); pen2.push(...tx(e.pen2, f));
    });
  }
  return { PW, PH, pen1, pen2, labels, events };
}

/* ---------- Single-stroke Hershey-like vector font (cap height = 10, baseline = 0) ---------- */
// Each entry is [advanceWidth, ...strokeStrings] with x,y pairs in glyph units (y grows up).
const _G = {
  ' ': [3.6],
  // Uppercase A-Z
  A: [6.2, '0,0 3.1,10 6.2,0', '1.1,3.3 5.1,3.3'],
  B: [6, '0,0 0,10 3.5,10 5,9.4 5.6,8.2 5.4,6.7 4.4,5.6 3.2,5.3 0,5.3', '3.2,5.3 4.8,4.9 5.8,3.8 6,2.3 5.4,0.9 3.8,0 0,0'],
  C: [6, '6,8.2 5.1,9.4 3.5,10 1.8,9.6 0.6,8.2 0,6.2 0,3.8 0.6,1.8 1.8,0.4 3.5,0 5.1,0.6 6,1.8'],
  D: [6, '0,0 0,10 3,10 4.8,9.3 5.7,7.7 6,5 5.7,2.3 4.8,0.7 3,0 0,0'],
  E: [5.4, '5.4,10 0,10 0,0 5.4,0', '0,5.2 4.4,5.2'],
  F: [5.4, '5.4,10 0,10 0,0', '0,5.2 4.4,5.2'],
  G: [6.2, '6,8.2 5.1,9.4 3.5,10 1.8,9.6 0.6,8.2 0,6.2 0,3.8 0.6,1.8 1.8,0.4 3.5,0 5.2,0.5 6.1,1.8 6.1,4.6 3.5,4.6'],
  H: [6, '0,0 0,10', '6,0 6,10', '0,5.2 6,5.2'],
  I: [2, '1,0 1,10'],
  J: [5.2, '4.8,10 4.8,2.6 4.3,1 3.1,0.1 1.7,0 0.6,0.8 0,2.1'],
  K: [6, '0,0 0,10', '5.8,10 0,4.2', '2,6.2 6,0'],
  L: [5.4, '0,10 0,0 5.4,0'],
  M: [7.8, '0,0 0,10 3.9,2.6 7.8,10 7.8,0'],
  N: [6, '0,0 0,10 6,0 6,10'],
  O: [6.2, '3.1,10 1.4,9.5 0.4,8 0,5 0.4,2 1.4,0.5 3.1,0 4.8,0.5 5.8,2 6.2,5 5.8,8 4.8,9.5 3.1,10'],
  P: [5.8, '0,0 0,10 3.4,10 5,9.4 5.8,8 5.8,6.6 5,5.3 3.4,4.8 0,4.8'],
  Q: [6.2, '3.1,10 1.4,9.5 0.4,8 0,5 0.4,2 1.4,0.5 3.1,0 4.8,0.5 5.8,2 6.2,5 5.8,8 4.8,9.5 3.1,10', '3.7,2.2 6.4,-0.8'],
  R: [6, '0,0 0,10 3.5,10 5.1,9.4 5.8,8 5.8,6.7 5,5.4 3.4,4.9 0,4.9', '3.3,4.9 6,0'],
  S: [5.8, '5.6,8.4 4.7,9.5 3.1,10 1.5,9.6 0.5,8.6 0.4,7.2 1.2,6.1 2.9,5.4 4.6,4.6 5.6,3.5 5.8,2 5,0.7 3.3,0 1.5,0.3 0.3,1.2 0,2.1'],
  T: [6, '0,10 6,10', '3,10 3,0'],
  U: [6, '0,10 0,2.8 0.6,1.1 1.8,0.2 3,0 4.2,0.2 5.4,1.1 6,2.8 6,10'],
  V: [6.2, '0,10 3.1,0 6.2,10'],
  W: [8, '0,10 1.7,0 4,6.8 6.3,0 8,10'],
  X: [6, '0,10 6,0', '6,10 0,0'],
  Y: [6, '0,10 3,4.8 6,10', '3,4.8 3,0'],
  Z: [5.8, '0,10 5.8,10 0,0 5.8,0'],
  // Special Latin letters that do not decompose in NFD
  'Ł': [5.4, '0,10 0,0 5.4,0', '-0.6,3.8 3.2,6.4'],
  'ł': [2.8, '1.4,10 1.4,0', '0,4.2 2.9,6.6'],
  'ß': [6.2, '0.4,0 0.4,8.2 1.1,9.5 2.4,10 3.9,9.8 4.8,8.8 4.8,7.4 3.9,6.3 2.6,5.8 4.4,5.2 5.6,4.1 5.9,2.5 5.3,1 3.8,0.1 2.2,0.1 1.2,0.7'],
  // Lowercase a-z (x-height = 6.8, descender = -2.6)
  a: [5.2, '0.5,5.7 1.6,6.6 3.1,6.8 4.4,6.2 4.9,4.9 4.9,0', '4.9,3.8 2.4,3.8 1,3.3 0.2,2.3 0.2,1.1 1,0.2 2.4,0 3.8,0.4 4.9,1.5'],
  b: [5.4, '0.3,10 0.3,0', '0.3,5.2 1.3,6.4 2.8,6.8 4.2,6.2 5.1,4.8 5.2,3.1 4.9,1.4 3.9,0.3 2.5,0 1.1,0.5 0.3,1.5'],
  c: [5, '4.8,5.4 3.9,6.4 2.6,6.8 1.2,6.2 0.3,4.9 0.1,3.4 0.3,1.8 1.2,0.5 2.6,0 3.9,0.4 4.8,1.4'],
  d: [5.4, '5.1,10 5.1,0', '5.1,5.2 4.1,6.4 2.6,6.8 1.2,6.2 0.3,4.8 0.2,3.1 0.5,1.4 1.5,0.3 2.9,0 4.3,0.5 5.1,1.5'],
  e: [5.2, '0.2,3.5 5,3.5 4.9,5 4.1,6.3 2.7,6.8 1.3,6.3 0.4,5 0.2,3.4 0.4,1.7 1.3,0.5 2.8,0 4.1,0.4 4.9,1.3'],
  f: [3.8, '3.6,9.5 2.8,10 1.8,9.8 1.2,8.8 1.2,0', '0,6.6 3.4,6.6'],
  g: [5.4, '5.1,6.6 5.1,-0.8 4.6,-2 3.5,-2.6 1.8,-2.6 0.6,-2', '5.1,5.2 4.1,6.4 2.6,6.8 1.2,6.2 0.3,4.8 0.2,3.2 0.5,1.5 1.5,0.4 2.8,0 4.2,0.5 5.1,1.6'],
  h: [5.4, '0.3,10 0.3,0', '0.3,5 1.3,6.3 2.7,6.8 4.1,6.4 4.9,5.3 5.1,3.9 5.1,0'],
  i: [2, '1,6.6 1,0', '1,9.1 0.7,8.7 1,8.3 1.3,8.7 1,9.1'],
  j: [2.8, '2,6.6 2,-1.1 1.6,-2.2 0.7,-2.6 0,-2.4', '2,9.1 1.7,8.7 2,8.3 2.3,8.7 2,9.1'],
  k: [5, '0.3,10 0.3,0', '4.7,6.6 0.3,2.5', '1.9,4 4.9,0'],
  l: [2, '1,10 1,0'],
  m: [7.8, '0.3,6.6 0.3,0', '0.3,5.2 1.2,6.4 2.4,6.8 3.5,6.2 4,4.9 4,0', '4,5.2 4.9,6.4 6.1,6.8 7.2,6.2 7.6,4.9 7.6,0'],
  n: [5.4, '0.3,6.6 0.3,0', '0.3,5 1.3,6.3 2.7,6.8 4.1,6.4 4.9,5.3 5.1,3.9 5.1,0'],
  o: [5.4, '2.7,6.8 1.3,6.3 0.4,5 0.1,3.4 0.4,1.7 1.3,0.5 2.7,0 4.1,0.5 5,1.7 5.3,3.4 5,5 4.1,6.3 2.7,6.8'],
  p: [5.4, '0.3,6.6 0.3,-2.6', '0.3,5.2 1.3,6.4 2.8,6.8 4.2,6.2 5.1,4.8 5.2,3.1 4.9,1.4 3.9,0.3 2.5,0 1.1,0.5 0.3,1.5'],
  q: [5.4, '5.1,6.6 5.1,-2.6', '5.1,5.2 4.1,6.4 2.6,6.8 1.2,6.2 0.3,4.8 0.2,3.1 0.5,1.4 1.5,0.3 2.9,0 4.3,0.5 5.1,1.5'],
  r: [3.8, '0.3,6.6 0.3,0', '0.3,4.7 1.1,6.1 2.3,6.8 3.6,6.6'],
  s: [4.8, '4.5,5.5 3.7,6.4 2.4,6.8 1.1,6.4 0.4,5.5 0.5,4.4 1.5,3.8 3.4,3.2 4.5,2.4 4.7,1.3 4,0.4 2.5,0 1.1,0.3 0.2,1.2'],
  t: [3.8, '1.4,9.2 1.4,1.4 1.8,0.3 2.7,0 3.6,0.2', '0,6.6 3.4,6.6'],
  u: [5.4, '0.3,6.6 0.3,2 0.8,0.7 2,0 3.3,0.2 4.4,1 5.1,2.2', '5.1,6.6 5.1,0'],
  v: [5.2, '0.1,6.6 2.6,0 5.1,6.6'],
  w: [7.4, '0.1,6.6 1.7,0 3.7,5 5.7,0 7.3,6.6'],
  x: [5, '0.2,6.6 4.8,0', '4.8,6.6 0.2,0'],
  y: [5.2, '0.1,6.6 2.6,0.2', '5.1,6.6 2.1,-1.4 1.4,-2.4 0.4,-2.6'],
  z: [4.8, '0.2,6.6 4.6,6.6 0.2,0 4.6,0'],
  // Tabular digits 0-9 (uniform advance width 6 for crisp calendar columns)
  0: [6, '3,10 1.4,9.5 0.5,7.9 0.2,5 0.5,2.1 1.4,0.5 3,0 4.6,0.5 5.5,2.1 5.8,5 5.5,7.9 4.6,9.5 3,10'],
  1: [6, '1.4,8.1 3.3,10 3.3,0', '1.3,0 5.1,0'],
  2: [6, '0.4,7.9 1.1,9.3 2.4,10 4,10 5.2,9.2 5.7,7.9 5.5,6.4 4.5,4.9 0.3,0 5.8,0'],
  3: [6, '0.5,8.5 1.5,9.6 3.1,10 4.6,9.5 5.5,8.4 5.5,7 4.7,5.8 3.2,5.3 2.2,5.3', '3.2,5.3 4.9,4.8 5.8,3.6 5.8,1.9 4.9,0.6 3.2,0 1.4,0.3 0.4,1.3'],
  4: [6, '4.5,0 4.5,10 0.2,3.1 6,3.1'],
  5: [6, '5.4,10 0.9,10 0.5,5.6 1.8,6.5 3.4,6.6 4.9,5.9 5.7,4.5 5.8,2.7 5.1,1.1 3.8,0.2 2.2,0 0.9,0.5 0.3,1.5'],
  6: [6, '5.3,8.7 4.4,9.7 3,10 1.6,9.4 0.6,7.8 0.2,5 0.4,2.3 1.2,0.7 2.8,0 4.4,0.4 5.4,1.6 5.7,3.3 5.2,4.9 3.9,5.9 2.3,5.9 1,5 0.3,3.6'],
  7: [6, '0.3,10 5.7,10 2,0'],
  8: [6, '3,5.4 1.5,5.9 0.7,7 0.7,8.4 1.6,9.6 3,10 4.4,9.6 5.3,8.4 5.3,7 4.5,5.9 3,5.4 1.3,4.8 0.3,3.6 0.2,2 1,0.6 2.5,0 3.5,0 5,0.6 5.8,2 5.7,3.6 4.7,4.8 3,5.4'],
  9: [6, '5.7,6.4 5,5 3.7,4.1 2.1,4.1 0.8,5.1 0.3,6.7 0.6,8.4 1.6,9.6 3.2,10 4.8,9.3 5.6,7.7 5.8,5 5.4,2.2 4.4,0.6 3,0 1.6,0.3 0.7,1.3'],
  // Punctuation & symbols
  '-': [4.4, '0.4,4.8 4,4.8'],
  '–': [5.8, '0.4,4.8 5.4,4.8'],
  '—': [7.6, '0.4,4.8 7.2,4.8'],
  '·': [3, '1.5,5.4 1.1,5 1.5,4.6 1.9,5 1.5,5.4'],
  '/': [4.6, '0.4,-0.5 4.2,10.5'],
  '.': [2.4, '1.2,0.9 0.8,0.5 1.2,0.1 1.6,0.5 1.2,0.9'],
  ':': [2.4, '1.2,5.9 0.8,5.5 1.2,5.1 1.6,5.5 1.2,5.9', '1.2,0.9 0.8,0.5 1.2,0.1 1.6,0.5 1.2,0.9'],
  '°': [4, '2,9.8 1.1,9.4 0.8,8.5 1.1,7.6 2,7.2 2.9,7.6 3.2,8.5 2.9,9.4 2,9.8'],
  ',': [2.4, '1.4,0.9 1.1,0.4 1.4,0 1.6,0.5 1.4,0.9', '1.4,0.2 0.6,-1.6'],
  "'": [2, '1.1,10.2 0.8,7.6'],
  '(': [3.4, '3,10.4 1.6,8.3 0.8,5 1.6,1.7 3,-0.6'],
  ')': [3.4, '0.4,10.4 1.8,8.3 2.6,5 1.8,1.7 0.4,-0.6'],
  '+': [5.6, '0.4,4.8 5.2,4.8', '2.8,7.4 2.8,2.2'],
  '×': [5.6, '0.6,7.2 5,2.4', '5,7.2 0.6,2.4'],
  '!': [2.4, '1.2,10 1.2,2.6', '1.2,0.9 0.8,0.5 1.2,0.1 1.6,0.5 1.2,0.9'],
  '?': [5.6, '0.5,8 1.2,9.4 2.7,10 4.3,9.6 5.2,8.5 5.2,7.1 4.2,5.9 2.8,4.9 2.8,2.8', '2.8,0.9 2.4,0.5 2.8,0.1 3.2,0.5 2.8,0.9'],
  '%': [7.6, '0.8,0 6.8,10', '1.8,9.8 1,9.3 0.8,8.4 1.2,7.5 2,7.2 2.8,7.7 3,8.6 2.6,9.5 1.8,9.8', '5.8,2.8 5,2.3 4.8,1.4 5.2,0.5 6,0.2 6.8,0.7 7,1.6 6.6,2.5 5.8,2.8'],
};

const _GLYPHS = {};
for (const [ch, def] of Object.entries(_G)) {
  _GLYPHS[ch] = {
    w: def[0],
    strokes: def.slice(1).map(s => s.split(' ').map(p => p.split(',').map(Number))),
  };
}

function _dotStroke(cx, cy, r = .42) {
  return [[cx, cy + r], [cx - r, cy], [cx, cy - r], [cx + r, cy], [cx, cy + r]];
}

function _resolveGlyph(ch) {
  if (_GLYPHS[ch]) return _GLYPHS[ch];
  const nfd = ch.normalize('NFD');
  if (nfd.length > 1) {
    const baseChar = nfd[0];
    const base = _GLYPHS[baseChar] || _GLYPHS[baseChar.toUpperCase()];
    if (base) {
      const isLower = baseChar >= 'a' && baseChar <= 'z';
      // Strip the built-in dot on lowercase i/j when placing a top diacritic
      const hasTop = /[\u0300\u0301\u0302\u0303\u0307\u0308]/.test(nfd);
      const strokes = (hasTop && (baseChar === 'i' || baseChar === 'j'))
        ? base.strokes.slice(0, 1).map(s => s.slice())
        : base.strokes.map(s => s.slice());
      const cx = base.w / 2;
      const topY = isLower ? 7.0 : 10.0;
      for (let i = 1; i < nfd.length; i++) {
        const mark = nfd[i];
        if (mark === '\u0301') { // acute (Á Ć É Í Ń Ó Ś Ú Ź)
          strokes.push([[cx - .5, topY + 1.1], [cx + 1.4, topY + 2.8]]);
        } else if (mark === '\u0300') { // grave (À È Ì Ò Ù)
          strokes.push([[cx + .5, topY + 1.1], [cx - 1.4, topY + 2.8]]);
        } else if (mark === '\u0302') { // circumflex (Â Ê Î Ô Û)
          strokes.push([[cx - 1.5, topY + 1.0], [cx, topY + 2.7], [cx + 1.5, topY + 1.0]]);
        } else if (mark === '\u0308') { // diaeresis / umlaut (Ä Ö Ü)
          strokes.push(_dotStroke(cx - 1.3, topY + 1.8, .42));
          strokes.push(_dotStroke(cx + 1.3, topY + 1.8, .42));
        } else if (mark === '\u0303') { // tilde (Ñ Ã Õ)
          strokes.push([[cx - 1.8, topY + 1.4], [cx - .7, topY + 2.3], [cx + .7, topY + 1.3], [cx + 1.8, topY + 2.2]]);
        } else if (mark === '\u0307') { // dot above (Ż)
          strokes.push(_dotStroke(cx, topY + 1.9, .45));
        } else if (mark === '\u0328') { // ogonek (Ą Ę)
          const ox = (baseChar === 'A' || baseChar === 'a') ? base.w - .2 : (baseChar === 'E' || baseChar === 'e') ? base.w - .9 : cx;
          strokes.push([[ox, 0], [ox - .7, -1.2], [ox - .2, -2.2], [ox + .9, -2.0]]);
        } else if (mark === '\u0327') { // cedilla (Ç)
          strokes.push([[cx, 0], [cx, -.9], [cx + .9, -1.4], [cx + .7, -2.3], [cx - .6, -2.4]]);
        }
      }
      const composed = { w: base.w, strokes };
      _GLYPHS[ch] = composed;
      return composed;
    }
  }
  const upper = ch.toUpperCase();
  if (upper !== ch && _GLYPHS[upper]) return _GLYPHS[upper];
  return null;
}

// Measure single-stroke text width in mm at a given font size (cap height = 0.72 * size)
function measureVectorText(text, size, opts = {}) {
  const tracking = opts.tracking ?? 1.6;
  const scaleX = opts.scaleX ?? 1;
  const unit = (size * .72) / 10;
  let w = 0, count = 0;
  for (const ch of String(text)) {
    const g = _resolveGlyph(ch);
    if (!g) continue;
    if (count > 0) w += tracking;
    w += g.w;
    count++;
  }
  return w * unit * scaleX;
}

// Convert text into an array of paper-mm polylines anchored on the baseline (x, y).
// opts: { align: 'left'|'center'|'right', tracking, scaleX, maxWidth }
function vectorText(text, x, y, size, opts = {}) {
  const str = String(text);
  const tracking = opts.tracking ?? 1.6;
  let scaleX = opts.scaleX ?? 1;
  const unitY = (size * .72) / 10;
  const glyphs = [];
  let rawW = 0;
  for (const ch of str) {
    const g = _resolveGlyph(ch);
    if (!g) continue;
    if (glyphs.length > 0) rawW += tracking;
    glyphs.push({ g, offset: rawW });
    rawW += g.w;
  }
  if (!glyphs.length) return [];
  let widthMm = rawW * unitY * scaleX;
  if (opts.maxWidth && widthMm > opts.maxWidth) {
    scaleX *= opts.maxWidth / widthMm;
    widthMm = opts.maxWidth;
  }
  const unitX = unitY * scaleX;
  const align = opts.align || 'left';
  const ox = align === 'right' || align === 'end' ? x - widthMm : align === 'center' ? x - widthMm / 2 : x;
  const lines = [];
  for (const { g, offset } of glyphs) {
    for (const s of g.strokes) {
      lines.push(s.map(([gx, gy]) => [ox + (offset + gx) * unitX, y - gy * unitY]));
    }
  }
  return lines;
}

function labelPaths(r) {
  const out = [];
  for (const t of r.labels || []) {
    out.push(...vectorText(t.t, t.x, t.y, 2.6, { maxWidth: t.maxW }));
  }
  return out;
}

/* ---------- Plotter path optimization (greedy nearest-neighbor + stroke reversal) ---------- */
function penUpDistance(paths, origin = [0, 0]) {
  let dist = 0, cx = origin[0], cy = origin[1];
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    if (!p || p.length < 2) continue;
    dist += Math.hypot(p[0][0] - cx, p[0][1] - cy);
    const end = p[p.length - 1];
    cx = end[0]; cy = end[1];
  }
  return dist;
}

function optimizePaths(paths, origin = [0, 0]) {
  const pool = [];
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i];
    if (p && p.length >= 2) pool.push(p);
  }
  const n = pool.length;
  if (n === 0) return [];
  const out = new Array(n);
  let cx = origin[0], cy = origin[1];

  for (let step = 0; step < n; step++) {
    const rem = n - step;
    let bestIdx = 0, bestRev = false, bestD2 = Infinity;
    for (let i = 0; i < rem; i++) {
      const p = pool[i];
      const s = p[0], e = p[p.length - 1];
      const ds = (s[0] - cx) * (s[0] - cx) + (s[1] - cy) * (s[1] - cy);
      if (ds < bestD2) { bestD2 = ds; bestIdx = i; bestRev = false; }
      const de = (e[0] - cx) * (e[0] - cx) + (e[1] - cy) * (e[1] - cy);
      if (de < bestD2) { bestD2 = de; bestIdx = i; bestRev = true; }
    }
    const chosen = pool[bestIdx];
    pool[bestIdx] = pool[rem - 1]; // O(1) swap-pop
    const stroke = bestRev ? chosen.slice().reverse() : chosen;
    out[step] = stroke;
    const end = stroke[stroke.length - 1];
    cx = end[0]; cy = end[1];
  }
  return out;
}

function optimizePlot(r) {
  const labelsRaw = labelPaths(r);
  const pen1 = optimizePaths(r.pen1);
  const pen2 = optimizePaths(r.pen2);
  const labels = optimizePaths(labelsRaw);
  const before = penUpDistance(r.pen1) + penUpDistance(r.pen2) + penUpDistance(labelsRaw);
  const after = penUpDistance(pen1) + penUpDistance(pen2) + penUpDistance(labels);
  const savedMm = Math.max(0, before - after);
  const savedPct = before > 0 ? (savedMm / before) * 100 : 0;
  return { pen1, pen2, labels, before, after, savedMm, savedPct };
}

/* ---------- SVG output ---------- */
const len = l => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };
const d = l => 'M' + l.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L');
// extra: more SVG (e.g. a calendar layer) placed before the closing tag
// opts.optimized (or opts.optimize): the plotter file. Strokes are ordered nearest-neighbour and the
// labels become single-stroke paths. Without it (screen and print) the labels stay <text> in Space Mono.
function svg(r, o, extra = '', opts = {}) {
  const ink2 = o.pens === 1 ? '#111' : '#e8341c';
  const opt = opts.optimized || (opts.optimize ? optimizePlot(r) : null);
  const pen1 = opt ? opt.pen1 : r.pen1;
  const pen2 = opt ? opt.pen2 : r.pen2;
  const layer = (id, name, color, lines, w) => `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${name}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${lines.map(l => `<path d="${d(l)}"/>`).join('')}</g>`;
  const text = !r.labels.length ? ''
    : opt ? layer('labels', '3 labels', '#111', opt.labels, .22)
    : `<g id="labels" inkscape:groupmode="layer" inkscape:label="3 labels" fill="#111" font-family="Space Mono, monospace" font-size="2.6">${r.labels.map(t => `<text x="${t.x.toFixed(1)}" y="${t.y.toFixed(1)}">${t.t}</text>`).join('')}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${r.PW}mm" height="${r.PH}mm" viewBox="0 0 ${r.PW} ${r.PH}" role="img" aria-label="Plot of ${r.events.length} parallel parking manoeuvres">`
    + layer('pen1', '1 cars', '#111', pen1, .25) + layer('pen2', '2 traces', ink2, pen2, .3) + text + extra + '</svg>';
}

if (typeof window !== 'undefined') {
  window.PLOT = {
    mulberry32, randomCar, outline, place, manoeuvre, drawEvent, bounds, tx,
    PAPERS, fitInto, build, len, d, svg,
    vectorText, measureVectorText, labelPaths, penUpDistance, optimizePaths, optimizePlot,
  };
}
