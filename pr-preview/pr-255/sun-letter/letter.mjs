// The optics of a letter that only the sun can open.
//
// Two sheets hang in a window, one behind the other with a gap between them. The front one has clear holes, the back one has white
// windows printed on black. Sunlight through a hole lands on the back sheet to one side of it, by an amount set by the sun's direction.
// The message's holes and windows are cut for one direction: only then does every hole light its window. All the other holes and
// windows are decoys. At the right moment each decoy's light falls on black, and the rest of the year light and windows meet by chance.
//
// Everything is in millimetres on the plane of the window as seen from the room: x right, y up, the sun outside.
import { line, setText } from './font.mjs';

const RAD = Math.PI / 180, DAY = 86400000;
export const SUN = 0.533 * RAD; // the sun's angular diameter

/* ---------- The sun ---------- */
// Azimuth clockwise from north and altitude, in degrees. The Astronomical Almanac's low-precision formula: 0.01° until 2050,
// where the shared solar.js is good to about 0.1°, which here would be days. Refraction after Sæmundsson (1986)
export function sunAt(ms, lat, lon) {
  const n = ms / DAY - 10957.5, g = (357.528 + 0.9856003 * n) * RAD, L = 280.46 + 0.9856474 * n;
  const l = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const H = (280.46062 + 360.98564737 * n + lon) * RAD - ra, p = lat * RAD;
  const E = -Math.cos(dec) * Math.sin(H), N = Math.cos(p) * Math.sin(dec) - Math.sin(p) * Math.cos(dec) * Math.cos(H);
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)) / RAD;
  const lift = alt > -1.5 ? 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60 : 0;
  return { az: (Math.atan2(E, N) / RAD + 360) % 360, alt: alt + lift };
}
// How far the light moves sideways for each millimetre of depth behind a window that faces `facing` (degrees from north):
// [right, up], or null when the sun is down or behind the wall
export function slope(sun, facing) {
  const r = (sun.az - facing) * RAD, c = Math.cos(r);
  return sun.alt <= 0 || c < 0.05 ? null : [-Math.tan(r), -Math.tan(sun.alt * RAD) / c];
}

/* ---------- The two sheets ---------- */
export const GAP = 25, RIM = 9, EDGE = 5;
export const PAPERS = { a4: { name: 'A4', w: 297, h: 210 }, letter: { name: 'Letter', w: 279.4, h: 215.9 } };
// The box folds from one landscape sheet: a base, four walls as deep as the gap, and a rim that meets the glass
export const base = paper => ({ W: Math.floor(PAPERS[paper].w - 2 * (EDGE + GAP + RIM)), H: Math.floor(PAPERS[paper].h - 2 * (EDGE + GAP + RIM)) });
// film: the front is printed on clear film. pins: it is card, pricked by hand, so its dots are fewer and larger
export const FRONTS = { film: { pitch: 5, least: 3, hole: 1.1 }, pins: { pitch: 6.5, least: 4.6, hole: 1.3 } };

const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return h >>> 0; };
function random(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

const decoyStrokes = [...'ABCDEGHIKLMNORSTUVZ'].flatMap(c => line(c).strokes);

class Near { // points in a grid, to ask whether one is closer than r
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(x, y) { return (Math.floor(x / this.cell) + 4096) * 8192 + Math.floor(y / this.cell) + 4096; }
  add(p) { const k = this.key(p[0], p[1]); if (this.map.has(k)) this.map.get(k).push(p); else this.map.set(k, [p]); }
  within(x, y, r) {
    const n = Math.ceil(r / this.cell);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) for (const p of this.map.get(this.key(x + i * this.cell, y + j * this.cell)) || []) if ((p[0] - x) ** 2 + (p[1] - y) ** 2 < r * r) return true;
    return false;
  }
}

