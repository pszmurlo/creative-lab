'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Tape = require('./tape.js');

function makeStorage(initial) {
  const m = new Map();
  if (initial !== undefined) m.set(Tape.MORNING_SLIP_KEY, initial);
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    raw: () => m.get(Tape.MORNING_SLIP_KEY),
  };
}

test('normalizeOpenMeteo parses 24h forecast and handles empty/invalid payloads', () => {
  assert.equal(Tape.normalizeOpenMeteo(null), null);
  assert.equal(Tape.normalizeOpenMeteo({ hourly: { time: [] } }), null);

  const times = Array.from({ length: 24 }, (_, i) => `2026-12-04T${String(i).padStart(2, '0')}:00`);
  const parsed = Tape.normalizeOpenMeteo({
    hourly: {
      time: times,
      temperature_2m: times.map((_, i) => 4 + i * 0.2),
      precipitation_probability: times.map((_, i) => i * 3),
      precipitation: times.map((_, i) => (i === 10 ? 2.5 : 0)),
      wind_speed_10m: times.map(() => 18),
    },
    daily: {
      sunrise: ['2026-12-04T07:58'],
      sunset: ['2026-12-04T15:46'],
    },
  }, { name: 'Szczecin', lat: 53.43, lon: 14.55 }, '2026-12-04T10:00:00Z');

  assert.equal(parsed.isSample, false);
  assert.equal(parsed.source, 'Open-Meteo');
  assert.equal(parsed.hours.length, 24);
  assert.equal(parsed.sunrise, '07:58');
  assert.equal(parsed.sunset, '15:46');
  assert.equal(parsed.hours[10].rainMm, 2.5);
});

test('severityDots stays in 0..4 and rises with rain and wind', () => {
  const calm = Tape.severityDots({ tempC: 15, rainMm: 0, rainProb: 0, windKmh: 5 });
  const damp = Tape.severityDots({ tempC: 12, rainMm: 0.5, rainProb: 50, windKmh: 10 });
  const rough = Tape.severityDots({ tempC: -6, rainMm: 4.0, rainProb: 90, windKmh: 48 });
  assert.equal(calm, 0);
  assert.ok(damp > calm && damp < rough);
  assert.equal(rough, 4);
});

test('Morning Slip storage helpers handle corrupt JSON and preserve unknown fields', () => {
  assert.equal(Tape.readMorningSlipPlace(makeStorage('{bad')), null);

  const st = makeStorage(JSON.stringify({
    place: { name: 'Warsaw', lat: 52.23, lon: 21.01 },
    keepMe: { count: 7 },
  }));
  const p = Tape.readMorningSlipPlace(st);
  assert.equal(p.name, 'Warsaw');

  Tape.writeMorningSlipPlace({ name: 'London', lat: 51.51, lon: -0.13 }, st);
  const saved = JSON.parse(st.raw());
  assert.equal(saved.place.name, 'London');
  assert.deepEqual(saved.keepMe, { count: 7 });
});

test('buildTapeSVG supports 58mm (384 dots) and 80mm (576 dots) and labels sample data', () => {
  const s58 = Tape.buildTapeSVG(Tape.SAMPLE_FORECAST, 58);
  const s80 = Tape.buildTapeSVG(Tape.SAMPLE_FORECAST, 80);
  assert.equal(s58.widthDots, 384);
  assert.equal(s80.widthDots, 576);
  assert.ok(s58.svg.includes('width="58mm"'));
  assert.ok(s80.svg.includes('width="80mm"'));
  assert.ok(s58.svg.includes('SAMPLE DATA (OFFLINE)'));
  assert.ok(s58.svg.includes('07:58'));
});

test('encodeEscPosRaster produces valid ESC/POS GS v 0 header and packed bits', () => {
  const px = new Uint8Array(16 * 2);
  px[0] = 1; // top-left pixel -> 0x80
  px[7] = 1; // 8th pixel -> 0x01 -> byte 0 = 0x81
  const out = Tape.encodeEscPosRaster(px, 16, 2);
  assert.equal(out[0], 0x1b);
  assert.equal(out[1], 0x40);
  assert.equal(out[2], 0x1d);
  assert.equal(out[3], 0x76);
  assert.equal(out[4], 0x30);
  assert.equal(out[6], 2); // 16 dots / 8 = 2 bytes per row
  assert.equal(out[8], 2); // height = 2
  assert.equal(out[10], 0x81);
});
