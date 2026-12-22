// Bent Light's optics: from a picture to the glass that casts it, and an independent check by tracing rays through the glass.
// Pure functions on typed arrays, no DOM: the page's worker and the node tests both load this file.
//
// 1. transport: where must each ray land so that the light piles up like the picture? Of all ways to move even light onto the
//    picture, the one that moves it least is the gradient of a convex function u, with det D²u = even light / picture at ∇u.
//    That is the Monge–Ampère equation. It never lets rays cross, which is what makes a smooth lens possible.
// 2. relief: the thickness whose slopes bend each ray to its landing place, by Snell's law.
// 3. trace: follows rays through the finished surface and counts where they land.
// Lengths are millimetres. Grids are n × n cell centres, row by row; the picture square and the lens square are the same size.

export const SUN_RADIUS = 0.2665 * Math.PI / 180; // the sun is a disc, not a point: every ray is a cone this wide

/* ---------- Cosine transform (for the Poisson equation with straight edges) ---------- */
function plan(n) {
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n), wc = new Float64Array(n), ws = new Float64Array(n);
  for (let k = 0; k < n / 2; k++) { cos[k] = Math.cos(2 * Math.PI * k / n); sin[k] = -Math.sin(2 * Math.PI * k / n); }
  const bits = Math.log2(n);
  for (let k = 0; k < n; k++) { let r = 0; for (let b = 0; b < bits; b++) r |= (k >> b & 1) << (bits - 1 - b); rev[k] = r; wc[k] = Math.cos(Math.PI * k / (2 * n)); ws[k] = Math.sin(Math.PI * k / (2 * n)); }
  return { n, cos, sin, rev, wc, ws, re: new Float64Array(n), im: new Float64Array(n), a: new Float64Array(n), b: new Float64Array(n) };
}
function fft({ n, cos, sin, rev, re, im, a, b }) { // reads a + ib, leaves the transform in re + i im
  for (let k = 0; k < n; k++) { re[k] = a[rev[k]]; im[k] = b[rev[k]]; }
  for (let len = 2; len <= n; len *= 2) {
    const half = len / 2, step = n / len;
    for (let i = 0; i < n; i += len) for (let j = 0, t = 0; j < half; j++, t += step) {
      const p = i + j, q = p + half, x = re[q] * cos[t] - im[q] * sin[t], y = re[q] * sin[t] + im[q] * cos[t];
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}
// One line forward (DCT-II) or back, through a complex FFT of the same length (Makhoul 1980)
function forward(P, line) {
  const { n, a, b, re, im, wc, ws } = P;
  for (let k = 0; k < n / 2; k++) { a[k] = line[2 * k]; a[n - 1 - k] = line[2 * k + 1]; }
  b.fill(0); fft(P);
  for (let k = 0; k < n; k++) line[k] = re[k] * wc[k] + im[k] * ws[k];
}
function backward(P, line) {
  const { n, a, b, re, wc, ws } = P;
  // The conjugate spectrum through the forward FFT gives the inverse; the line is real
  for (let k = 0; k < n; k++) { const x = line[k], y = k ? line[n - k] : 0; a[k] = x * wc[k] + y * ws[k]; b[k] = -(x * ws[k] - y * wc[k]); }
  fft(P);
  for (let k = 0; k < n / 2; k++) { line[2 * k] = re[k] / n; line[2 * k + 1] = re[n - 1 - k] / n; }
}
// Solves Δv = f with zero slope across the edges, in place; the mean of f is dropped and v has mean zero
export function poisson(f, n, h) {
  const P = plan(n), line = new Float64Array(n), lam = Float64Array.from({ length: n }, (_, k) => 2 * (Math.cos(Math.PI * k / n) - 1) / (h * h));
  const pass = op => {
    for (let j = 0; j < n; j++) { const row = f.subarray(j * n, j * n + n); op(P, row); }
    for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) line[j] = f[j * n + i]; op(P, line); for (let j = 0; j < n; j++) f[j * n + i] = line[j]; }
  };
  pass(forward);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) f[j * n + i] = i || j ? f[j * n + i] / (lam[i] + lam[j]) : 0;
  pass(backward);
  return f;
}

