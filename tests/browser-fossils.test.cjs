const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { gzipSync } = require('node:zlib');

const Fossils = require('../fossils.js');
const APP = 'perfect-parking';
const state = { layout: 'rosette', paper: 'Square', pens: 1, ghosts: 22, count: 17, seed: 867530 };
const made = (changes = {}) => Fossils.createFossil(APP, { ...state }, {
  title: 'Perfect Parking · rosette',
  createdAt: '2026-11-30T12:34:56Z',
  ...changes,
});
const errorCode = code => error => error instanceof Fossils.FossilError && error.code === code;

test('JSON fossils round-trip and drive the same deterministic SVG', () => {
  const original = made();
  const restored = Fossils.parseFossilText(Fossils.serializeFossil(original));
  assert.deepEqual(restored, original);

  const source = fs.readFileSync(path.join(__dirname, '..', 'parking', 'plot.js'), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(`${source}\nglobalThis.plotApi = { build, svg };`, context);
  const before = context.plotApi.svg(context.plotApi.build(state), state);
  const after = context.plotApi.svg(context.plotApi.build(restored.state), restored.state);
  assert.equal(after, before);
});

test('raw and gzip URL fragments round-trip', async () => {
  const original = made();
  for (const compression of ['none', 'gzip']) {
    const fragment = await Fossils.encodeFragment(original, { compression });
    assert.match(fragment, compression === 'gzip' ? /^g1\./ : /^u1\./);
    assert.deepEqual(await Fossils.decodeFragment(fragment), original);
  }
});

test('normalizes canonical metadata and legacy direct URLs', () => {
  const original = made({ title: '  Perfect   Parking  ·  seed 867530  ' });
  assert.equal(original.metadata.title, 'Perfect Parking · seed 867530');
  assert.equal(original.metadata.createdAt, '2026-11-30T12:34:56.000Z');

  const legacy = Fossils.normalizeLegacyState(APP, new URLSearchParams(
    'layout=unknown&paper=unknown&pens=7&ghosts=99.9&count=1.5&seed=not-a-number&ignored=anything',
  ));
  assert.deepEqual(legacy, {
    layout: 'grid', paper: 'A3', pens: 2, ghosts: 40, count: 2, seed: 1,
  });
  assert.deepEqual(
    Fossils.normalizeLegacyState(APP, new URLSearchParams('layout=street&paper=A4&pens=1&ghosts=8&count=3&seed=42')),
    { layout: 'street', paper: 'A4', pens: 1, ghosts: 8, count: 3, seed: 42 },
  );
  assert.equal(Fossils.fragmentFromHash('#layout=grid&seed=4'), null);
});

test('rejects tampered state and damaged encodings', async () => {
  const tampered = made();
  tampered.state.layout = 'executable';
  const encoded = Buffer.from(JSON.stringify(tampered)).toString('base64url');
  await assert.rejects(Fossils.decodeFragment(`u1.${encoded}`), errorCode('invalid-state'));
  await assert.rejects(Fossils.decodeFragment('u1.A'), errorCode('invalid-encoding'));
  await assert.rejects(
    Fossils.decodeFragment(`g1.${Buffer.from('not gzip').toString('base64url')}`),
    errorCode('invalid-compression'),
  );
});

test('rejects oversized files, fragments, and expanded payloads', async () => {
  assert.throws(
    () => Fossils.parseFossilText(' '.repeat(Fossils.LIMITS.fileBytes + 1)),
    errorCode('file-too-large'),
  );
  assert.throws(
    () => Fossils.parseFossilText(` ${' '.repeat(Fossils.LIMITS.jsonBytes) }{}`),
    errorCode('payload-too-large'),
  );
  assert.throws(
    () => Fossils.parseFossilBytes(Uint8Array.from([0xff, 0xfe, 0x00])),
    errorCode('invalid-json'),
  );
  await assert.rejects(
    Fossils.decodeFragment(`u1.${'A'.repeat(Fossils.LIMITS.fragmentChars)}`),
    errorCode('fragment-too-large'),
  );

  const bomb = gzipSync(Buffer.alloc(Fossils.LIMITS.jsonBytes + 4096, 32));
  const fragment = `g1.${bomb.toString('base64url')}`;
  assert.ok(fragment.length < Fossils.LIMITS.fragmentChars);
  await assert.rejects(Fossils.decodeFragment(fragment), errorCode('expanded-too-large'));
});

test('rejects unknown versions, apps, and extra fields', () => {
  const future = made();
  future.version = 2;
  assert.throws(() => Fossils.validateFossil(future), errorCode('future-version'));

  const oldApp = made();
  oldApp.app.version = 0;
  assert.throws(() => Fossils.validateFossil(oldApp), errorCode('unsupported-app-version'));

  const unknownApp = made();
  unknownApp.app.id = 'some-other-app';
  assert.throws(() => Fossils.validateFossil(unknownApp), errorCode('unknown-app'));

  const extra = made();
  extra.state.untrusted = '<script>alert(1)</script>';
  assert.throws(() => Fossils.validateFossil(extra), errorCode('unknown-field'));
  const prototypeField = JSON.parse(Fossils.serializeFossil(made()).replace(
    '"state": {',
    '"state": {"__proto__": "polluted",',
  ));
  assert.throws(() => Fossils.validateFossil(prototypeField), errorCode('unknown-field'));
});

test('rejects invalid types, ranges, dates, and ambiguous fossil hashes', async () => {
  const bad = made();
  bad.state.ghosts = '22';
  assert.throws(() => Fossils.validateFossil(bad), errorCode('invalid-state'));
  bad.state.ghosts = 41;
  assert.throws(() => Fossils.validateFossil(bad), errorCode('invalid-state'));
  bad.state.ghosts = 22;
  bad.metadata.createdAt = '2026-02-30T00:00:00Z';
  assert.throws(() => Fossils.validateFossil(bad), errorCode('invalid-metadata'));
  assert.throws(() => Fossils.fragmentFromHash('#fossil=a&fossil=b'), errorCode('ambiguous-fragment'));
  assert.throws(() => Fossils.fragmentFromHash('#fossil=a&seed=4'), errorCode('ambiguous-fragment'));
});
