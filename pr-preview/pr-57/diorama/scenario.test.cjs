const test = require('node:test');
const assert = require('node:assert/strict');
const TM = require('./scenario.js');

const defaults = {
  lat: 52.2497,
  lon: 21.0122,
  name: 'Warsaw Old Town',
  R: 200,
  rot: 30,
  hx: 1.4,
  style: 'outline',
  scenario: 'current',
  seed: TM.DEFAULT_SEED,
};

test('a shared view round-trips every reproducible input', () => {
  const view = {
    lat: 40.74112,
    lon: -73.98973,
    name: 'Flatiron, New York',
    R: 320,
    rot: 287,
    hx: 2.3,
    style: 'blueprint',
    scenario: 'rain',
    seed: 194819,
  };
  const restored = TM.parseShareHash(TM.shareHash(view), defaults, { styles: ['outline', 'blueprint'] });
  assert.deepEqual(restored, view);
});

test('legacy place hashes still open without enabling an interpretation', () => {
  const restored = TM.parseShareHash('#45.43800,12.33590,120,Rialto%2C%20Venice', defaults);
  assert.equal(restored.lat, 45.438);
  assert.equal(restored.lon, 12.3359);
  assert.equal(restored.R, 120);
  assert.equal(restored.name, 'Rialto, Venice');
  assert.equal(restored.scenario, 'current');
  assert.equal(restored.seed, TM.DEFAULT_SEED);
});

test('unsupported and malformed share values fall back safely', () => {
  const restored = TM.parseShareHash(
    '#v=1&lat=&lon=999&r=5&name=&rot=-2&hx=9&style=unknown&scene=archive&seed=4294967296',
    defaults,
    { styles: Object.keys({ outline: 1, ink: 1 }) },
  );
  assert.deepEqual(restored, defaults);
});

test('seeded values are bounded and reproducible but seed-sensitive', () => {
  const first = TM.samples(123456, 'rain', 32);
  const second = TM.samples(123456, 'rain', 32);
  const different = TM.samples(123457, 'rain', 32);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, different);
  assert(first.every(value => value >= 0 && value < 1));
  assert.equal(TM.normalizeSeed('not-a-seed'), TM.DEFAULT_SEED);
  assert.equal(TM.normalizeSeed('4294967295'), 4294967295);
});

test('the current palette is unchanged and scenarios produce stable treatments', () => {
  const base = {
    bg: '#f6f5f1', ground: '#fbfaf7', slabL: '#e6e4de', slabR: '#d8d5ce',
    roof: '#ffffff', wallL: '#f3f2ee', wallR: '#e4e2dc', line: '#8e9296',
    lw: .6, road: '#ebe8e1', water: '#dde6ea', green: '#e9ede1',
    text: '#1b1b1b', dim: '#8e9296',
  };
  assert.equal(TM.paletteFor(base, 'current'), base);
  const winter = TM.paletteFor(base, 'winter');
  assert.deepEqual(TM.paletteFor(base, 'winter'), winter);
  assert.notEqual(winter.ground, base.ground);
  assert.notEqual(TM.paletteFor(base, 'rain').bg, TM.paletteFor(base, 'golden').bg);
});
