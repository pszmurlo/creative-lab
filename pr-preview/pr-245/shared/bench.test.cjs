'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Bench = require('./bench.js');

const SZCZECIN = { place: 'Szczecin', lat: 53.43, lon: 14.55, tz: 'Europe/Warsaw', at: null, output: 'screen' };

function makeStorage(initial) {
  const map = new Map();
  if (initial !== undefined) map.set(Bench.STORAGE_KEY, initial);
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    raw: () => map.get(Bench.STORAGE_KEY),
  };
}

function makeChannelPair() {
  const sent = [];
  return { sent, create: () => ({ postMessage: m => sent.push(m), close() {} }) };
}

const wall = (ms, tz) => {
  const p = Bench.zonedParts(ms, tz);
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${String(p.minute).padStart(2, '0')}`;
};

test('sanitizeContext clamps coordinates and falls back on broken fields', () => {
  const ctx = Bench.sanitizeContext({ place: '   Tokyo   ', lat: 120, lon: -250, tz: 'Invalid/Zone_XYZ', at: 'not-a-date', output: 'laser' });
  assert.equal(ctx.place, 'Tokyo');
  assert.equal(ctx.lat, 85);
  assert.equal(ctx.lon, -180);
  assert.equal(ctx.tz, 'Etc/GMT+12', 'a place with no usable zone gets whole hours from its longitude');
  assert.equal(ctx.at, null);
  assert.equal(ctx.output, 'screen');
  assert.equal(Bench.sanitizeContext({ tz: 'nope' }).tz, 'Europe/Warsaw', 'the default place keeps its zone');
});

test('a place that moves without a zone does not keep the old one', () => {
  assert.equal(Bench.sanitizeContext({ place: 'Tokyo', lat: 35.68, lon: 139.65 }, SZCZECIN).tz, 'Asia/Tokyo');
  assert.equal(Bench.sanitizeContext({ place: 'Lima', lat: -12.05, lon: -77.04 }, SZCZECIN).tz, 'Etc/GMT+5');
  assert.equal(Bench.sanitizeContext({ place: 'Police', lat: 53.55, lon: 14.57 }, SZCZECIN).tz, 'Europe/Warsaw', 'nearby keeps the zone');
  assert.equal(Bench.sanitizeContext({ place: 'Lima', lat: -12.05, lon: -77.04, tz: 'America/Lima' }, SZCZECIN).tz, 'America/Lima');
  assert.equal(Bench.sanitizeContext({ output: 'plot' }, { ...SZCZECIN, tz: 'Asia/Tokyo' }).tz, 'Asia/Tokyo', 'only a move guesses');
});

test('links round-trip, and a live context stays live', () => {
  const frozen = { place: 'Tokyo', lat: 35.6762, lon: 139.6503, tz: 'Asia/Tokyo', at: '2026-06-21T03:00:00.000Z', output: 'print' };
  const url = Bench.toURL('../paper-sundial/', frozen);
  assert.ok(url.startsWith('../paper-sundial/?'));
  assert.deepEqual(Bench.sanitizeContext(Bench.parseSearch(url.slice(url.indexOf('?')))), frozen);
  const live = Bench.toURL('../shadow-plotter/', SZCZECIN);
  assert.equal(new URLSearchParams(live.split('?')[1]).get('at'), 'now');
  // A live link opens live even where a set time is stored
  const stored = makeStorage(JSON.stringify({ ...SZCZECIN, at: '2026-06-21T10:00:00.000Z' }));
  assert.equal(Bench.createController({ storage: stored, search: live.slice(live.indexOf('?')) }).get().at, null);
  // A link with no time at all (from another piece) keeps the stored time
  assert.equal(Bench.createController({ storage: stored, search: '?lat=53.43&lon=14.55' }).get().at, '2026-06-21T10:00:00.000Z');
  assert.equal(Bench.hasURLParams('?lat=&lon='), false);
});

test('wall clock and instant agree in every zone, all year, through clock changes', () => {
  for (const tz of ['Europe/Warsaw', 'America/New_York', 'Australia/Sydney', 'Asia/Kolkata', 'Etc/GMT+5']) {
    for (let doy = 1; doy <= 365; doy += 3) {
      const d = new Date(Date.UTC(2026, 0, doy));
      const ms = Bench.zonedToInstant({ year: 2026, month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: 12, minute: 34 }, tz);
      assert.equal(wall(ms, tz), `2026-${d.getUTCMonth() + 1}-${d.getUTCDate()} 12:34`, `${tz} day ${doy}`);
      assert.equal(Bench.zonedParts(ms, tz).doy, doy);
    }
  }
  // Spring forward: 02:30 does not exist in Warsaw on 29 March 2026 and moves on to 03:30
  assert.equal(new Date(Bench.zonedToInstant({ year: 2026, month: 3, day: 29, hour: 2, minute: 30 }, 'Europe/Warsaw')).toISOString(), '2026-03-29T01:30:00.000Z');
  // Fall back: 02:30 happens twice on 25 October 2026; the earlier one wins
  assert.equal(new Date(Bench.zonedToInstant({ year: 2026, month: 10, day: 25, hour: 2, minute: 30 }, 'Europe/Warsaw')).toISOString(), '2026-10-25T00:30:00.000Z');
  assert.equal(Bench.offsetMinutes('Europe/Warsaw', Date.UTC(2026, 6, 1)), 120);
  assert.equal(Bench.standardOffset('Europe/Warsaw', Date.UTC(2026, 6, 1)), 60);
  assert.equal(Bench.standardOffset('Australia/Sydney', Date.UTC(2026, 0, 1)), 600);
});

test('editing the date or time again and again does not drift (the summer +1 h bug)', () => {
  let ms = Date.parse('2026-07-15T10:00:00Z');
  for (let i = 0; i < 6; i++) {
    const p = Bench.zonedParts(ms, 'Europe/Warsaw');
    ms = Bench.zonedToInstant(p, 'Europe/Warsaw');
  }
  assert.equal(new Date(ms).toISOString(), '2026-07-15T10:00:00.000Z');
  assert.equal(wall(ms, 'Europe/Warsaw'), '2026-7-15 12:00');
});

test('the zone changes the clock, not the sun', () => {
  const ms = Date.parse('2026-06-21T10:00:00Z');
  const a = Bench.sunAt(SZCZECIN, ms), b = Bench.sunAt({ ...SZCZECIN, tz: 'Etc/GMT' }, ms), c = Bench.sunAt({ ...SZCZECIN, tz: 'Asia/Tokyo' }, ms);
  assert.ok(Math.abs(a.alt - b.alt) < 0.05 && Math.abs(a.az - b.az) < 0.1);
  assert.ok(Math.abs(a.solarMins - b.solarMins) < 0.5);
  assert.equal(Math.round(a.clockMins), 12 * 60, 'noon CEST');
  // Tokyo's clock is already on 21 June 19:00, the same instant
  assert.ok(Math.abs(c.alt - a.alt) < 0.05);
  // Solar noon in Szczecin in summer is near 13:00 on the clock (CEST, 14.55° E)
  const day = Bench.sunDay(SZCZECIN, ms);
  const noon = Bench.zonedParts(day.noon, 'Europe/Warsaw');
  assert.ok(Math.abs(noon.hour * 60 + noon.minute - 13 * 60) < 10, `solar noon at ${noon.hour}:${noon.minute}`);
  assert.ok(day.set - day.rise > 16 * 3600000);
});

test('presets: date presets keep the time of day, time presets keep the date', () => {
  const ctx = { ...SZCZECIN, at: '2026-11-04T14:15:00Z' }; // 15:15 CET
  const ref = new Date('2026-12-04T10:00:00Z');
  assert.equal(Bench.computePreset('now', ctx, ref), null);
  assert.equal(Bench.computePreset('lab-start', ctx, ref), '2026-11-18T10:20:07.000Z');

  const june = Bench.computePreset('june-solstice', ctx, ref);
  assert.equal(wall(Date.parse(june), 'Europe/Warsaw'), '2026-6-21 15:15', 'June keeps 15:15 on the clock (now CEST)');
  assert.ok(Bench.sunAt(ctx, Date.parse(june)).declDeg > 23.3);
  const dec = Bench.computePreset('december-solstice', ctx, ref);
  assert.equal(wall(Date.parse(dec), 'Europe/Warsaw'), '2026-12-21 15:15');
  assert.ok(Bench.sunAt(ctx, Date.parse(dec)).declDeg < -23.3);
  const eq = Bench.computePreset('march-equinox', ctx, ref);
  assert.ok(Math.abs(Bench.sunAt(ctx, Date.parse(eq)).declDeg) < 1);

  const noon = Date.parse(Bench.computePreset('solar-noon', ctx, ref));
  assert.ok(Math.abs(Bench.sunAt(ctx, noon).solarMins - 720) < 1.5);
  assert.equal(wall(noon, 'Europe/Warsaw').split(' ')[0], '2026-11-4');

  const blue = Date.parse(Bench.computePreset('blue-hour', ctx, ref));
  assert.ok(Math.abs(Bench.sunAt(ctx, blue).alt + 4) < 0.3);
  assert.ok(Bench.zonedParts(blue, 'Europe/Warsaw').hour >= 16);

  // Midnight sun: the sun never sinks to −4° in Longyearbyen in June
  const svalbard = { place: 'Longyearbyen', lat: 78.22, lon: 15.63, tz: 'Arctic/Longyearbyen', at: '2026-06-21T10:00:00Z', output: 'screen' };
  assert.equal(Bench.computePreset('blue-hour', svalbard, ref), undefined);
  assert.equal(Bench.sunDay(svalbard, Date.parse(svalbard.at)).polar, 'day');
});

test('a piece with its own clock (Paper Sundial) hands over place and time and gets them back', () => {
  const june = { ...SZCZECIN, at: '2026-06-21T10:00:00.000Z' };
  const clock = Bench.toClock(june);
  assert.deepEqual([clock.mer, clock.dst, clock.mins, clock.doy], [15, true, 720, 172]);
  // The same clock back: same instant, same zone
  const back = Bench.fromClock({ place: 'Szczecin', lat: 53.43, lon: 14.55, doy: 172, mins: 720, offset: 120 }, june);
  assert.equal(back.at, june.at);
  assert.equal(back.tz, 'Europe/Warsaw');
  // DST switched off in June: the bar must read the dial's 12:00, so the zone becomes a fixed UTC+1
  const std = Bench.fromClock({ place: 'Szczecin', lat: 53.43, lon: 14.55, doy: 172, mins: 720, offset: 60 }, june);
  assert.equal(std.at, '2026-06-21T11:00:00.000Z');
  assert.equal(std.tz, 'Etc/GMT-1');
  assert.equal(wall(Date.parse(std.at), std.tz), '2026-6-21 12:00');
  // A Paper Sundial preset far away takes that city's zone when the clocks agree
  const tokyo = Bench.fromClock({ place: 'Tokyo', lat: 35.68, lon: 139.65, doy: 172, mins: 540, offset: 540 }, june);
  assert.equal(tokyo.tz, 'Asia/Tokyo');
  assert.equal(tokyo.at, '2026-06-21T00:00:00.000Z');
  // Winter: no DST
  assert.equal(Bench.toClock({ ...SZCZECIN, at: '2026-01-10T12:00:00Z' }).dst, false);
});

test('a piece in solar time (Shadow Plotter) hands over its day and hour and gets them back', () => {
  const ctx = { ...SZCZECIN, at: '2026-06-21T12:00:00Z' };
  const s = Bench.toSolar(ctx);
  assert.equal(s.doy, 172);
  // 14:00 CEST in Szczecin is about 12:57 solar (1 h 2 min ahead of the zone meridian's sun, minus EoT)
  assert.ok(Math.abs(s.hour - 12.95) < 0.05, `solar ${s.hour}`);
  const back = Bench.fromSolar({ place: 'Szczecin', lat: 53.43, lon: 14.55, doy: s.doy, hour: s.hour }, ctx);
  assert.ok(Math.abs(Date.parse(back.at) - Date.parse(ctx.at)) < 60000);
  assert.equal(back.tz, 'Europe/Warsaw');
  // Changing only the day keeps the Bench's clock time
  const dec = Bench.fromSolar({ place: 'Szczecin', lat: 53.43, lon: 14.55, doy: 355, hour: null }, ctx);
  assert.equal(wall(Date.parse(dec.at), 'Europe/Warsaw'), '2026-12-21 14:00');
  // A new place far away gets its own zone
  const ny = Bench.fromSolar({ place: 'Flatiron, NYC', lat: 40.74, lon: -73.99, doy: 172, hour: 12 }, ctx);
  assert.equal(ny.tz, 'America/New_York');
  assert.ok(Math.abs(Bench.sunAt({ ...ny, output: 'screen' }, Date.parse(ny.at)).solarMins - 720) < 1);
});

test('storage: missing, corrupt and non-object data fall back; unknown fields survive a write', () => {
  for (const raw of [undefined, '{not valid json', '[1, 2, 3]']) {
    const c = Bench.createController({ storage: makeStorage(raw), search: '' });
    assert.equal(c.hasStored(), false);
    assert.equal(c.get().place, 'Szczecin');
    assert.equal(c.get().tz, 'Europe/Warsaw');
  }
  // An older Bench stored no tz: Paris gets its own zone, not Warsaw's
  const s = makeStorage(JSON.stringify({ place: 'Paris', lat: 48.86, lon: 2.35, futureFlag: 42, nested: { ok: true } }));
  const c = Bench.createController({ storage: s, search: '' });
  assert.equal(c.get().place, 'Paris');
  assert.equal(c.get().tz, 'Europe/Paris');
  c.set({ output: 'plot' });
  const saved = JSON.parse(s.raw());
  assert.equal(saved.output, 'plot');
  assert.equal(saved.futureFlag, 42);
  assert.deepEqual(saved.nested, { ok: true });
});

test('URL params override storage, and a URL place without tz gets its own zone', () => {
  const c = Bench.createController({ storage: makeStorage(JSON.stringify(SZCZECIN)), search: '?lat=40.71&lon=-74.01&place=New%20York' });
  assert.equal(c.get().place, 'New York');
  assert.equal(c.get().tz, 'America/New_York');
});

test('sharing: set() shares, local and pinned changes stay in the tab, pin catches up on release', () => {
  const s = makeStorage();
  const ch = makeChannelPair();
  const c = Bench.createController({ storage: s, search: '', createChannel: ch.create });
  const events = [];
  c.subscribe((ctx, meta) => events.push(`${meta.source}:${ctx.place}`));

  c.set({ place: 'Warsaw', lat: 52.23, lon: 21.01 }, { source: 'piece' });
  assert.equal(ch.sent.length, 1);
  assert.equal(JSON.parse(s.raw()).place, 'Warsaw');
  c.set({ place: 'Warsaw', lat: 52.23, lon: 21.01 }, { source: 'piece' });
  assert.equal(ch.sent.length, 1, 'no change, nothing sent');

  c.set({ place: 'Here', lat: 52.3, lon: 21.0 }, { source: 'piece', local: true });
  assert.equal(ch.sent.length, 1);
  assert.equal(JSON.parse(s.raw()).place, 'Warsaw');
  assert.equal(c.get().place, 'Here');

  c.setPinned(true);
  c.handleIncoming({ place: 'London', lat: 51.51, lon: -0.13, tz: 'Europe/London' }, 'other-tab');
  c.handleIncoming({ place: 'Tokyo', lat: 35.68, lon: 139.65, tz: 'Asia/Tokyo' }, 'other-tab');
  assert.equal(c.get().place, 'Here');
  c.set({ at: '2026-06-21T10:00:00Z' }, { source: 'piece' });
  assert.equal(ch.sent.length, 1, 'a pinned tab keeps its edits to itself');

  c.setPinned(false);
  assert.equal(c.get().place, 'Tokyo');
  assert.equal(c.get().tz, 'Asia/Tokyo');

  // The same change by channel and by storage event notifies once
  const before = events.length;
  const msg = { place: 'Sydney', lat: -33.87, lon: 151.21, tz: 'Australia/Sydney', at: null, output: 'screen' };
  c.handleIncoming(msg, 'other-tab');
  c.handleIncoming(msg, null);
  assert.deepEqual(events.slice(before), ['remote:Sydney']);
  assert.deepEqual(events.slice(0, 2), ['piece:Warsaw', 'piece:Here']);
});

test('fixed zones and labels', () => {
  assert.equal(Bench.longitudeZone(14.55), 'Etc/GMT-1');
  assert.equal(Bench.longitudeZone(-77), 'Etc/GMT+5');
  assert.equal(Bench.longitudeZone(3), 'Etc/GMT');
  assert.equal(Bench.fmtOffset(330), 'UTC+5:30');
  assert.equal(Bench.fmtOffset(-300), 'UTC−5');
  assert.equal(Bench.zoneLabel('Europe/Warsaw', Date.UTC(2026, 0, 1)), 'Europe/Warsaw · UTC+1');
  assert.match(Bench.zoneLabel('Etc/GMT+5', Date.UTC(2026, 0, 1)), /^UTC−5 · fixed/);
  assert.equal(Bench.knownZone(41.39, 2.16), 'Europe/Madrid');
});