/* ---------- The picture as an amount of light ---------- */
// pixels: linear luminance 0–1 on an m × m grid. dark: how much light the blackest parts keep, as a share of the whitest.
// Returns n × n light per cell with mean 1
export function target(pixels, m, n, dark = 0.12) {
  const out = new Float64Array(n * n), s = m / n;
  let sum = 0, top = 1e-6;
  for (const p of pixels) top = Math.max(top, p);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let v = 0, w = 0;
    if (s >= 1) { for (let y = Math.floor(j * s); y < (j + 1) * s; y++) for (let x = Math.floor(i * s); x < (i + 1) * s; x++) { v += pixels[y * m + x]; w++; } v /= w; }
    else v = sample(pixels, m, (i + 0.5) * s - 0.5, (j + 0.5) * s - 0.5);
    sum += out[j * n + i] = dark + (1 - dark) * v / top;
  }
  for (let k = 0; k < out.length; k++) out[k] *= n * n / sum;
  return out;
}
function sample(a, n, x, y) { // bilinear, in cell units, held at the edges
  x = Math.min(n - 1, Math.max(0, x)); y = Math.min(n - 1, Math.max(0, y));
  const i = Math.min(n - 2, x | 0), j = Math.min(n - 2, y | 0), u = x - i, v = y - j, k = j * n + i;
  return (a[k] * (1 - u) + a[k + 1] * u) * (1 - v) + (a[k + n] * (1 - u) + a[k + n + 1] * u) * v;
}

/* ---------- 1. Transport ---------- */
// The unit square throughout. u = |x|²/2 + v, so v is how far the map strays from "straight through", and its slope is zero
// across the edges because edges must land on edges. Fixed-point iteration after Benamou, Froese & Oberman (2010), coarse to fine.
export function transport(pixels, m, n, { dark, onProgress = () => {}, steps = [160, 90, 60, 40] } = {}) {
  const sizes = []; for (let s = n; s >= 64 && sizes.length < steps.length; s /= 2) sizes.unshift(s);
  const total = sizes.reduce((s, q, k) => s + steps[k] * q * q, 0);
  let v = null, size = 0, done = 0, error = 1;
  sizes.forEach((q, level) => {
    v = v ? resize(v, size, q) : new Float64Array(q * q); size = q;
    const g = target(pixels, m, q, dark), h = 1 / q, h2 = h * h, rhs = new Float64Array(q * q);
    for (let it = 0; it < steps[level]; it++) {
      let mean = 0, off = 0;
      for (let j = 0; j < q; j++) {
        const up = j ? -q : 0, dn = j < q - 1 ? q : 0;
        for (let i = 0; i < q; i++) {
          const k = j * q + i, l = i ? -1 : 0, r = i < q - 1 ? 1 : 0, c = v[k];
          const xx = 1 + (v[k + l] - 2 * c + v[k + r]) / h2, yy = 1 + (v[k + up] - 2 * c + v[k + dn]) / h2;
          const xy = (v[k + dn + r] - v[k + dn + l] - v[k + up + r] + v[k + up + l]) / (4 * h2);
          const gx = (v[k + r] - v[k + l]) / (2 * h2), gy = (v[k + dn] - v[k + up]) / (2 * h2); // displacement in cells
          const want = 1 / sample(g, q, i + gx, j + gy), a = xx + yy, det = xx * yy - xy * xy;
          off += Math.abs(det / want - 1);
          mean += rhs[k] = Math.sqrt(Math.max(1e-6, a * a + 2 * (want - det))) - 2;
        }
      }
      mean /= q * q; error = off / (q * q);
      for (let k = 0; k < rhs.length; k++) rhs[k] -= mean;
      poisson(rhs, q, h); v.set(rhs);
      done += q * q; if (it % 4 === 3) onProgress(done / total);
    }
  });
  return { v, n, error };
}
function resize(a, m, n) { const o = new Float64Array(n * n), s = m / n; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) o[j * n + i] = sample(a, m, (i + 0.5) * s - 0.5, (j + 0.5) * s - 0.5); return o; }

