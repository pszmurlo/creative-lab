// From a drawing to a paper body. Everything runs on plain arrays, so Node can test it.
//   trace: picture → outline of the creature, in picture pixels
//   build: outline → a closed solid of flat faces, in millimetres: two mirrored sides and a band between them
export const DETAIL = { easy: { rim: 20, near: 1.25, wide: 0.27 }, medium: { rim: 30, near: 1.0, wide: 0.2 }, fine: { rim: 42, near: 0.85, wide: 0.155 } };

/* ---------- The outline ---------- */
// Exact Euclidean distance to the nearest zero cell (Felzenszwalb & Huttenlocher), in cells
export function distance(mask, w, h) {
  const INF = 1e12, d = new Float64Array(w * h), n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const line = (off, step, len) => {
    for (let i = 0; i < len; i++) f[i] = d[off + i * step];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s; do { const p = v[k]; s = (f[q] + q * q - f[p] - p * p) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; d[off + q * step] = (q - v[j]) ** 2 + f[v[j]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  for (let i = 0; i < d.length; i++) d[i] = Math.sqrt(d[i]);
  return d;
}
const invert = m => m.map(v => v ? 0 : 1), grow = (m, w, h, r) => distance(invert(m), w, h).map(d => d <= r ? 1 : 0), shrink = (m, w, h, r) => distance(m, w, h).map(d => d > r ? 1 : 0);
function flood(seeds, pass, w, h) { // 4-connected
  const seen = new Uint8Array(w * h), stack = []; for (const i of seeds) if (!seen[i] && pass(i)) { seen[i] = 1; stack.push(i); }
  while (stack.length) { const i = stack.pop(), x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && pass(j)) { seen[j] = 1; stack.push(j); } }
  return seen;
}
function blur(a, w, h, r) { // three box blurs, close to a Gaussian
  let s = Float32Array.from(a), t = new Float32Array(w * h); r = Math.max(1, Math.round(r));
  const pass = (from, to, len, step, lines, jump) => { for (let l = 0; l < lines; l++) { const o = l * jump, at = i => from[o + Math.max(0, Math.min(len - 1, i)) * step]; let sum = 0; for (let i = -r; i <= r; i++) sum += at(i); for (let i = 0; i < len; i++) { to[o + i * step] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } } };
  for (let k = 0; k < 3; k++) { pass(s, t, w, 1, h, w); pass(t, s, h, w, w, 1); }
  return s;
}

// Even out the light on a photographed page: divide by the paper's own brightness. Returns { rgb, cut }: rgb 0..1 with white paper, cut: a ready cut-out's mask or null
export function clean({ data, width: w, height: h }) {
  const n = w * h, rgb = new Float32Array(n * 3); let clear = 0;
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3] / 255; if (a < 0.5) clear++; for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c] / 255 * a + 1 - a; }
  if (clear > n * 0.02) return { rgb, cut: Uint8Array.from({ length: n }, (_, i) => data[i * 4 + 3] > 127 ? 1 : 0) };
  // The paper in each block: a high percentile of every channel, then smoothed over the page
  const B = Math.max(8, Math.round(Math.max(w, h) / 14)), bw = Math.ceil(w / B), bh = Math.ceil(h / B);
  for (let c = 0; c < 3; c++) {
    const grid = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) { const v = []; for (let y = by * B; y < Math.min(h, by * B + B); y += 2) for (let x = bx * B; x < Math.min(w, bx * B + B); x += 2) v.push(rgb[(y * w + x) * 3 + c]); v.sort((a, b) => a - b); grid[by * bw + bx] = v[Math.floor(v.length * 0.9)]; }
    // A block full of colour has no paper in it: borrow the brightest block near it
    const wide = grid.map((_, i) => { let m = 0; const x = i % bw, y = i / bw | 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < bw && Y < bh) m = Math.max(m, grid[Y * bw + X] - 0.02 * Math.hypot(dx, dy)); } return m; }), soft = blur(wide, bw, bh, 1);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = Math.max(0, Math.min(bw - 1.001, (x + 0.5) / B - 0.5)), gy = Math.max(0, Math.min(bh - 1.001, (y + 0.5) / B - 0.5)), x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0, x1 = Math.min(bw - 1, x0 + 1), y1 = Math.min(bh - 1, y0 + 1);
      const p = (soft[y0 * bw + x0] * (1 - fx) + soft[y0 * bw + x1] * fx) * (1 - fy) + (soft[y1 * bw + x0] * (1 - fx) + soft[y1 * bw + x1] * fx) * fy, i = (y * w + x) * 3 + c;
      rgb[i] = Math.min(1, rgb[i] / Math.max(0.15, p) * 1.02);
    }
  }
  return { rgb, cut: null };
}

