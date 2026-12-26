const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function setup(overflow) {
  const classes = new Set();
  const events = {};
  const stylesheet = { media: 'print' };
  const guide = {
    hidden: false,
    classList: { add: value => classes.add(value), remove: value => classes.delete(value) },
    children: [{
      get scrollHeight() {
        assert.equal(stylesheet.media, 'all', 'measure using physical print styles, not screen styles');
        return overflow.value ? 600 : 300;
      },
      clientHeight: 340,
    }],
  };
  const elements = new Map([['guide', guide], ['print-style', stylesheet]]);
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { addEventListener() {} });
      return elements.get(id);
    },
  };
  vm.runInNewContext(readFileSync(`${__dirname}/wilderness.js`, 'utf8'), {
    document,
    window: { addEventListener: (type, callback) => { events[type] = callback; } },
  });
  return { events, classes, stylesheet };
}

test('long credits select reading pages before pagination and restore the stylesheet', () => {
  const { events, classes, stylesheet } = setup({ value: true });
  events.beforeprint();
  assert.equal(classes.has('reading-print'), true);
  assert.equal(stylesheet.media, 'print');
  events.afterprint();
  assert.equal(classes.has('reading-print'), false);
});

test('a later compact guide returns to the one-sheet layout', () => {
  const overflow = { value: true };
  const { events, classes } = setup(overflow);
  events.beforeprint();
  assert.equal(classes.has('reading-print'), true);
  overflow.value = false;
  events.beforeprint();
  assert.equal(classes.has('reading-print'), false);
});
