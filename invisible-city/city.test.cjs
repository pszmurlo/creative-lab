const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

function setup(fetch) {
  class Element {
    children = [];
    listeners = {};
    textContent = '';
    value = '';
    hidden = false;
    disabled = false;
    addEventListener(type, callback) { this.listeners[type] = callback; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    removeAttribute() {}
    reportValidity() { return true; }
  }
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    },
    createElement: () => new Element(),
    createTextNode: text => ({ textContent: text }),
  };
  const context = vm.createContext({ document, fetch, AbortController, URLSearchParams, setTimeout, clearTimeout, window: {} });
  vm.runInContext(readFileSync(`${__dirname}/city.js`, 'utf8'), context);
  const get = id => document.getElementById(id);
  get('lat').valueAsNumber = 51.5194;
  get('lon').valueAsNumber = -0.127;
  get('radius').value = '1000';
  return { get, search: () => get('search').listeners.submit({ preventDefault() {} }) };
}

test('a six-article response requests coordinates for every page, without continuation', async () => {
  const { get, search } = setup(async url => {
    const params = new URL(url).searchParams;
    // MediaWiki colimit is a total result limit, not a per-article limit.
    const complete = params.get('colimit') === 'max';
    return {
      ok: true,
      json: async () => ({
        ...(complete ? { batchcomplete: true } : { continue: { cocontinue: '2|123', continue: '||extracts|revisions' } }),
        query: {
          pages: Array.from({ length: 6 }, (_, index) => ({
            title: `Article ${index}`,
            extract: `Introduction ${index}`,
            coordinates: complete || !index ? [{ lat: 51.5194 + index / 10000, lon: -0.127 }] : undefined,
            revisions: [{ revid: 100 + index }],
          })),
        },
      }),
    };
  });
  await search();
  assert.equal(get('guide').children.length, 6);
  assert.equal(get('stories').children.length, 6);
  assert.equal(get('zine').hidden, false);
  assert.equal(get('print').disabled, false);
});

test('an empty search clears the previous edition and disables printing', async () => {
  const { get, search } = setup(async () => ({ ok: true, json: async () => ({ batchcomplete: true }) }));
  await search();
  assert.equal(get('zine').hidden, true);
  assert.equal(get('print').disabled, true);
  assert.match(get('status').textContent, /No nearby articles/);
});

test('loading a sample prevents a delayed search from overwriting it', async () => {
  let release;
  const response = new Promise(resolve => { release = resolve; });
  const { get, search } = setup(() => response);
  const pending = search();
  get('sample').listeners.click();
  release({ ok: true, json: async () => ({ batchcomplete: true }) });
  await pending;
  assert.equal(get('guide').children.length, 3);
  assert.match(get('edition').textContent, /Offline sample/);
  assert.equal(get('find').disabled, false);
});