export function silhouette({ rgb, cut }, w, h) {
  const n = w * h, S = Math.max(w, h), border = []; for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) border.push(y * w, y * w + w - 1);
  let body;
  if (cut) body = cut;
  else {
    const ink = new Uint8Array(n); for (let i = 0; i < n; i++) { const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b); ink[i] = 1 - (0.3 * r + 0.59 * g + 0.11 * b) > 0.2 || hi - lo > 0.16 ? 1 : 0; }
    // Pens leave gaps: close them before asking what is outside. Whatever dark thing touches the picture's edge is the table, not the drawing
    const table = flood(border, i => ink[i], w, h); for (let i = 0; i < n; i++) if (table[i]) ink[i] = 0;
    const r = Math.max(1.5, S * 0.009), closed = grow(ink, w, h, r), seeds = [...border]; for (let i = 0; i < n; i++) if (table[i]) seeds.push(i);
    const outside = flood(seeds, i => table[i] || !closed[i], w, h);
    body = shrink(invert(outside), w, h, r); for (let i = 0; i < n; i++) if (ink[i]) body[i] = 1;
  }
  // Anything thinner than a fold can take is left out; the largest shape stays
  const min = S * 0.013, solid = shrink(body, w, h, min), open = grow(solid, w, h, min); let best = null, count = 0, parts = 0; const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (open[i] && !seen[i]) { const one = flood([i], j => open[j], w, h); let c = 0; for (let j = 0; j < n; j++) if (one[j]) { seen[j] = 1; c++; } if (c > n * 0.0012) parts++; if (c > count) { count = c; best = one; } }
  if (!best || count < n * 0.004) return null;
  const out = flood(border, i => !best[i], w, h), full = invert(out); let area = 0, thin = 0; for (let i = 0; i < n; i++) { area += full[i]; if (body[i] && !open[i]) thin++; }
  const edge = border.filter(i => full[i]).length;
  return { mask: full, parts, thin: thin / area, clipped: edge > S * 0.02 };
}

