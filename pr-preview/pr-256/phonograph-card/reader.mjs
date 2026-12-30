// Paper to card: find the four corner records, straighten the view, then measure the line against its own rails.
// Works on any grey image { data, width, height } at any angle. Returns null when there is no card in sight.
import { TRACKS, TRACK_X, TRACK_H, TRACK_COLS, COL, COLS, RAIL_X0, RAIL_X1, RECORDS, RECORD_R, START_X, CARD_W, CARD_H,
  trackTop, mmToPitch, mmToLevel, THIN, blankCard } from './card.mjs';

export function toGrey(rgba, width, height) {
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 151 + rgba[i * 4 + 2] * 28) >> 8;
  return { data, width, height };
}

function shrink(img, max) {
  const k = Math.ceil(Math.max(img.width, img.height) / max);
  if (k <= 1) return { ...img, k: 1 };
  const width = Math.floor(img.width / k), height = Math.floor(img.height / k), data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let s = 0;
    for (let j = 0; j < k; j++) for (let i = 0, o = (y * k + j) * img.width + x * k; i < k; i++) s += img.data[o + i];
    data[y * width + x] = s / (k * k);
  }
  return { data, width, height, k };
}

// Dark against its own neighbourhood, so a shadow across the card doesn't matter
function threshold({ data, width: w, height: h }) {
  const sum = new Float64Array((w + 1) * (h + 1)), r = Math.max(8, Math.round(Math.max(w, h) / 14)), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) { row += data[y * w + x]; sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row; }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = data[y * w + x] < mean * .8 - 2 ? 1 : 0;
    }
  }
  return out;
}

// Ring, groove, disc, groove, ring: any line through the middle of a record crosses dark and light as 1:1:3:1:1
function isRecord(r) {
  const m = (r[0] + r[1] + r[2] + r[3] + r[4]) / 7;
  return m >= 1 && [0, 1, 3, 4].every(i => Math.abs(r[i] - m) < m * .65 + .5) && Math.abs(r[2] - 3 * m) < m * 1.2 + .5;
}

// The five runs through (x, y) along one axis, or null
function cross(bin, w, h, x, y, dx, dy, limit) {
  const at = k => { const X = x + dx * k, Y = y + dy * k; return X < 0 || Y < 0 || X >= w || Y >= h ? -1 : bin[Y * w + X]; };
  if (at(0) !== 1) return null;
  const arm = s => {
    const runs = [0, 0, 0];
    let k = s;
    for (let i = 0; i < 3; i++) while (at(k) === (i === 1 ? 0 : 1)) { if (++runs[i] > limit) return null; k += s; }
    return runs[1] && runs[2] ? runs : null;
  };
  const a = arm(-1), b = arm(1);
  if (!a || !b) return null;
  const runs = [a[2], a[1], a[0] + b[0] + 1, b[1], b[2]];
  return isRecord(runs) ? { size: runs[0] + runs[1] + runs[2] + runs[3] + runs[4], shift: (b[0] - a[0]) / 2 } : null;
}

function findRecords(img) {
  const { width: w, height: h, data } = img, bin = threshold(img), found = [];
  for (let y = 1; y < h - 1; y++) {
    const runs = [0, 0, 0, 0, 0];
    let state = 0, len = 0;
    for (let x = 0; x <= w; x++) {
      const v = x < w ? bin[y * w + x] : 1 - state;
      if (v === state) { len++; continue; }
      runs.shift(); runs.push(len);
      if (state === 1 && isRecord(runs)) {
        const size = runs[0] + runs[1] + runs[2] + runs[3] + runs[4];
        let cx = Math.round(x - runs[4] - runs[3] - runs[2] / 2 - .5), cy = y;
        const v1 = cross(bin, w, h, cx, cy, 0, 1, size);
        if (v1) {
          cy = Math.round(cy + v1.shift);
          const h1 = cross(bin, w, h, cx, cy, 1, 0, size * 2);
          if (h1 && Math.max(h1.size, v1.size) < 2.6 * Math.min(h1.size, v1.size)) {
            cx = Math.round(cx + h1.shift);
            const twin = found.find(p => Math.hypot(p.x - cx, p.y - cy) < size * .4);
            if (twin) twin.hits++;
            else found.push({ x: cx, y: cy, size: (h1.size + v1.size) / 2, w: h1.size, h: v1.size, hits: 1 });
          }
        }
      }
      state = v; len = 1;
    }
  }
  // Centre of the middle disc to a fraction of a pixel, weighted by how dark each pixel is
  for (const p of found) {
    const rx = p.w * 2 / 7, ry = p.h * 2 / 7;
    for (let pass = 0; pass < 2; pass++) {
      let s = 0, sx = 0, sy = 0, light = 0;
      const each = fn => {
        for (let y = Math.max(0, Math.ceil(p.y - ry)); y <= Math.min(h - 1, p.y + ry); y++)
          for (let x = Math.max(0, Math.ceil(p.x - rx)); x <= Math.min(w - 1, p.x + rx); x++)
            if (((x - p.x) / rx) ** 2 + ((y - p.y) / ry) ** 2 <= 1) fn(x, y, data[y * w + x]);
      };
      each((x, y, v) => { if (v > light) light = v; });
      each((x, y, v) => { const d = light - v; s += d; sx += d * x; sy += d * y; });
      if (s) { p.x = sx / s; p.y = sy / s; }
    }
  }
  return found.sort((a, b) => b.hits * b.size - a.hits * a.size).slice(0, 12);
}

