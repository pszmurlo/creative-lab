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