// The mask's outer edge as one smooth loop, counter-clockwise with y up; feet are cut level so the body can stand
export function trace(picture) {
  const { width: w, height: h } = picture, c = clean(picture), s = silhouette(c, w, h); if (!s) return null;
  const W = w + 4, H = h + 4, pad = new Float32Array(W * H); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pad[(y + 2) * W + x + 2] = s.mask[y * w + x];
  const soft = blur(pad, W, H, Math.max(1, Math.max(w, h) * 0.005)), next = new Map(), at = (x, y) => soft[y * W + x];
  // Marching squares at one half, joining edge crossings
  const key = (x, y, d) => (y * W + x) * 2 + d, spot = new Map(), cross = (x, y, d) => { const k = key(x, y, d); if (!spot.has(k)) { const a = at(x, y), b = d ? at(x, y + 1) : at(x + 1, y), t = (0.5 - a) / (b - a); spot.set(k, d ? [x - 1.5, y + t - 1.5] : [x + t - 1.5, y - 1.5]); } return k; };
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = at(x, y) > 0.5, b = at(x + 1, y) > 0.5, c = at(x + 1, y + 1) > 0.5, d = at(x, y + 1) > 0.5; if (a === b && b === c && c === d) continue;
    const T = () => cross(x, y, 0), R = () => cross(x + 1, y, 1), B = () => cross(x, y + 1, 0), L = () => cross(x, y, 1);
    const go = (p, q) => { next.set(p, q); }; // body on the left when y points up
    const code = (a ? 8 : 0) | (b ? 4 : 0) | (c ? 2 : 0) | (d ? 1 : 0);
    switch (code) { case 1: go(B(), L()); break; case 2: go(R(), B()); break; case 3: go(R(), L()); break; case 4: go(T(), R()); break; case 5: go(T(), L()); go(B(), R()); break; case 6: go(T(), B()); break; case 7: go(T(), L()); break;
      case 8: go(L(), T()); break; case 9: go(B(), T()); break; case 10: go(L(), B()); go(R(), T()); break; case 11: go(R(), T()); break; case 12: go(L(), R()); break; case 13: go(B(), R()); break; case 14: go(L(), B()); break; }
  }
  let loop = []; const used = new Set(); for (const k0 of next.keys()) { if (used.has(k0)) continue; const l = []; let k = k0; while (k !== undefined && !used.has(k)) { used.add(k); l.push(spot.get(k)); k = next.get(k); } if (Math.abs(area(l)) > Math.abs(area(loop))) loop = l; }
  // A photo is rarely straight: if the lowest two points are nearly level, turn the drawing until they are
  const mid = [w / 2, h / 2], tilt = lean(loop), turn = swing(tilt, mid); loop = loop.map(turn.level); const bottom = Math.max(...loop.map(p => p[1])), ground = bottom - (bottom - Math.min(...loop.map(p => p[1]))) * 0.022;
  loop = loop.map(([x, y]) => [x, Math.min(y, ground)]); if (area(loop) > 0) loop.reverse(); // y points down here, so counter-clockwise seen with y up is a negative area
  // Where the drawing is busy (an eye, a mouth), so that corners and cuts can keep off it
  const g = new Float32Array(w * h), L = i => c.rgb[i * 3] * 0.3 + c.rgb[i * 3 + 1] * 0.59 + c.rgb[i * 3 + 2] * 0.11; for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const i = y * w + x; g[i] = Math.min(0.5, Math.abs(L(i) - L(i - 1)) + Math.abs(L(i) - L(i - w))); }
  return { loop, busy: blur(g, w, h, Math.max(w, h) * 0.012), width: w, height: h, tilt, mid, parts: s.parts, thin: s.thin, clipped: s.clipped };
}
// level: from the picture to the levelled drawing; back: the other way
export const swing = (tilt, [cx, cy]) => { const c = Math.cos(tilt), s = Math.sin(tilt); return { level: ([x, y]) => [cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c], back: ([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c] }; };
function lean(loop) { // the angle of the floor it would rest on, 0 if that is far from level
  const xs = loop.map(p => p[0]), left = Math.min(...xs), width = Math.max(...xs) - left; let sx = 0, m = 0; loop.forEach((a, i) => { const b = loop[(i + 1) % loop.length], c = a[0] * b[1] - b[0] * a[1]; sx += (a[0] + b[0]) * c; m += c; }); const cx = sx / (3 * m);
  let best = 0, low = -Infinity; for (let k = -14; k <= 14; k++) { const a = k * Math.PI / 180 / 1.4, c = Math.cos(a), s = Math.sin(a), y = p => p[1] * c - p[0] * s; let floor = -Infinity; for (const p of loop) floor = Math.max(floor, y(p)); const on = loop.filter(p => y(p) > floor - 0.012 * width), from = Math.min(...on.map(p => p[0])), to = Math.max(...on.map(p => p[0])), good = from < cx && to > cx ? (to - from) / width - 0.012 * Math.abs(k) : -1; if (good > low + 1e-9 && good > 0.2) { low = good; best = a; } }
  return best;
}
export const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

/* ---------- Few corners, well placed ---------- */
const tri = (a, b, c) => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cut = (a, b, c, d) => tri(a, b, c) * tri(a, b, d) < 0 && tri(c, d, a) * tri(c, d, b) < 0;
function thinOut(loop, keep, shortest, ground) { // Visvalingam: drop the corner that changes the area least, never crossing the outline
  const p = loop.map(v => [...v]), level = v => Math.abs(v[1] - ground) < 1e-6;
  const cost = i => { const n = p.length, a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], corner = level(b) && !(level(a) && level(c)); const s = Math.abs(tri(a, b, c)), near = Math.min(dist(a, b), dist(b, c)); return (corner ? 1e6 : 1) * s * Math.min(1, near / shortest) ** 2; };
  const clear = i => { const n = p.length, a = p[(i + n - 1) % n], b = p[(i + 1) % n]; for (let j = 0; j < n; j++) { const k = (j + 1) % n; if (j === i || k === i || p[j] === a || p[k] === a || p[j] === b || p[k] === b) continue; if (cut(a, b, p[j], p[k])) return false; } return true; };
  const costs = p.map((_, i) => cost(i));
  while (p.length > 8) {
    const order = [...costs.keys()].sort((a, b) => costs[a] - costs[b]), short = p.some((v, i) => dist(v, p[(i + 1) % p.length]) < shortest * 0.8); if (p.length <= keep && !short) break;
    const i = p.length > keep ? order.find(clear) : order.filter(i => { const n = p.length; return Math.min(dist(p[i], p[(i + 1) % n]), dist(p[i], p[(i + n - 1) % n])) < shortest * 0.8; }).find(clear); if (i === undefined) break;
    p.splice(i, 1); costs.splice(i, 1); const n = p.length; for (const k of [(i + n - 1) % n, i % n]) costs[k] = cost(k);
  }
  return p;
}

