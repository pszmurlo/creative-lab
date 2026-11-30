const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

const elements = new Map();
const context = vm.createContext({
  document: {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { addEventListener() {} });
      return elements.get(id);
    },
  },
  Date,
});
vm.runInContext(readFileSync(`${__dirname}/app.js`, 'utf8'), context);

test('daily imagery coverage preserves gaps instead of substituting a nearby date', () => {
  const coverage = '2000-02-24/2000-04-25/P1D,2000-04-28/2000-08-06/P1D';
  const supports = date => vm.runInContext(`supportsDate(${JSON.stringify(coverage)}, ${JSON.stringify(date)})`, context);
  assert.equal(supports('2000-04-25'), true);
  assert.equal(supports('2000-04-26'), false);
  assert.equal(supports('2000-04-27'), false);
  assert.equal(supports('2000-04-28'), true);
});

test('invalid calendar dates and unsupported interval steps are rejected', () => {
  assert.equal(vm.runInContext("supportsDate('2024-01-01/2024-12-31/P1D', '2024-02-30')", context), false);
  assert.equal(vm.runInContext("supportsDate('2024-01-01/2024-12-31/P1D', '2024-02-29')", context), true);
  assert.equal(vm.runInContext("supportsDate('2024-01-01/2024-12-31/P2D', '2024-02-29')", context), false);
  assert.equal(vm.runInContext("supportsDate('2024-06-21T00:00:00Z', '2024-06-21')", context), true);
});