/* ---------- 2. Relief ---------- */
// Light enters square through the flat face and is bent once, leaving the shaped face. throwMm runs from the flat face to the picture.
// Returns the thickness at each cell centre, thinnest part = base
export function relief({ v, n }, { size, throwMm, index, base = 2 }) {
  const h = size / n, t = new Float64Array(n * n).fill(base), dx = new Float64Array(n * n), dy = new Float64Array(n * n), gx = new Float64Array(n * n), gy = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    dx[k] = (v[j * n + Math.min(n - 1, i + 1)] - v[j * n + Math.max(0, i - 1)]) * n / 2 * size;
    dy[k] = (v[Math.min(n - 1, j + 1) * n + i] - v[Math.max(0, j - 1) * n + i]) * n / 2 * size;
  }
  for (let pass = 0; pass < 6; pass++) { // a deeper spot sits nearer the picture, so its slope depends on the depth: repeat until it settles
    for (let k = 0; k < t.length; k++) {
      const drop = throwMm - t[k], l = Math.hypot(dx[k], dy[k], drop), s = index - drop / l;
      gx[k] = dx[k] / l / s; gy[k] = dy[k] / l / s;
    }
    let low = Infinity;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { // slopes across the edges are zero, so differences of face averages
      const k = j * n + i, e = i < n - 1 ? (gx[k] + gx[k + 1]) / 2 : 0, w = i ? (gx[k] + gx[k - 1]) / 2 : 0, s = j < n - 1 ? (gy[k] + gy[k + n]) / 2 : 0, u = j ? (gy[k] + gy[k - n]) / 2 : 0;
      t[k] = (e - w + s - u) / h;
    }
    poisson(t, n, h);
    for (const q of t) low = Math.min(low, q);
    for (let k = 0; k < t.length; k++) t[k] += base - low;
  }
  return t;
}

/* ---------- 3. Glass ---------- */
// The solid as triangles: the shaped face through every corner of a cells × cells grid, a flat face, four walls.
// Corner heights: the average of the cells around them. Returns flat [x, y, z] × 3 per triangle, z = 0 on the flat face, shaped face up,
// mirrored left to right so that the solid, turned shaped face down over the picture, casts it the right way round
export function solid(t, n, size, cells = n) {
  const c = corners(t, n, cells), N = cells + 1, h = size / cells, out = new Float32Array((cells * cells * 2 + cells * 12) * 9);
  let o = 0;
  const put = (...p) => { for (const q of p) out[o++] = q; }, X = i => size - i * h, Y = j => size - j * h; // rows run down the picture
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const a = [X(i), Y(j), c[j * N + i]], b = [X(i + 1), Y(j), c[j * N + i + 1]], d = [X(i), Y(j + 1), c[(j + 1) * N + i]], e = [X(i + 1), Y(j + 1), c[(j + 1) * N + i + 1]];
    put(...a, ...b, ...e, ...a, ...e, ...d);
  }
  const mid = [size / 2, size / 2, 0];
  const wall = (p, q) => { put(...p, ...q, p[0], p[1], 0, ...q, q[0], q[1], 0, p[0], p[1], 0); put(p[0], p[1], 0, q[0], q[1], 0, ...mid); };
  const at = (i, j) => [X(i), Y(j), c[j * N + i]];
  for (let k = 0; k < cells; k++) { wall(at(k + 1, 0), at(k, 0)); wall(at(k, cells), at(k + 1, cells)); wall(at(0, k), at(0, k + 1)); wall(at(cells, k + 1), at(cells, k)); }
  return out.subarray(0, o);
}
export function corners(t, n, cells = n) {
  const N = cells + 1, s = n / cells, c = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) c[j * N + i] = sample(t, n, i * s - 0.5, j * s - 0.5);
  return c;
}
export function stl(tris, name = 'Bent Light') { // binary STL, millimetres
  const count = tris.length / 9, buf = new ArrayBuffer(84 + count * 50), d = new DataView(buf);
  new TextEncoder().encodeInto(name.slice(0, 79), new Uint8Array(buf)); d.setUint32(80, count, true);
  for (let k = 0, o = 84; k < count; k++, o += 50) {
    const p = tris.subarray(k * 9, k * 9 + 9), n = normal(p);
    for (let i = 0; i < 3; i++) d.setFloat32(o + i * 4, n[i], true);
    for (let i = 0; i < 9; i++) d.setFloat32(o + 12 + i * 4, p[i], true);
  }
  return buf;
}
function normal(p) {
  const a = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], b = [p[6] - p[0], p[7] - p[1], p[8] - p[2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n) || 1;
  return n.map(v => v / l);
}
export function volume(tris) { let v = 0; for (let k = 0; k < tris.length; k += 9) { const [a, b, c, d, e, f, g, h, i] = tris.subarray(k, k + 9); v += a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); } return v / 6; } // mm³