// Straight edges cut across the curves they replace: shift them so they take away about as much as they add
function settle(loop, p, ground) {
  const n = p.length, level = v => Math.abs(v[1] - ground) < 1e-6, at = p.map(v => { let b = 0, d = Infinity; loop.forEach((q, i) => { const e = dist(q, v); if (e < d) { d = e; b = i; } }); return b; });
  const push = p.map((a, i) => { const b = p[(i + 1) % n], l = dist(a, b), m = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; let s = 0, c = 0; for (let k = at[i]; k !== at[(i + 1) % n]; k = (k + 1) % loop.length) { s += (loop[k][0] - a[0]) * m[0] + (loop[k][1] - a[1]) * m[1]; c++; } const o = level(a) && level(b) ? 0 : 0.8 * s / Math.max(1, c); return [m[0], m[1], o]; });
  const out = p.map((v, i) => { const a = push[(i + n - 1) % n], b = push[i], det = a[0] * b[1] - a[1] * b[0], most = 0.35 * Math.min(dist(v, p[(i + 1) % n]), dist(v, p[(i + n - 1) % n])); let d = Math.abs(det) > 0.35 ? [(a[2] * b[1] - b[2] * a[1]) / det, (a[0] * b[2] - b[0] * a[2]) / det] : [(a[0] * a[2] + b[0] * b[2]) / 2, (a[1] * a[2] + b[1] * b[2]) / 2]; const l = Math.hypot(...d); if (l > most) d = d.map(x => x * most / l); return level(v) ? v : [v[0] + d[0], Math.max(ground, v[1] + d[1])]; });
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if ((j + 1) % n !== i && cut(out[i], out[(i + 1) % n], out[j], out[(j + 1) % n])) return p;
  return out;
}

/* ---------- Triangles between the corners ---------- */
const inCircle = (a, b, c, d) => { const m = [a, b, c].map(p => { const x = p[0] - d[0], y = p[1] - d[1]; return [x, y, x * x + y * y]; }); return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]) > 1e-9; };
// Constrained Delaunay: clip ears off the outline, drop the inner points in, then flip every edge that isn't the outline until it is Delaunay
export function triangulate(rim, inner) {
  const pts = [...rim, ...inner], left = rim.map((_, i) => i), T = [];
  while (left.length > 3) {
    let best = -1, score = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const a = left[(i + left.length - 1) % left.length], b = left[i], c = left[(i + 1) % left.length], s = tri(pts[a], pts[b], pts[c]); if (s <= 1e-9) continue;
      if (left.some(j => j !== a && j !== b && j !== c && tri(pts[a], pts[b], pts[j]) >= -1e-9 && tri(pts[b], pts[c], pts[j]) >= -1e-9 && tri(pts[c], pts[a], pts[j]) >= -1e-9)) continue;
      const q = s / (dist(pts[a], pts[c]) ** 2); if (q > score) { score = q; best = i; }
    }
    if (best < 0) return null; const n = left.length; T.push([left[(best + n - 1) % n], left[best], left[(best + 1) % n]]); left.splice(best, 1);
  }
  T.push([...left]);
  for (let k = rim.length; k < pts.length; k++) {
    const home = () => T.findIndex(t => [0, 1, 2].every(e => tri(pts[t[e]], pts[t[(e + 1) % 3]], pts[k]) > 1e-6)); let i = home();
    for (let n = 1; i < 0 && n < 4; n++) { pts[k] = [pts[k][0] + 0.011 * n, pts[k][1] + 0.007 * n]; i = home(); } if (i < 0) continue; // a point right on an edge: nudge it off
    const [a, b, c] = T[i]; T.splice(i, 1, [a, b, k], [b, c, k], [c, a, k]); legalise(T, pts, rim.length);
  }
  legalise(T, pts, rim.length); return T;
}
function legalise(T, pts, R) {
  for (let round = 0; round < 400; round++) {
    const E = new Map(); let flipped = false;
    for (let t = 0; t < T.length && !flipped; t++) for (let e = 0; e < 3; e++) {
      const a = T[t][e], b = T[t][(e + 1) % 3], other = E.get(b * 4096 + a); E.set(a * 4096 + b, [t, T[t][(e + 2) % 3]]); if (!other || (a < R && b < R && (Math.abs(a - b) === 1 || Math.abs(a - b) === R - 1))) continue;
      const c = T[t][(e + 2) % 3], [u, d] = other; if (tri(pts[c], pts[a], pts[d]) <= 1e-9 || tri(pts[c], pts[d], pts[b]) <= 1e-9) continue;
      if (inCircle(pts[a], pts[b], pts[c], pts[d])) { T[t] = [c, a, d]; T[u] = [c, d, b]; flipped = true; break; }
    }
    if (!flipped) return;
  }
}

