// node --test bent-light/optics.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { blur, match, poisson, relief, solid, stl, target, trace, transport, volume } from './optics.mjs';

const N = 128, opt = { size: 80, throwMm: 140, index: 1.54 };
const pixels = Float64Array.from({ length: N * N }, (_, k) => { // a ring and an off-centre spot, so a mirrored or turned picture can't pass
  const x = (k % N) / N - 0.5, y = (k / N | 0) / N - 0.5; return (Math.abs(Math.hypot(x, y) - 0.3) < 0.06 ? 0.8 : 0.1) + (Math.hypot(x - 0.25, y + 0.3) < 0.09 ? 1 : 0);
});
const t = relief(transport(pixels, N, N, { dark: 0.1 }), opt), glass = solid(t, N, opt.size);

test('the Poisson solver undoes the Laplacian', () => {
  const n = 32, h = 1 / n, want = Float64Array.from({ length: n * n }, (_, k) => Math.cos(Math.PI * 3 * (k % n + 0.5) / n) * Math.cos(Math.PI * 2 * ((k / n | 0) + 0.5) / n));
  const at = (i, j) => want[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))];
  const f = want.map((v, k) => { const i = k % n, j = k / n | 0; return (at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1) - 4 * v) / (h * h); });
  poisson(f, n, h); f.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 1e-9));
});

test('the solid is closed, faces outwards and is at least 2 mm thick', () => {
  const edges = new Map(), id = k => [0, 1, 2].map(d => glass[k + d].toFixed(4)).join();
  for (let k = 0; k < glass.length; k += 9) for (let e = 0; e < 3; e++) { const a = id(k + e * 3), b = id(k + (e + 1) % 3 * 3); edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) || 0) + 1); }
  for (const [key, count] of edges) { const [a, b] = key.split('|'); assert.equal(edges.get(`${b}|${a}`), count, `open edge ${key}`); }
  const mean = t.reduce((a, b) => a + b) / t.length;
  assert.ok(Math.abs(volume(glass) / (opt.size ** 2 * mean) - 1) < 0.01); assert.ok(Math.min(...t) >= 2 - 1e-6);
});

test('rays through the solid draw the picture, the right way round, only near the focus', () => {
  const want = blur(target(pixels, N, N, 0.1), N, 1), cast = distance => match(blur(trace(glass, N, { ...opt, distance, rays: 512, pix: N }), N, 1), want);
  assert.ok(cast(140) > 0.97, `match ${cast(140)}`); assert.ok(cast(50) < cast(140) - 0.05); assert.ok(cast(280) < cast(140) - 0.05);
});

test('the STL holds every triangle', () => {
  const file = stl(glass), count = glass.length / 9;
  assert.equal(file.byteLength, 84 + count * 50); assert.equal(new DataView(file).getUint32(80, true), count);
});