// The part of the back sheet the message may use: where light through the front can reach at the chosen moment
export function area(paper, shift) {
  const { W, H } = base(paper), m = 5, [sx, sy] = shift;
  const x0 = Math.max(-W / 2, -W / 2 + sx) + m, x1 = Math.min(W / 2, W / 2 + sx) - m, y0 = Math.max(-H / 2, -H / 2 + sy) + m, y1 = Math.min(H / 2, H / 2 + sy) - m;
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
// Sun near the plane of the glass, or very high, throws the light too far across the box. Past 52° to the side it also sweeps by too fast
export const reachable = (paper, s) => { if (!s || Math.abs(s[0]) > 1.28) return false; const a = area(paper, [s[0] * GAP, s[1] * GAP]); return a.w >= 90 && a.h >= 45; };

// message: { text } or { strokes } drawn in a box of the given ratio (0–1 across, y down). sunSlope: slope() at the chosen moment.
// Returns { front, back: [x, y] in mm, count (the first `count` of each belong to the message), hole, window, … }
export function makeLetter({ message, sunSlope, paper = 'a4', front: kind = 'film' }) {
  const shift = [sunSlope[0] * GAP, sunSlope[1] * GAP], box = area(paper, shift), { W, H } = base(paper), F = FRONTS[kind];
  const set = message.strokes ? { ...fit(message.strokes, box.w, box.h), missing: [] } : setText(message.text, box.w, box.h);
  const pitch = message.strokes ? Math.max(F.least, F.pitch * 0.85) : Math.max(F.least, Math.min(F.pitch, set.scale)), small = !message.strokes && set.scale > 0 && set.scale < F.least * 0.8;
  const hole = Math.min(F.hole, pitch * 0.29), window = hole * 1.55, clear = (hole + window) / 2 + GAP * SUN / 2 + 0.15;
  const rnd = random(hash(JSON.stringify([message.text || message.strokes, shift.map(v => v.toFixed(2)), paper, kind])));
  // Dots along every stroke, a little unevenly, so no row of equal steps gives the lettering away on a single sheet
  const words = [], near = new Near(pitch);
  for (const line of set.strokes) for (const [x, y] of walk(line, pitch)) {
    const p = [box.x + x + (rnd() - 0.5) * pitch * 0.3, box.y - y + (rnd() - 0.5) * pitch * 0.3];
    if (!near.within(p[0], p[1], pitch * 0.72)) { near.add(p); words.push(p); }
  }
  // Decoys fill what is left on each sheet to the same density. Stray pieces of other letters go in first, a different lot on each sheet,
  // so a row of dots on one sheet alone says nothing about which rows are real
  const fill = (test, start, r) => {
    const own = new Near(r), out = []; start.forEach(p => own.add(p));
    const lim = [W / 2 - window / 2 - 0.6, H / 2 - window / 2 - 0.6];
    const put = (x, y) => { if (Math.abs(x) < lim[0] && Math.abs(y) < lim[1] && !own.within(x, y, r) && test(x, y)) { const p = [x, y]; own.add(p); out.push(p); } };
    for (let k = 0; k < 260; k++) {
      const bits = decoyStrokes[rnd() * decoyStrokes.length | 0], x = (rnd() * 2 - 1.1) * lim[0], y = (rnd() * 2 - 0.9) * lim[1], size = Math.max(3, Math.min(set.scale || 5, 7));
      for (const q of walk(bits.map(p => [p[0] * size, p[1] * size]), pitch)) put(x + q[0] + (rnd() - 0.5) * pitch * 0.3, y - q[1] + (rnd() - 0.5) * pitch * 0.3);
    }
    for (let k = W * H / (r * r) * 60 | 0; k--;) put((rnd() * 2 - 1) * lim[0], (rnd() * 2 - 1) * lim[1]);
    return out;
  };
  const sx = shift[0], sy = shift[1], wordHoles = words.map(([x, y]) => [x - sx, y - sy]);
  const front = [...wordHoles, ...fill(() => true, wordHoles, pitch * 0.93)];
  const landed = new Near(pitch); front.forEach(([x, y]) => landed.add([x + sx, y + sy]));
  const back = [...words, ...fill((x, y) => !landed.within(x, y, clear), words, pitch * 0.88)];
  return { front, back, count: words.length, hole, window, pitch, shift, W, H, kind, paper, small, missing: set.missing };
}
function fit(lines, W, H) { // a drawing, scaled up to the box
  const all = lines.flat(); if (!all.length) return { strokes: [] };
  const xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min(W / Math.max(x1 - x0, 1e-3), H / Math.max(y1 - y0, 1e-3), W);
  return { strokes: lines.map(l => l.map(([x, y]) => [(x - (x0 + x1) / 2) * k, (y - (y0 + y1) / 2) * k])) };
}
function* walk(line, step) { // evenly spaced points along a polyline, both ends included
  let len = 0; const at = [0]; for (let k = 1; k < line.length; k++) at.push(len += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
  const n = Math.round(len / step); if (!n) { yield line[0]; if (len > step * 0.3) yield line.at(-1); return; }
  for (let i = 0, k = 1; i <= n; i++) { const d = len * i / n; while (k < line.length - 1 && at[k] < d) k++; const t = Math.min(1, (d - at[k - 1]) / (at[k] - at[k - 1] || 1)); yield [0, 1].map(c => line[k - 1][c] + (line[k][c] - line[k - 1][c]) * t); }
}

/* ---------- The light ---------- */
// The share of a hole's light that lands in its window when the two miss each other by e mm, the sun's disc included: a table to look up
export function response({ hole, window }, step = 0.05) {
  const pts = [], disc = []; // a hole and a sun of evenly spread points
  for (let k = 0; k < 240; k++) { const r = Math.sqrt((k + 0.5) / 240), a = k * 2.399963; pts.push([r * hole / 2 * Math.cos(a), r * hole / 2 * Math.sin(a)]); }
  for (let k = 0; k < 24; k++) { const r = Math.sqrt((k + 0.5) / 24), a = k * 2.399963 + 1; disc.push([r * GAP * SUN / 2 * Math.cos(a), r * GAP * SUN / 2 * Math.sin(a)]); }
  const table = [], R2 = window * window / 4;
  for (let e = 0; ; e += step) { let n = 0; for (const p of pts) for (const s of disc) if ((p[0] + s[0] + e) ** 2 + (p[1] + s[1]) ** 2 < R2) n++; table.push(n / pts.length / disc.length); if (!n) break; }
  return e => { const k = e / step, i = k | 0; return i + 1 >= table.length ? 0 : table[i] + (table[i + 1] - table[i]) * (k - i); };
}
// How open the letter is, 0–1, for the sun at this slope
export const openness = (letter, respond, s) => s ? respond(Math.hypot(s[0] * GAP - letter.shift[0], s[1] * GAP - letter.shift[1])) : 0;
// The light in each of the back sheet's windows, 0–1
export function lit(letter, respond, s) {
  const reach = (letter.hole + letter.window) / 2 + GAP * SUN, near = new Near(reach); if (!s) return letter.back.map(() => 0);
  for (const [x, y] of letter.front) near.add([x + s[0] * GAP, y + s[1] * GAP]);
  return letter.back.map(([x, y]) => {
    let v = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of near.map.get(near.key(x + i * reach, y + j * reach)) || []) v += respond(Math.hypot(p[0] - x, p[1] - y));
    return Math.min(1, v);
  });
}

/* ---------- The year ---------- */
export const HALF = 0.5; // the letter counts as open while at least half its light gets through
// Every opening in the year that starts at `start` (ms): runs of days on which the letter opens, each with the minute the light lands closest.
// `open(ms)` gives the openness, `error(ms)` how far in mm the light misses, or Infinity with no sun
export function openings(start, days, open, error) {
  const runs = [];
  for (let d = 0; d < days; d++) {
    let near = Infinity, at = 0;
    for (let m = 0; m < 1440; m += 6) { const e = error(start + d * DAY + m * 60000); if (e < near) { near = e; at = m; } }
    if (near > 6) continue;
    let best = 0, when = 0, minutes = 0, close = Infinity;
    for (let m = at - 60; m <= at + 60; m++) { const t = start + d * DAY + m * 60000, v = open(t), e = error(t); if (e < close) { close = e; best = v; when = t; } if (v >= HALF) minutes++; }
    if (best < HALF) continue;
    const run = runs.at(-1), day = { d, best, when, minutes, close };
    if (run && d - run.last.d <= 1) { run.last = day; run.days++; run.minutes += minutes; if (close < run.best.close) run.best = day; } else runs.push({ first: day, last: day, best: day, days: 1, minutes });
  }
  return runs;
}