/* ---------- The solid ---------- */
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
// size: the longer side in mm; puff: 0 (a biscuit) to 1.3 (a balloon)
export function build(traced, { size = 180, detail = 'medium', puff = 0.8 } = {}) {
  const { loop, busy } = traced, D = DETAIL[detail]; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of loop) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = size / Math.max(x1 - x0, y1 - y0), mx = (x0 + x1) / 2, mm = ([x, y]) => [(x - mx) * k, (y1 - y) * k], turn = swing(traced.tilt || 0, traced.mid || [0, 0]), back = ([x, y]) => turn.back([x / k + mx, y1 - y / k]), width = (x1 - x0) * k, height = (y1 - y0) * k;
  const smooth = loop.map(mm), rim = settle(smooth, thinOut(smooth, D.rim, Math.max(7, size * 0.045), 0), 0), R = rim.length;
  // How deep inside the outline every cell lies, and how high a soap film would rise there
  const G = 160, step = size / G, gw = Math.ceil(width / step) + 4, gh = Math.ceil(height / step) + 4, X = i => (i - 2 + 0.5) * step - width / 2, Y = j => (j - 2 + 0.5) * step, mask = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) mask[j * gw + i] = inside(rim, X(i), Y(j)) ? 1 : 0;
  const deep = distance(mask, gw, gh).map(v => v * step), film = new Float64Array(gw * gh);
  for (let round = 0; round < 500; round++) for (let odd = 0; odd < 2; odd++) for (let j = 1; j < gh - 1; j++) for (let i = 1 + ((j + odd) & 1); i < gw - 1; i += 2) { const q = j * gw + i; if (mask[q]) film[q] += 1.93 * ((film[q - 1] + film[q + 1] + film[q - gw] + film[q + gw] + step * step) / 4 - film[q]); }
  const cell = (x, y) => Math.max(0, Math.min(gh - 1, Math.round(y / step + 1.5))) * gw + Math.max(0, Math.min(gw - 1, Math.round((x + width / 2) / step + 1.5)));
  // Peaks: the deepest cell first, then the deepest one far enough from it, along the middle of every limb
  const fuss = (x, y) => { const [u, v] = back([x, y]); return busy[Math.max(0, Math.min(traced.height - 1, Math.round(v))) * traced.width + Math.max(0, Math.min(traced.width - 1, Math.round(u)))] || 0; };
  const calm = q => { let best = q, least = Infinity; const n = Math.round(deep[q] * 0.5 / step); for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) { const o = q + j * gw + i, far = Math.hypot(i, j) / (n || 1); if (far > 1 || !(deep[o] > deep[q] * 0.62)) continue; const c = fuss(X(o % gw), Y(o / gw | 0)) + 0.012 * far; if (c < least) { least = c; best = o; } } return best; };
  const inner = [], reach = Math.max(8, size * 0.05), order = [...mask.keys()].filter(q => mask[q] && deep[q] > reach * 0.8).sort((a, b) => deep[b] - deep[a]);
  const ridge = q => { const gx = (deep[q + 1] - deep[q - 1]) / (2 * step), gy = (deep[q + gw] - deep[q - gw]) / (2 * step); return Math.hypot(gx, gy) < 0.8; };
  for (const q of order) { if (!ridge(q)) continue; let p = [X(q % gw), Y(q / gw | 0)], d = deep[q]; if (inner.every(o => dist(o, p) > D.near * Math.max(d, 0.75 * o[2]) + reach * 0.3)) { const c = calm(q); p = [X(c % gw), Y(c / gw | 0)]; inner.push([...p, deep[c]]); } }
  // A broad body needs more than its spine to look round
  for (const q of order) { const p = [X(q % gw), Y(q / gw | 0)], d = deep[q]; if (d > size * D.wide * 0.55 && inner.every(o => dist(o, p) > size * D.wide)) inner.push([...p, d]); }
  const T = triangulate(rim, inner); if (!T) return null;
  // The band is wide by a body and narrow by a leg: a third of the local radius, found by climbing inwards from the rim
  const half = rim.map((p, i) => { const a = rim[(i + R - 1) % R], b = rim[(i + 1) % R], l = dist(a, b) || 1, n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; let best = 0; for (let s = step; s < size / 2; s += step) { const x = p[0] + n[0] * s, y = p[1] + n[1] * s, q = cell(x, y); if (!mask[q] || deep[q] < best - step) break; best = Math.max(best, deep[q]); } return best; });
  let t = half.map(r => Math.max(size * 0.026, 0.36 * r)); for (let n = 0; n < 2; n++) t = t.map((v, i) => (t[(i + R - 1) % R] + 2 * v + t[(i + 1) % R]) / 4);
  const floor = Math.max(...rim.map((p, i) => 0), height * 0.075); rim.forEach((p, i) => { if (p[1] < 1e-6 && width > 0) t[i] = Math.max(t[i], Math.min(floor, t[i] * 2.2)); }); // splayed feet
  const rise = inner.map(([x, y, d]) => { const q = cell(x, y); return Math.max(size * 0.026, 0.36 * d) + puff * Math.sqrt(4 * Math.max(0, film[q])) * 0.72; });
  // Corners: rim front, rim back, peaks front, peaks back. Front is +z
  const V = [...rim.map((p, i) => [...p, t[i]]), ...rim.map((p, i) => [...p, -t[i]]), ...inner.map((p, i) => [p[0], p[1], rise[i]]), ...inner.map((p, i) => [p[0], p[1], -rise[i]])], N = inner.length;
  const front = i => i < R ? i : i + R, rear = i => i < R ? i + R : i + R + N, F = [];
  for (const f of T) F.push({ part: 'left', v: f.map(front) }); for (const f of T) F.push({ part: 'right', v: f.map(rear).reverse() });
  for (let i = 0; i < R; i++) { const j = (i + 1) % R; F.push({ part: 'band', rim: i, v: [i, i + R, j + R, j] }); }
  // Where each corner takes its colour in the picture. The band takes it from a little way in, past the pen line
  const uv = V.map(p => back(p)), inset = rim.map((p, i) => { const a = rim[(i + R - 1) % R], b = rim[(i + 1) % R], l = dist(a, b) || 1, n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], s = Math.min(half[i] * 0.45, size * 0.035); const q = [p[0] + n[0] * s, p[1] + n[1] * s]; return back(mask[cell(...q)] ? q : p); });
  return { V, F, R, N, T, uv, inset, fuss: F.map(f => f.v.map((a, e) => { const b = f.v[(e + 1) % f.v.length]; let s = 0; for (let k = 1; k < 8; k++) s += fuss(V[a][0] + (V[b][0] - V[a][0]) * k / 8, V[a][1] + (V[b][1] - V[a][1]) * k / 8); return s / 7; })), width, height, depth: 2 * Math.max(...t, ...rise), size, scale: k, stand: balance(V, F, rim, t) };
}

