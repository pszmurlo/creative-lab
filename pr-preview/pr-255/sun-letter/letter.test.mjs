// node --test sun-letter/letter.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as L from './letter.mjs';
import { line } from './font.mjs';
import { boxSheet, frontMiddle, frontSheet, middle } from './sheets.mjs';
const Solar = createRequire(import.meta.url)('../shared/solar.js');

const LAT = 53.43, LON = 14.55, FACING = 215, AT = Date.UTC(2027, 3, 12, 13), slope = (ms, facing = FACING) => L.slope(L.sunAt(ms, LAT, LON), facing);
const make = o => L.makeLetter({ message: { text: 'Hello again' }, sunSlope: slope(AT), ...o });
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

test('the sun is where the shared model and the calendar put it', () => {
  for (let d = 0; d < 365; d += 9) for (const h of [8, 11, 14]) {
    const ms = Date.UTC(2027, 0, 1 + d, h), a = L.sunAt(ms, LAT, LON), b = Solar.solarPos(LAT, LON, 0, d + 1 + h / 24, h * 60);
    if (b.alt > 5) { assert.ok(Math.abs(a.alt - b.alt) < 0.5, `altitude on day ${d}`); assert.ok(Math.abs(a.az - b.az) < 0.6, `azimuth on day ${d}`); }
  }
  const dec = ms => L.sunAt(ms, 90, 0).alt; // over the pole the altitude is the declination, plus refraction
  assert.ok(dec(Date.UTC(2027, 5, 21, 14)) > 23.43 && dec(Date.UTC(2027, 5, 21, 14)) < 23.5);
  assert.ok(Math.abs(dec(Date.UTC(2027, 2, 20, 20, 25)) - 0.48) < 0.06); // the March equinox: on the horizon, lifted half a degree by the air
});

test('at the chosen moment every message window is lit and every decoy is dark', () => {
  for (const front of ['film', 'pins']) for (const paper of ['a4', 'letter']) {
    const l = make({ front, paper }), light = L.lit(l, L.response(l), slope(AT));
    assert.ok(Math.min(...light.slice(0, l.count)) > 0.98); assert.ok(Math.max(...light.slice(l.count)) < 0.02);
  }
});

test('at other times the message is gone', () => {
  const l = make(), f = L.response(l);
  for (const min of [-240, -120, -60, 60, 120, 180]) for (const day of [-90, -30, 0, 30, 90]) {
    const s = slope(AT + min * 60000 + day * 86400000); if (!s || Math.hypot(s[0] * L.GAP - l.shift[0], s[1] * L.GAP - l.shift[1]) < 3) continue;
    const light = L.lit(l, f, s); assert.ok(mean(light.slice(0, l.count)) < 0.2, `${min} min, ${day} days: ${mean(light.slice(0, l.count))}`);
  }
});

test('one sheet alone has the message no denser than the decoys', () => {
  const l = make(); // how many dots lie within 12 mm of a message dot, against the same count round a decoy, away from the edges
  for (const pts of [l.front, l.back]) {
    const n = pts.map(([x, y]) => Math.abs(x) < l.W / 2 - 12 && Math.abs(y) < l.H / 2 - 12 ? pts.filter(q => Math.hypot(q[0] - x, q[1] - y) < 12).length : null);
    const a = mean(n.slice(0, l.count).filter(v => v !== null)), b = mean(n.slice(l.count).filter(v => v !== null)); assert.ok(Math.abs(a / b - 1) < 0.08, `${a} against ${b}`);
  }
});

test('rays traced from a disc of sun through the printed sheets, folded and hung in the window, spell the message', () => {
  const l = make(), parse = (svg, c) => [...svg.match(/class="dots" d="([^"]+)"/)[1].matchAll(/M(-?[\d.]+) (-?[\d.]+)a([\d.]+)/g)].map(m => [c.cx - (+m[1] + +m[3]), c.cy - +m[2], +m[3]]); // the printed side faces out, so left and right swap
  const front = parse(frontSheet(l), frontMiddle('a4', l.H)), back = parse(boxSheet(l), middle('a4')); assert.equal(front.length, l.front.length); assert.equal(back.length, l.back.length);
  const rnd = (() => { let s = 7; return () => (s = s * 16807 % 2147483647) / 2147483647; })();
  const share = ms => { // from each window on the paper, look back at the sun: is there a hole in the way?
    const { az, alt } = L.sunAt(ms, LAT, LON), r = (az - FACING) * Math.PI / 180, h = alt * Math.PI / 180, sun = [Math.cos(h) * Math.sin(r), Math.sin(h), -Math.cos(h) * Math.cos(r)];
    return back.map(([x, y, R]) => { let hit = 0; for (let k = 0; k < 60; k++) {
      const a = rnd() * 7, q = Math.sqrt(rnd()) * R, d = sun.map(v => v + (rnd() + rnd() + rnd() - 1.5) * L.SUN * 0.5), t = L.GAP / -d[2], px = x + q * Math.cos(a) + d[0] * t, py = y + q * Math.sin(a) + d[1] * t;
      if (front.some(f => (f[0] - px) ** 2 + (f[1] - py) ** 2 < f[2] ** 2)) hit++; } return hit / 60; });
  };
  const open = share(AT), later = share(AT + 45 * 60000), full = (l.hole / l.window) ** 2; // a hole is smaller than its window, so it fills only part of it
  assert.ok(mean(open.slice(0, l.count)) > full * 0.93); assert.ok(mean(open.slice(l.count)) < 0.005); assert.ok(mean(later.slice(0, l.count)) < full * 0.2);
});

test('it opens on two stretches of days, or on one round a solstice', () => {
  const l = make(), f = L.response(l), miss = (letter, facing) => ms => { const s = slope(ms, facing); return s ? Math.hypot(s[0] * L.GAP - letter.shift[0], s[1] * L.GAP - letter.shift[1]) : Infinity; };
  const runs = L.openings(Date.UTC(2027, 0, 1), 365, ms => f(miss(l)(ms)), miss(l)); assert.equal(runs.length, 2);
  assert.ok(Math.abs(runs[0].best.when - AT) < 3 * 60000); assert.ok(runs[0].best.minutes >= 8 && runs[0].best.minutes <= 16);
  const at = Date.UTC(2027, 5, 21, 14), s = make({ sunSlope: slope(at, 250) }), g = L.response(s); assert.equal(L.openings(Date.UTC(2027, 0, 1), 365, ms => g(miss(s, 250)(ms)), miss(s, 250)).length, 1);
});

test('the alphabet covers Polish and other accents, and says what it lacks', () => {
  assert.deepEqual(line('Zażółć gęślą jaźń, ÄÖÜ ß éèêñçåø 0123456789 ♥ „ok” – fine…').missing, []);
  assert.deepEqual(line('a漢b').missing, ['漢']);
});

test('the same choices always print the same sheets', () => { assert.equal(boxSheet(make()), boxSheet(make())); assert.notEqual(boxSheet(make()), boxSheet(make({ message: { text: 'Hello agaim' } }))); });
