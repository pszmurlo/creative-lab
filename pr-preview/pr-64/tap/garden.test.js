'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Garden = require('./garden.js');

const at = (year, month, day, hour = 12) => new Date(year, month - 1, day, hour, 0, 0, 0).getTime();

test('normalizes legacy storage without dropping valid records', () => {
  const rawTags = {
    coffee: { n: '  Coffee  ', e: '☕', go: ' https://example.test/listen ' },
    broken: null
  };
  const rawLog = [
    { t: 'coffee', ts: String(at(2025, 1, 2, 7)) },
    { t: 'coffee', ts: 'not-a-date' },
    { t: '', ts: at(2025, 1, 2, 8) },
    null
  ];

  const data = Garden.normalizeData(rawTags, rawLog);
  assert.deepEqual(Object.fromEntries(Object.entries(data.tags)), {
    coffee: { n: 'Coffee', e: '☕', go: 'https://example.test/listen' }
  });
  assert.deepEqual(data.log, [{ t: 'coffee', ts: at(2025, 1, 2, 7) }]);
  assert.equal(data.discardedTags, 1);
  assert.equal(data.discardedEvents, 3);
});

test('aggregates frequency, consistency, streak, recency and time ties', () => {
  const tags = { coffee: { n: 'Coffee', e: '☕', go: '' }, reading: { n: 'Reading', e: '📖', go: '' } };
  const log = [
    { t: 'coffee', ts: at(2025, 1, 1, 6) },
    { t: 'coffee', ts: at(2025, 1, 1, 9) },
    { t: 'coffee', ts: at(2025, 1, 2, 13) },
    { t: 'coffee', ts: at(2025, 1, 4, 18) },
    { t: 'coffee', ts: at(2025, 1, 5, 23) },
    { t: 'coffee', ts: at(2024, 12, 20, 12) },
    { t: 'orphan', ts: at(2025, 1, 3, 8) }
  ];

  const model = Garden.buildGardenModel({ tags, log, start: '2025-01-01', end: '2025-01-05' });
  const coffee = model.plants.find(plant => plant.slug === 'coffee');
  const reading = model.plants.find(plant => plant.slug === 'reading');
  const orphan = model.plants.find(plant => plant.slug === 'orphan');

  assert.equal(model.countedTaps, 6);
  assert.equal(model.activePlants, 2);
  assert.equal(coffee.taps, 5);
  assert.equal(coffee.activeDays, 4);
  assert.equal(coffee.spanDays, 5);
  assert.equal(coffee.consistency, .8);
  assert.equal(coffee.streak, 2);
  assert.equal(coffee.recency, 0);
  assert.equal(coffee.dominantTime, 'morning');
  assert.deepEqual(reading && {
    taps: reading.taps,
    activeDays: reading.activeDays,
    streak: reading.streak,
    dominantTime: reading.dominantTime,
    lastDay: reading.lastDay
  }, { taps: 0, activeDays: 0, streak: 0, dominantTime: 'none', lastDay: null });
  assert.equal(orphan.orphan, true);
  assert.equal(orphan.name, 'orphan');

  const tied = Garden.buildGardenModel({
    tags: { tie: { n: 'Tie', e: '●', go: '' } },
    log: [
      { t: 'tie', ts: at(2025, 1, 5, 7) },
      { t: 'tie', ts: at(2025, 1, 5, 14) }
    ],
    start: '2025-01-05',
    end: '2025-01-05'
  });
  assert.equal(tied.plants[0].dominantTime, 'mixed');
  assert.equal(tied.plants[0].consistency, 1);
});

test('a gap at the range end uses the Tap Log yesterday streak rule', () => {
  const log = [
    { t: 'walk', ts: at(2025, 2, 1, 9) },
    { t: 'walk', ts: at(2025, 2, 2, 9) }
  ];
  const model = Garden.buildGardenModel({
    tags: { walk: { n: 'Walk', e: '🚶', go: '' } },
    log,
    start: '2025-02-01',
    end: '2025-02-03'
  });
  assert.equal(model.plants[0].streak, 2);
  assert.equal(model.plants[0].recency, 1);
});

test('rendering is deterministic and escapes habit content', () => {
  const input = {
    tags: {
      unsafe: { n: '<script>alert(1)</script>', e: '🌱', go: 'https://secret.example/private' }
    },
    log: [
      { t: 'unsafe', ts: at(2025, 4, 3, 6) },
      { t: 'unsafe', ts: at(2025, 4, 4, 13) }
    ],
    start: '2025-04-01',
    end: '2025-04-07'
  };
  const one = Garden.buildGardenModel(input);
  const two = Garden.buildGardenModel({ ...input, log: [...input.log].reverse() });
  assert.deepEqual(one, two);
  const svgOne = Garden.renderSvg(one), svgTwo = Garden.renderSvg(two);
  assert.equal(svgOne, svgTwo);
  assert.match(svgOne, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(svgOne, /secret\.example/);
  assert.match(svgOne, /RITUAL GARDEN/);
});

test('large logs collapse to per-day metrics rather than per-event output', () => {
  const log = Array.from({ length: 20000 }, (_, i) => ({
    t: i % 2 ? 'read' : 'coffee',
    ts: at(2025, 5, (i % 7) + 1, i % 24)
  }));
  const model = Garden.buildGardenModel({
    tags: { coffee: { n: 'Coffee', e: '☕', go: '' }, read: { n: 'Read', e: '📖', go: '' } },
    log,
    start: '2025-05-01',
    end: '2025-05-07'
  });
  assert.equal(model.plants.length, 2);
  assert.equal(model.countedTaps, 20000);
  assert.equal(model.plants.reduce((sum, plant) => sum + plant.activeDays, 0), 14);
  assert.equal((Garden.renderSvg(model).match(/class="plant(?: |")/g) || []).length, 2);
});

test('date helpers cross DST and define preset boundaries exactly', () => {
  assert.equal(Garden.addDays('2024-03-10', -1), '2024-03-09');
  assert.equal(Garden.addDays('2024-03-10', 1), '2024-03-11');
  const now = at(2025, 6, 15, 10);
  assert.deepEqual(Garden.presetRange('12w', [], now), { start: '2025-03-24', end: '2025-06-15' });
  assert.deepEqual(Garden.presetRange('year', [], now), { start: '2025-01-01', end: '2025-06-15' });
  assert.deepEqual(Garden.presetRange('all', [
    { t: 'old', ts: at(2023, 2, 3, 4) },
    { t: 'future', ts: at(2026, 1, 2, 4) }
  ], now), { start: '2023-02-03', end: '2026-01-02' });
  assert.deepEqual(Garden.presetRange('all', [
    { t: 'future', ts: at(2026, 1, 2, 4) }
  ], now), { start: '2026-01-02', end: '2026-01-02' });
  assert.throws(() => Garden.buildGardenModel({ start: '2025-02-05', end: '2025-02-01', tags: {}, log: [] }), /valid range/);
});
