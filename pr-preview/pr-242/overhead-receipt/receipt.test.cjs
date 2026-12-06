const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function setup() {
  const elements = new Map();
  const createElement = () => ({
    textContent: '', children: [],
    append(child) { this.children.push(child); },
    replaceChildren(...children) { this.children = children; },
    setAttribute() {}, addEventListener() {},
  });
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, createElement());
      return elements.get(id);
    },
    createElement,
  };
  const context = vm.createContext({ document, window: { addEventListener() {} }, setInterval() {}, Date });
  vm.runInContext(readFileSync(`${__dirname}/receipt.js`, 'utf8'), context);
  return { context, elements };
}

test('subpoint distances handle the date line, coincident points, and antipodes', () => {
  const { context } = setup();
  const distance = (a, b) => vm.runInContext(`groundDistance(${JSON.stringify(a)}, ${JSON.stringify(b)})`, context);
  assert.equal(distance({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 0 }), 0);
  assert.ok(Math.abs(distance({ latitude: 0, longitude: 179 }, { latitude: 0, longitude: -179 }) - 222.39) < 0.01);
  assert.ok(Math.abs(distance({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 180 }) - 20015.09) < 0.01);
});

test('invalid units, out-of-range coordinates, and future positions cannot become live data', () => {
  const { context } = setup();
  const position = { id: 25544, units: 'kilometers', latitude: 51, longitude: -1, altitude: 420, timestamp: Math.floor(Date.now() / 1000) };
  for (const patch of [{ units: 'miles' }, { latitude: 91 }, { longitude: 181 }, { altitude: 0 }, { timestamp: position.timestamp + 3600 }]) {
    assert.throws(() => vm.runInContext(`validatePosition(${JSON.stringify({ ...position, ...patch })})`, context));
  }
  assert.equal(vm.runInContext(`validatePosition(${JSON.stringify(position)}).timestamp`, context), position.timestamp);
});

test('an old API snapshot cannot carry a live badge', () => {
  const { context, elements } = setup();
  vm.runInContext('data.example = false; data.current.timestamp = Math.floor(Date.now() / 1000) - 300; updateFreshness()', context);
  assert.match(elements.get('mode').textContent, /STALE/);
  assert.match(elements.get('freshness').textContent, /Stale data/);
});

test('live sampling spans one past orbit in batches the provider accepts', () => {
  const { context } = setup();
  const end = 1767268800;
  const timestamps = vm.runInContext(`trackTimestamps(${end})`, context);
  assert.equal(timestamps.length, 30);
  assert.ok(timestamps.every(Number.isInteger));
  assert.ok(timestamps.every((t, i) => t < end && (i === 0 || t > timestamps[i - 1])));
  const minutes = (end - timestamps[0]) / 60;
  assert.ok(minutes >= 90 && minutes <= 95, `spans ${minutes} min`);
  const groups = vm.runInContext(`batches(trackTimestamps(${end}))`, context);
  assert.ok(groups.every(group => group.length <= 10));
  assert.deepEqual(groups.flat(), timestamps);
});

test('the track splits at the date line instead of crossing the map', () => {
  const { context } = setup();
  const path = vm.runInContext(`trackPath([
    { latitude: 10, longitude: 170 }, { latitude: 20, longitude: -170 }, { latitude: 30, longitude: -150 },
  ])`, context);
  assert.equal(path, 'M350,80L360,75M0,75L10,70L30,60');
  const back = vm.runInContext(`trackPath([{ latitude: 0, longitude: -175 }, { latitude: 0, longitude: 175 }])`, context);
  assert.equal(back, 'M5,90L0,90M360,90L355,90');
});

test('the sample orbit is a plausible full ISS ground track', () => {
  const { context } = setup();
  const samples = vm.runInContext('data.samples', context);
  assert.equal(samples.length, 31);
  assert.equal(vm.runInContext('data.current === data.samples[30]', context), true);
  assert.ok(samples.every(p => Math.abs(p.latitude) <= 51.7 && Math.abs(p.longitude) <= 180));
  const lats = samples.map(p => p.latitude);
  assert.ok(Math.max(...lats) > 50 && Math.min(...lats) < -50, 'reaches both inclination limits');
  const wraps = samples.filter((p, i) => i && Math.abs(p.longitude - samples[i - 1].longitude) > 180).length;
  assert.equal(wraps, 1, 'crosses the date line once');
});