/* ---------- The check: rays through the solid ---------- */
// Knows nothing about the solver. Drops rays × rays parallel rays on the flat face, finds the triangle each leaves through, refracts it
// there by Snell's law and counts it on a wall `distance` from the flat face. sun: spread each ray over the sun's disc.
// Returns pix × pix light on the lens's own square (1 = as bright as with no lens), as seen from the light's side
export function trace(tris, cells, { size, index, distance, rays = 1024, pix = 256, sun = true }) {
  const out = new Float64Array(pix * pix), h = size / cells, per = pix * pix / (rays * rays), random = dice(1);
  for (let b = 0; b < rays; b++) for (let a = 0; a < rays; a++) {
    // Back to picture coordinates: x right, y down, from the solid's mirrored ones
    const x = (a + frac((b + 1) * 0.618034)) / rays * size, y = (b + 0.5) / rays * size, i = Math.min(cells - 1, x / h | 0), j = Math.min(cells - 1, y / h | 0), u = x / h - i, w = y / h - j;
    const p = tris.subarray((j * cells + i) * 18 + (u > w ? 0 : 9)), m = normal(p); // two triangles per cell, split from its first corner
    const z = p[2] - (m[0] * (size - x - p[0]) + m[1] * (size - y - p[1])) / m[2];
    // Ray goes along +z in the solid's frame. Refract out of the glass: r = n·i + (cosₜ − n·cosᵢ)·m
    let ix = 0, iy = 0, iz = 1;
    if (sun) { const r = Math.sqrt(random()) * SUN_RADIUS / index, f = 2 * Math.PI * random(); ix = r * Math.cos(f); iy = r * Math.sin(f); iz = Math.sqrt(1 - ix * ix - iy * iy); }
    const ci = ix * m[0] + iy * m[1] + iz * m[2], k = 1 - index * index * (1 - ci * ci);
    if (k < 0) continue; // trapped by total internal reflection
    const f = Math.sqrt(k) - index * ci, rx = index * ix + f * m[0], ry = index * iy + f * m[1], rz = index * iz + f * m[2], s = (distance - z) / rz;
    const X = Math.floor((x - rx * s) / size * pix), Y = Math.floor((y - ry * s) / size * pix);
    if (X >= 0 && Y >= 0 && X < pix && Y < pix) out[Y * pix + X] += per;
  }
  return out;
}
const frac = v => v - Math.floor(v);
const dice = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; // mulberry32: the same rays every time

// How alike two pictures are: Pearson correlation
export function match(a, b) {
  let ma = 0, mb = 0; for (let k = 0; k < a.length; k++) { ma += a[k]; mb += b[k]; } ma /= a.length; mb /= a.length;
  let ab = 0, aa = 0, bb = 0; for (let k = 0; k < a.length; k++) { const x = a[k] - ma, y = b[k] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return ab / Math.sqrt(aa * bb || 1);
}

// Gaussian blur, sigma in cells, held at the edges
export function blur(a, n, sigma) {
  const r = Math.max(1, Math.ceil(sigma * 2.5)), w = Array.from({ length: 2 * r + 1 }, (_, k) => Math.exp(-((k - r) ** 2) / (2 * sigma * sigma))), s = w.reduce((x, y) => x + y);
  const pass = (src, di, dj) => {
    const o = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let v = 0; for (let k = -r; k <= r; k++) v += w[k + r] * src[Math.min(n - 1, Math.max(0, j + k * dj)) * n + Math.min(n - 1, Math.max(0, i + k * di))]; o[j * n + i] = v / s; }
    return o;
  };
  return pass(pass(a, 1, 0), 0, 1);
}
