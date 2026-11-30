const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createSceneSampler, describeScene, noteForScene, appendRoute, sampleRoute, wavBlob
} = require('./world-radio.js');

function square(cx, cy, size, reversed = false) {
  const half = size / 2;
  const ring = [[cx - half, cy - half], [cx + half, cy - half], [cx + half, cy + half], [cx - half, cy + half], [cx - half, cy - half]];
  return reversed ? ring.reverse() : ring;
}

const data = {
  R: 160,
  buildings: [
    { rings: [square(-95, 0, 34)], h: 42, cx: -95, cy: 0 },
    { rings: [square(92, 4, 52)], h: 8, cx: 92, cy: 4 }
  ],
  roads: [{ a: [0, -150], b: [0, 150], cls: 'primary' }],
  green: [[square(75, 105, 70)]],
  water: [[square(-85, -105, 75)]]
};

test('sampler finds meaningfully different map scenes and stays finite', () => {
  const sampler = createSceneSampler(data);
  const west = sampler.sample(-95, 0);
  const east = sampler.sample(92, 4);
  const road = sampler.sample(0, 0);
  const park = sampler.sample(75, 105);
  const water = sampler.sample(-85, -105);

  assert.ok(west.density > .2);
  assert.ok(east.density > .2);
  assert.ok(west.height > east.height, 'tall buildings should be distinguishable from low buildings');
  assert.ok(road.road > .8);
  assert.ok(park.green > .8);
  assert.ok(water.water > .8);
  assert.match(describeScene(park), /park texture/);
  for (const scene of [west, east, road, park, water]) {
    for (const key of ['density', 'height', 'road', 'green', 'water', 'pan']) assert.ok(Number.isFinite(scene[key]), key);
  }
});

test('empty geometry produces a quiet but valid default scene', () => {
  const scene = createSceneSampler({ R: 80, buildings: [], roads: [], green: [], water: [] }).sample(0, 0);
  assert.equal(scene.density, 0);
  assert.equal(scene.road, 0);
  assert.equal(scene.green, 0);
  assert.equal(scene.water, 0);
  assert.match(describeScene(scene), /open, sparse/);
});

test('route capture is bounded and export sampling interpolates deterministically', () => {
  let route = [{ x: 0, y: 0 }];
  for (let i = 1; i <= 200; i++) route = appendRoute(route, i * 12, 0, 10, 40);
  assert.equal(route.length, 40);
  assert.deepEqual(route[0], { x: 0, y: 0 });
  assert.deepEqual(route.at(-1), { x: 2400, y: 0 });
  assert.deepEqual(sampleRoute([{ x: -10, y: 0 }, { x: 10, y: 20 }], .5), { x: 0, y: 10 });
});

test('scene notes use the selected scale and are deterministic', () => {
  const scene = createSceneSampler(data).sample(-95, 0);
  const scale = [0, 2, 4, 7, 9];
  const first = noteForScene(scene, scale, 4);
  const second = noteForScene(scene, scale, 4);
  assert.deepEqual(first, second);
  assert.ok(scale.includes((first.midi - 45) % 12));
});

test('WAV encoder writes an exact duration stereo 16-bit PCM header', () => {
  const samples = 200;
  const buffer = {
    sampleRate: 100, length: samples, numberOfChannels: 2,
    getChannelData: channel => new Float32Array(samples).fill(channel ? -.5 : .5)
  };
  const blob = wavBlob(buffer, .75);
  assert.equal(blob.type, 'audio/wav');
  return blob.arrayBuffer().then(arrayBuffer => {
    const view = new DataView(arrayBuffer);
    const text = (start, length) => String.fromCharCode(...new Uint8Array(arrayBuffer, start, length));
    assert.equal(text(0, 4), 'RIFF');
    assert.equal(text(8, 4), 'WAVE');
    assert.equal(view.getUint16(22, true), 2);
    assert.equal(view.getUint32(24, true), 100);
    assert.equal(view.getUint16(34, true), 16);
    assert.equal(view.getUint32(40, true), 75 * 2 * 2);
    assert.equal(arrayBuffer.byteLength, 44 + 75 * 2 * 2);
  });
});
