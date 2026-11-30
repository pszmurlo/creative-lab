'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('./orchestra.js');

function cue(overrides = {}) {
  return {
    id: 'cue-1',
    startAt: 10000,
    durationMs: 6000,
    config: {
      source: 'text',
      text: 'ENSEMBLE',
      color: 'rainbow',
      band: 40,
      bright: 100,
      dir: 'ltr',
      seed: 1,
    },
    partIndex: 0,
    partCount: 3,
    ...overrides,
  };
}

test('shared cue phases and progress are deterministic at boundaries', () => {
  assert.deepEqual(O.cueState(cue(), 6999), { phase: 'waiting', countdown: 4, progress: 0, remainingMs: 3001 });
  assert.deepEqual(O.cueState(cue(), 10000), { phase: 'painting', countdown: 0, progress: 0, remainingMs: 6000 });
  assert.deepEqual(O.cueState(cue(), 13000), { phase: 'painting', countdown: 0, progress: 0.5, remainingMs: 3000 });
  assert.equal(O.cueState(cue(), 16000).phase, 'done');
  assert.equal(O.cueState(cue(), 50000).progress, 1);
});

test('clock synchronization estimates a remote monotonic origin from round trips', () => {
  const clock = new O.ClockSync(5);
  clock.addSample(1000, 1120, 1560);
  clock.addSample(2000, 2040, 2520);
  clock.addSample(3000, 3100, 3550);
  const state = clock.snapshot();
  assert.equal(state.ready, true);
  assert.equal(state.offsetMs, 500);
  assert.equal(clock.now(4100), 4600);
  assert.ok(state.rttMs > 0);
  assert.throws(() => clock.addSample(200, 100, 250), /round trip/);
});

test('part spans cover a generated source without drifting at joins', () => {
  assert.deepEqual(O.partSpan(100, 0, 3), { start: 0, end: 33, length: 33 });
  assert.deepEqual(O.partSpan(100, 1, 3), { start: 33, end: 66, length: 33 });
  assert.deepEqual(O.partSpan(100, 2, 3), { start: 66, end: 100, length: 34 });
  assert.throws(() => O.partSpan(100, 3, 3), /part index/);
  assert.throws(() => O.partSpan(2, 0, 3), /source width/);
});

test('wire messages round trip through a strict allowlist', () => {
  const wire = O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'cue',
    room: 'room-123',
    sender: 'conductor',
    cue: cue(),
  });
  assert.deepEqual(O.decodeWire(wire).cue, O.normalizeCue(cue()));
});

test('wire messages reject unsupported data, malformed parts, and oversized input', () => {
  assert.throws(() => O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'cue',
    room: 'room-123',
    sender: 'attacker',
    cue: cue({ config: { ...cue().config, source: 'image' } }),
  }), /source/);
  assert.throws(() => O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'cue',
    room: 'room-123',
    sender: 'attacker',
    cue: cue({ partIndex: 3 }),
  }), /part index/);
  assert.throws(() => O.decodeWire('x'.repeat(O.LIMITS.WIRE_BYTES + 1)), /too large/);
  assert.throws(() => O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'leave',
    room: 'room-123',
    sender: 'attacker',
    injected: '<script>',
  }), /unsupported field/);
  assert.throws(() => O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'hello',
    room: 'room-123',
    sender: 'attacker',
    cue: cue(),
  }), /hello message contains/);
  assert.throws(() => O.encodeWire({
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'ready',
    room: 'room-123',
    sender: 'attacker',
    ready: true,
  }), /missing rttMs/);
});

test('manual offer and answer codes are bounded and URL-fragment compatible', () => {
  const base = {
    protocol: O.PROTOCOL,
    version: O.VERSION,
    room: 'room_123',
    createdAt: Date.now(),
    description: { type: 'offer', sdp: 'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n' },
  };
  const code = O.encodeSignal({ ...base, kind: 'offer' });
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.equal(O.decodeSignal(`https://example.test/light-brush/#join=${code}`, 'offer').room, 'room_123');
  assert.throws(() => O.decodeSignal(`https://example.test/light-brush/#join=${code}`, 'answer'), /Expected an answer/);

  const answer = O.encodeSignal({
    ...base,
    kind: 'answer',
    description: { type: 'answer', sdp: base.description.sdp },
  });
  assert.equal(O.decodeSignal(`#answer=${answer}`, 'answer').kind, 'answer');
  assert.throws(() => O.decodeSignal('x'.repeat(O.LIMITS.SIGNAL_TEXT + 1)), /too large/);
});

test('pairing descriptions reject stale data and unexpected session fields', () => {
  const old = {
    protocol: O.PROTOCOL,
    version: O.VERSION,
    kind: 'offer',
    room: 'room-123',
    createdAt: Date.now() - 2 * 60 * 60 * 1000,
    description: { type: 'offer', sdp: 'v=0\r\n' },
  };
  assert.throws(() => O.decodeSignal(O.encodeSignal(old)), /validity/);
  assert.throws(() => O.encodeSignal({ ...old, script: 'alert(1)' }), /unsupported field/);
});