// Card millimetres to image pixels, from four matching points
export function homography(from, to) {
  const m = [];
  from.forEach(([x, y], i) => {
    const [X, Y] = to[i];
    m.push([x, y, 1, 0, 0, 0, -x * X, -y * X, X], [0, 0, 0, x, y, 1, -x * Y, -y * Y, Y]);
  });
  for (let i = 0; i < 8; i++) {
    let p = i;
    for (let r = i + 1; r < 8; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    [m[i], m[p]] = [m[p], m[i]];
    if (Math.abs(m[i][i]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) {
      if (r === i) continue;
      const k = m[r][i] / m[i][i];
      for (let c = i; c < 9; c++) m[r][c] -= k * m[i][c];
    }
  }
  const h = m.map((r, i) => r[8] / r[i]);
  return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
}

function sampler({ data, width: w, height: h }, map) {
  return (mx, my) => {
    const [x, y] = map(mx, my);
    if (!(x >= 0 && y >= 0 && x < w - 1 && y < h - 1)) return 255;
    const x0 = x | 0, y0 = y | 0, u = x - x0, v = y - y0, i = y0 * w + x0;
    return (data[i] * (1 - u) + data[i + 1] * u) * (1 - v) + (data[i + w] * (1 - u) + data[i + w + 1] * u) * v;
  };
}

const RAILS = Array.from({ length: TRACKS }, (_, t) => [trackTop(t), trackTop(t) + TRACK_H]).flat();
// How much this looks like the card the right way up: all eight rails in their places, start arrows only on the left. 0 to 1.
function fit(look) {
  let keys = 0;
  for (let t = 0; t < TRACKS; t++) {
    const m = trackTop(t) + TRACK_H / 2;
    // Each arrow is compared with the paper beside it: a lamp can make one end of the card twice as bright
    const shade = x => look(x, m) / Math.max(1, look(x, m - 3.2));
    if (shade(START_X + .9) < .7 && shade(CARD_W - START_X - .9) > .8) keys++;
  }
  if (keys < TRACKS - 1) return 0;
  let rails = 0, stations = 0;
  for (let x = RAIL_X0 + 4; x < RAIL_X1; x += 9.4) {
    // Bent paper shifts the whole ladder of rails together, so slide it until most rungs are dark
    let best = 0;
    for (let off = -3; off <= 3; off += .1) {
      let hit = 0;
      for (const y of RAILS) if (look(x, y + off) < .85 * Math.max(look(x, y + off - .75), look(x, y + off + .75))) hit++;
      if (hit > best) best = hit;
    }
    rails += best / RAILS.length; stations++;
  }
  return Math.min(rails / stations, keys / TRACKS);
}

function* quads(points) {
  const n = points.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = [points[a], points[b], points[c], points[d]], sizes = q.map(p => p.size);
    if (Math.max(...sizes) > 3 * Math.min(...sizes)) continue;
    const cx = q.reduce((s, p) => s + p.x, 0) / 4, cy = q.reduce((s, p) => s + p.y, 0) / 4;
    q.sort((p, r) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(r.y - cy, r.x - cx));
    // Convex, and as far apart as these records say they should be
    const turn = q.every((p, i) => { const r = q[(i + 1) % 4], s = q[(i + 2) % 4]; return (r.x - p.x) * (s.y - r.y) - (r.y - p.y) * (s.x - r.x) > 0; });
    const mean = (sizes[0] + sizes[1] + sizes[2] + sizes[3]) / 4, side = Math.hypot(q[0].x - q[2].x, q[0].y - q[2].y) / mean;
    if (turn && side > 10 && side < 40) yield q;
  }
}

export function locate(img) {
  const small = shrink(img, 1500), records = findRecords(small);
  let best = null;
  for (const q of quads(records)) for (let r = 0; r < 4; r++) {
    const corners = [0, 1, 2, 3].map(i => { const p = q[(i + r) % 4]; return [(p.x + .5) * small.k - .5, (p.y + .5) * small.k - .5]; });
    const map = homography(RECORDS, corners);
    if (!map) continue;
    const score = fit(sampler(img, map));
    if (!best || score > best.score) best = { score, corners, map };
    if (score > .95) return best;
  }
  return best && best.score >= .75 ? best : null;
}

const STEP = 3, STATIONS = Math.floor((RAIL_X1 - RAIL_X0) / STEP);
// How far a rail strays from its true height along its length: paper bends, and pitch is measured from the rails
function traceRail(look, y0) {
  const mark = (s, off) => { // darkness of a thin line here, against the paper on both sides
    let m = 0, side = 0;
    for (let i = 0; i < 5; i++) {
      const x = RAIL_X0 + (s + (i + .5) / 5) * STEP;
      m += look(x, y0 + off) * 2; side += look(x, y0 + off - .6) + look(x, y0 + off + .6);
    }
    return (side - m) / side;
  };
  const offs = new Float32Array(STATIONS), seen = new Float32Array(STATIONS);
  const walk = (from, to, dir) => {
    let at = 0;
    for (let s = from; s !== to; s += dir) {
      let best = -1, bo = at;
      for (let o = at - .4; o <= at + .4; o += .05) { const v = mark(s, o) - Math.abs(o - at) * .05; if (v > best) { best = v; bo = o; } }
      if (best > .05) at = bo;
      offs[s] = at; seen[s] = best;
    }
  };
  const mid = STATIONS >> 1;
  walk(0, mid, 1); walk(STATIONS - 1, mid - 1, -1);
  const med = Array.from(offs, (_, s) => { const a = [...offs.slice(Math.max(0, s - 2), s + 3)].sort((p, q) => p - q); return a[a.length >> 1]; });
  const soft = med.map((_, s) => { const a = med.slice(Math.max(0, s - 1), s + 2); return a.reduce((p, q) => p + q) / a.length; });
  return x => {
    const s = Math.max(0, Math.min(STATIONS - 1.001, (x - RAIL_X0) / STEP - .5)), i = s | 0;
    return soft[i] + (soft[i + 1] - soft[i]) * (s - i);
  };
}

export function readCard(img, title = 'Card from paper') {
  const place = locate(img);
  if (!place) return null;
  const look = sampler(img, place.map), card = blankCard(title, 'Read from paper');
  // Ink is as dark as the middle of the four records, relative to the paper beside them
  const inkShade = RECORDS.reduce((s, [x, y]) => s + look(x, y) / Math.max(look(x + RECORD_R * 1.4, y), look(x - RECORD_R * 1.4, y), 1), 0) / 4;
  if (inkShade > .75) return null;
  const DY = .05, thick = new Float32Array(COLS), pitch = new Float32Array(COLS).fill(NaN);
  for (let t = 0; t < TRACKS; t++) {
    const y0 = trackTop(t), y1 = y0 + TRACK_H, top = traceRail(look, y0), bottom = traceRail(look, y1);
    for (let i = 0; i < TRACK_COLS; i++) {
      const x = TRACK_X + (i + .5) * COL, a = y0 + top(x), b = y1 + bottom(x), scale = TRACK_H / (b - a);
      const cells = [];
      for (let h = .4; h < TRACK_H - .4; h += DY) {
        const y = b - h / scale;
        cells.push((look(x - .15, y) + look(x + .15, y)) / 2);
      }
      const paper = cells.slice().sort((p, q) => p - q)[Math.floor(cells.length * .75)];
      // The heaviest unbroken patch of ink in the column; specks and dust weigh less
      let best = null, blob = null;
      cells.forEach((v, k) => {
        const d = Math.min(1, (1 - v / paper) / (1 - inkShade));
        if (d > .22) { blob ??= { s: 0, m: 0 }; blob.s += d; blob.m += d * k; if (!best || blob.s > best.s) best = blob; } else blob = null;
      });
      if (!best || best.s * DY < THIN * .5) continue;
      const c = t * TRACK_COLS + i;
      thick[c] = best.s * DY;
      pitch[c] = mmToPitch(.4 + best.m / best.s * DY);
    }
  }
  // Smooth within each unbroken stretch, never across a leap; stretches under 2 mm are dirt
  for (let c = 0; c < COLS;) {
    let e = c;
    while (e < COLS && !Number.isNaN(pitch[e]) && (e === c || Math.abs(pitch[e] - pitch[e - 1]) <= 1)) e++;
    if (e - c >= 4) for (let k = c; k < e; k++) {
      const near = [...pitch.slice(Math.max(c, k - 2), Math.min(e, k + 3))].sort((p, q) => p - q);
      card.pitch[k] = near[near.length >> 1];
      card.level[k] = mmToLevel(thick[k]);
    }
    c = Math.max(e, c + 1);
  }
  const edge = [[0, 0], [CARD_W, 0], [CARD_W, CARD_H], [0, CARD_H]].map(p => place.map(...p));
  return { card, edge, score: place.score };
}

// Two looks at the same card tell the same tune: the camera waits for this before it plays
export function agree(a, b) {
  let same = 0, n = 0;
  for (let c = 0; c < COLS; c++) {
    const p = a.pitch[c], q = b.pitch[c];
    if (Number.isNaN(p) && Number.isNaN(q)) continue;
    n++; if (Math.abs(p - q) < .5) same++;
  }
  return n >= 40 && same / n > .9;
}