// Would it stand? The paper's centre of mass against the feet; if not, where to tie the thread
function balance(V, F, rim, t) {
  let m = 0, cx = 0, cy = 0; const add = (a, b, c) => { const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]), s = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; m += s; cx += s * (a[0] + b[0] + c[0]) / 3; cy += s * (a[1] + b[1] + c[1]) / 3; };
  for (const { v } of F) for (let k = 2; k < v.length; k++) add(V[v[0]], V[v[k - 1]], V[v[k]]);
  cx /= m; cy /= m; const foot = []; rim.forEach((p, i) => { const q = rim[(i + 1) % rim.length]; if (p[1] < 1e-6 && q[1] < 1e-6) foot.push([p[0], t[i]], [q[0], t[(i + 1) % rim.length]]); });
  const xs = foot.map(f => f[0]), from = Math.min(...xs), to = Math.max(...xs), side = Math.max(0, ...foot.map(f => f[1])), margin = foot.length ? Math.min(cx - from, to - cx) : -Infinity;
  let tie = [cx, 0], edge = 0; rim.forEach((p, i) => { const j = (i + 1) % rim.length, q = rim[j]; if ((p[0] - cx) * (q[0] - cx) <= 0 && p[0] !== q[0]) { const s = (cx - p[0]) / (q[0] - p[0]), y = p[1] + (q[1] - p[1]) * s; if (y > tie[1]) { tie = [cx, y]; edge = i; } } });
  return { ok: margin > cy * 0.09 && side > cy * 0.05, margin, side, centre: [cx, cy], feet: foot, tie, tieEdge: edge, area: m };
}
