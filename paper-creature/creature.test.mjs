// node paper-creature/creature.test.mjs — the promises a printed sheet makes: the body is closed, every flat face has the size of the folded one, nothing overlaps, everything is on the paper
import assert from 'node:assert/strict';
import { build, trace, triangulate } from './shape.mjs';
import { MARGIN, onSheet, overlap, PAPERS, unfold } from './net.mjs';

const dist = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
function picture(inside, w = 260, h = 208, colour = [230, 120, 40]) { const data = new Uint8ClampedArray(w * h * 4).fill(255); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x / w * 100, y / w * 100)) data.set(colour, (y * w + x) * 4); return { data, width: w, height: h }; }
const ball = (cx, cy, r) => (x, y) => (x - cx) ** 2 + (y - cy) ** 2 < r * r, bar = (a, b, c, d) => (x, y) => x > a && x < c && y > b && y < d, any = (...f) => (x, y) => f.some(g => g(x, y));
const shapes = {
  dog: any(ball(30, 30, 14), bar(28, 32, 78, 54), bar(30, 50, 39, 72), bar(68, 50, 77, 72), bar(76, 22, 81, 40)),
  ball: ball(50, 40, 30), worm: (x, y) => x > 8 && x < 92 && Math.abs(y - 40 - 14 * Math.sin(x / 9)) < 7, star: (x, y) => { const a = Math.atan2(y - 40, x - 50), r = Math.hypot(x - 50, y - 40); return r < 20 + 14 * Math.cos(5 * a); },
};
let seed = 5; const r = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let k = 0; k < 14; k++) { const parts = [ball(50, 40, 10 + 8 * r())]; for (let j = 0; j < 5; j++) parts.push(ball(50 + 26 * (r() - 0.5) * 1.6, 40 + 26 * (r() - 0.5) * 1.4, 5 + 9 * r())); shapes[`blob ${k}`] = any(...parts); }

function check(name, body, plan) {
  const count = new Map(); for (const f of body.F) f.v.forEach((a, e) => { const k = `${a},${f.v[(e + 1) % f.v.length]}`; assert(!count.has(k), `${name}: an edge is used twice the same way`); count.set(k, 1); });
  for (const k of count.keys()) assert(count.has(k.split(',').reverse().join(',')), `${name}: the body has a hole at ${k}`);
  assert.equal(plan.pieces.reduce((s, p) => s + p.faces.length, 0), body.F.length, `${name}: a face is missing`);
  const P = PAPERS[plan.paper], placed = [];
  for (const p of plan.pieces) {
    const at = onSheet(p.place); for (const f of p.faces) { const v = body.F[f.i].v; f.pts.forEach((q, e) => { const n = (e + 1) % v.length; assert(Math.abs(dist(q, f.pts[n]) - dist(body.V[v[e]], body.V[v[n]])) < 0.02, `${name}: face ${f.i} changed size`); }); if (f.parent >= 0) { const g = p.faces[f.parent]; for (const h of f.hinge) assert(g.pts.some(q => dist(q, h) < 0.02) && f.pts.some(q => dist(q, h) < 0.02), `${name}: a fold is off its edge`); } }
    if (p.tooBig) continue; const all = [...p.faces.map(f => f.pts.map(at)), ...p.tabs.map(t => t.pts.map(at))]; for (const q of all.flat()) assert(q[0] > MARGIN - 1 && q[0] < P.w - MARGIN + 1 && q[1] > MARGIN - 1 && q[1] < P.h - 14, `${name}: off the sheet at ${q}`); all.forEach(q => placed.push({ q, s: p.sheet }));
  }
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) if (placed[i].s === placed[j].s) assert(!overlap(placed[i].q, placed[j].q, 0.2), `${name}: parts overlap on sheet ${placed[i].s + 1}`);
  const rim = plan.pieces.filter(p => p.part === 'band').flatMap(p => p.tabs).filter(t => t.label); assert(rim.length + plan.bare >= 2 * body.R, `${name}: the band is short of tabs`);
}
let done = 0, bare = 0, seams = 0;
for (const [name, f] of Object.entries(shapes)) {
  const t = trace(picture(f)); assert(t, `${name}: no outline`); for (const [detail, size, paper] of [['easy', 120, 'a4'], ['medium', 180, 'letter'], ['fine', 240, 'a4']]) { const body = build(t, { detail, size }); assert(body, `${name}: no body`); const plan = unfold(body, paper, { tries: 24 }); check(`${name} ${detail}`, body, plan); assert(Math.abs(Math.max(body.width, body.height) - size) < 1e-6); done++; bare += plan.bare; seams += plan.seams; }
}
assert.equal(trace(picture(() => false)), null); assert.equal(trace(picture(ball(50, 40, 0.6))), null);
assert.equal(triangulate([[0, 0], [10, 0], [10, 10], [0, 10]], [[5, 5]]).length, 4);
assert(build(trace(picture(shapes.dog)), {}).stand.ok, 'a dog on two legs stands'); assert(!build(trace(picture(any(ball(30, 30, 18), bar(28, 44, 34, 72), bar(40, 20, 90, 34)))), {}).stand.ok, 'a leg at one end tips over');
console.log(`ok: ${done} bodies, ${bare} of ${seams} glued edges without room for a tab`);
