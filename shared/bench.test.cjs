'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Bench = require('./bench.js');

function makeStorage(initial) {
  const map = new Map();
  if (initial !== undefined) map.set(Bench.STORAGE_KEY, initial);
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    raw: () => map.get(Bench.STORAGE_KEY),
  };
}

test('sanitizeContext clamps coords, validates output, and falls back on invalid inputs', () => {
  const ctx = Bench.sanitizeContext({
    place: '   Tokyo   ',
    lat: 120,
    lon: -250,
    tz: 'Invalid/Zone_XYZ',
    at: 'not-a-date',
    output: 'laser',
  });
  assert.equal(ctx.place, 'Tokyo');
  assert.equal(ctx.lat, 85);
  assert.equal(ctx.lon, -180);
  assert.equal(ctx.tz, Bench.DEFAULTS.tz);
  assert.equal(ctx.at, null);
  assert.equal(ctx.output, 'screen');
});

test('parseSearch and toURL round-trip context cleanly', () => {
  const now = new Date('2026-06-21T10:00:00.000Z');
  const url = Bench.toURL('../paper-sundial/', {
    place: 'Tokyo',
    lat: 35.6762,
    lon: 139.6503,
    tz: 'Asia/Tokyo',
    at: '2026-06-21T03:00:00.000Z',
    output: 'print',
  }, now);

  assert.ok(url.startsWith('../paper-sundial/?'));
  const q = url.slice(url.indexOf('?'));
  assert.equal(Bench.hasURLParams(q), true);
  const parsed = Bench.sanitizeContext(Bench.parseSearch(q));
  assert.equal(parsed.place, 'Tokyo');
  assert.equal(parsed.lat, 35.6762);
  assert.equal(parsed.lon, 139.6503);
  assert.equal(parsed.tz, 'Asia/Tokyo');
  assert.equal(parsed.at, '2026-06-21T03:00:00.000Z');
  assert.equal(parsed.output, 'print');
});

test('storage resilience: handles missing, corrupt, non-object JSON and preserves unknown fields', () => {
  // Missing
  const sMissing = makeStorage();
  const c1 = Bench.createController({ storage: sMissing, search: '' });
  assert.equal(c1.hasStored(), false);
  assert.equal(c1.get().place, 'Szczecin');

  // Corrupt JSON
  const sCorrupt = makeStorage('{not valid json');
  const c2 = Bench.createController({ storage: sCorrupt, search: '' });
  assert.equal(c2.hasStored(), false);
  assert.equal(c2.get().place, 'Szczecin');

  // Non-object JSON
  const sArray = makeStorage('[1, 2, 3]');
  const c3 = Bench.createController({ storage: sArray, search: '' });
  assert.equal(c3.hasStored(), false);
  assert.equal(c3.get().place, 'Szczecin');

  // Unknown field preservation on write
  const sUnknown = makeStorage(JSON.stringify({ place: 'Paris', lat: 48.86, lon: 2.35, futureFlag: 42, nested: { ok: true } }));
  const c4 = Bench.createController({ storage: sUnknown, search: '' });
  assert.equal(c4.hasStored(), true);
  assert.equal(c4.get().place, 'Paris');
  c4.set({ output: 'plot' });
  const saved = JSON.parse(sUnknown.raw());
  assert.equal(saved.output, 'plot');
  assert.equal(saved.futureFlag, 42);
  assert.deepEqual(saved.nested, { ok: true });
});

test('solarInfo and presets compute sensible values including polar edge case', () => {
  const szczecin = { place: 'Szczecin', lat: 53.43, lon: 14.55, tz: 'Europe/Warsaw', at: null, output: 'screen' };
  const ref = new Date('2026-06-21T10:00:00.000Z');

  assert.equal(Bench.computePreset('now', szczecin, ref), null);
  assert.equal(Bench.computePreset('lab-start', szczecin, ref), '2026-11-18T10:20:07.000Z');

  const sumSol = new Date(Bench.computePreset('summer-solstice', szczecin, ref));
  const winSol = new Date(Bench.computePreset('winter-solstice', szczecin, ref));
  const eqx = new Date(Bench.computePreset('equinox', szczecin, ref));

  const sumInfo = Bench.solarInfo(szczecin.lat, szczecin.lon, sumSol);
  const winInfo = Bench.solarInfo(szczecin.lat, szczecin.lon, winSol);
  const eqxInfo = Bench.solarInfo(szczecin.lat, szczecin.lon, eqx);

  assert.ok(sumInfo.declDeg > 23 && sumInfo.declDeg < 23.6);
  assert.ok(winInfo.declDeg < -23 && winInfo.declDeg > -23.6);
  assert.ok(Math.abs(eqxInfo.declDeg) < 1.5);
  assert.ok(sumInfo.daylightHours > 16);
  assert.ok(winInfo.daylightHours < 8);

  const noonIso = Bench.computePreset('solar-noon', szczecin, ref);
  const noonInfo = Bench.solarInfo(szczecin.lat, szczecin.lon, new Date(noonIso));
  assert.ok(Math.abs(noonInfo.solarMins - 720) < 1.5);

  const blueIso = Bench.computePreset('blue-hour', szczecin, ref);
  const blueInfo = Bench.solarInfo(szczecin.lat, szczecin.lon, new Date(blueIso));
  assert.ok(Math.abs(blueInfo.altDeg - (-4)) < 0.6);

  // Polar edge case (Svalbard in June: midnight sun, no -4 deg)
  const svalbard = { place: 'Longyearbyen', lat: 78.22, lon: 15.63, tz: 'Arctic/Longyearbyen', at: null, output: 'screen' };
  const polarBlue = Bench.computePreset('blue-hour', svalbard, ref);
  assert.ok(Number.isFinite(new Date(polarBlue).getTime()));
  const polarInfo = Bench.solarInfo(svalbard.lat, svalbard.lon, ref);
  assert.equal(polarInfo.daylightHours, 24);
});

test('pin freezes remote updates and applies latest cached remote state on unpin', () => {
  const s = makeStorage();
  const c = Bench.createController({ storage: s, search: '' });
  const events = [];
  c.subscribe((ctx, meta) => events.push({ place: ctx.place, source: meta.source }));

  c.setPinned(true);
  assert.equal(c.isPinned(), true);

  // Remote updates while pinned should not apply immediately
  c.handleIncoming({ place: 'London', lat: 51.51, lon: -0.13 }, 'other-tab');
  c.handleIncoming({ place: 'Tokyo', lat: 35.68, lon: 139.65 }, 'other-tab');
  assert.equal(c.get().place, 'Szczecin');
  assert.equal(events.length, 0);

  // Unpinning applies the latest remote update
  c.setPinned(false);
  assert.equal(c.isPinned(), false);
  assert.equal(c.get().place, 'Tokyo');
  assert.deepEqual(events, [{ place: 'Tokyo', source: 'unpin' }]);
});
