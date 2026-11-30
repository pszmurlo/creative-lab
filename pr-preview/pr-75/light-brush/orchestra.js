(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LightBrushOrchestra = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PROTOCOL = 'creative-lab-light-brush';
  const VERSION = 1;
  const LIMITS = Object.freeze({
    WIRE_BYTES: 4096,
    SIGNAL_BYTES: 65536,
    SIGNAL_TEXT: 100000,
    ROOM_LENGTH: 48,
    SENDER_LENGTH: 40,
    TEXT_LENGTH: 32,
    TEXT_BYTES: 128,
    MAX_PARTS: 8,
    MAX_CLOCK_RTT: 15000,
    MAX_CUE_MS: 15000,
    MAX_CLOCK_MS: 1e12,
  });
  const SOURCES = Object.freeze(['text', 'parking', 'stripes', 'wave', 'bars']);
  const COLORS = Object.freeze(['white', 'red', 'rainbow']);
  const DIRECTIONS = Object.freeze(['ltr', 'rtl']);
  const MESSAGE_KINDS = Object.freeze(['hello', 'welcome', 'ping', 'pong', 'ready', 'cue', 'cancel', 'ack', 'leave']);

  class ValidationError extends Error {
    constructor(message) {
      super(message);
      this.name = 'ValidationError';
    }
  }

  const fail = message => { throw new ValidationError(message); };
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isFiniteNumber = value => typeof value === 'number' && Number.isFinite(value);
  const isInteger = value => Number.isInteger(value);
  const byteLength = value => new TextEncoder().encode(value).byteLength;
  function object(value, name) {
    if (!isObject(value) || Object.getPrototypeOf(value) !== Object.prototype) fail(`${name} must be an object.`);
    return value;
  }

  function exactKeys(value, allowed, required, name) {
    object(value, name);
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key)) fail(`${name} contains an unsupported field.`);
    }
    for (const key of required) {
      if (!Object.hasOwn(value, key)) fail(`${name} is missing ${key}.`);
    }
  }

  function shortString(value, max, pattern, name) {
    if (typeof value !== 'string' || value.length > max || (pattern && !pattern.test(value))) fail(`Invalid ${name}.`);
    return value;
  }

  function numberIn(value, min, max, integer, name) {
    if (!isFiniteNumber(value) || value < min || value > max || (integer && !isInteger(value))) fail(`Invalid ${name}.`);
    return value;
  }

  function token(value, max, name) {
    return shortString(value, max, /^[A-Za-z0-9_-]+$/, name);
  }

  function enumValue(value, values, name) {
    if (!values.includes(value)) fail(`Unsupported ${name}.`);
    return value;
  }

  function normalizeCueConfig(value) {
    exactKeys(value, ['source', 'text', 'color', 'band', 'bright', 'dir', 'seed'], ['source', 'text', 'color', 'band', 'bright', 'dir', 'seed'], 'cue config');
    const text = value.text;
    if (typeof text !== 'string' || [...text].length > LIMITS.TEXT_LENGTH || byteLength(text) > LIMITS.TEXT_BYTES) fail('Invalid cue text.');
    return {
      source: enumValue(value.source, SOURCES, 'source'),
      text,
      color: enumValue(value.color, COLORS, 'colour'),
      band: numberIn(value.band, 5, 100, false, 'brush width'),
      bright: numberIn(value.bright, 10, 100, false, 'brightness'),
      dir: enumValue(value.dir, DIRECTIONS, 'direction'),
      seed: numberIn(value.seed, 1, 2147483646, true, 'source seed'),
    };
  }

  function normalizeCue(value) {
    exactKeys(value, ['id', 'startAt', 'durationMs', 'config', 'partIndex', 'partCount'], ['id', 'startAt', 'durationMs', 'config', 'partIndex', 'partCount'], 'cue');
    const partCount = numberIn(value.partCount, 1, LIMITS.MAX_PARTS, true, 'part count');
    const partIndex = numberIn(value.partIndex, 0, partCount - 1, true, 'part index');
    return {
      id: token(value.id, 64, 'cue id'),
      startAt: numberIn(value.startAt, 0, LIMITS.MAX_CLOCK_MS, false, 'cue start'),
      durationMs: numberIn(value.durationMs, 2000, LIMITS.MAX_CUE_MS, false, 'cue duration'),
      config: normalizeCueConfig(value.config),
      partIndex,
      partCount,
    };
  }

  function normalizeMessage(value) {
    exactKeys(
      value,
      ['protocol', 'version', 'kind', 'room', 'sender', 'recipient', 'sentAt', 'conductorAt', 'rttMs', 'ready', 'cue', 'cueId', 'status', 'reason'],
      ['protocol', 'version', 'kind', 'room', 'sender'],
      'message'
    );
    if (value.protocol !== PROTOCOL || value.version !== VERSION) fail('Unsupported orchestra protocol.');
    const kind = enumValue(value.kind, MESSAGE_KINDS, 'message kind');
    const kindFields = {
      hello: { allowed: [], required: [] },
      welcome: { allowed: [], required: ['recipient'] },
      ping: { allowed: ['sentAt'], required: ['sentAt'] },
      pong: { allowed: ['sentAt', 'conductorAt'], required: ['sentAt', 'conductorAt'] },
      ready: { allowed: ['ready', 'rttMs'], required: ['ready', 'rttMs'] },
      cue: { allowed: ['cue'], required: ['cue'] },
      cancel: { allowed: ['cueId', 'reason'], required: ['cueId'] },
      ack: { allowed: ['cueId', 'status', 'reason'], required: ['cueId', 'status'] },
      leave: { allowed: ['reason'], required: [] },
    }[kind];
    exactKeys(
      value,
      ['protocol', 'version', 'kind', 'room', 'sender', 'recipient', ...kindFields.allowed],
      ['protocol', 'version', 'kind', 'room', 'sender', ...kindFields.required],
      `${kind} message`
    );
    const normalized = {
      protocol: PROTOCOL,
      version: VERSION,
      kind,
      room: token(value.room, LIMITS.ROOM_LENGTH, 'room code'),
      sender: token(value.sender, LIMITS.SENDER_LENGTH, 'sender id'),
    };
    if (Object.hasOwn(value, 'recipient')) normalized.recipient = token(value.recipient, LIMITS.SENDER_LENGTH, 'recipient id');
    if (kind === 'welcome' && !normalized.recipient) fail('Welcome needs a recipient.');
    if (kind === 'ping') normalized.sentAt = numberIn(value.sentAt, 0, LIMITS.MAX_CLOCK_MS, false, 'ping time');
    if (kind === 'pong') {
      normalized.sentAt = numberIn(value.sentAt, 0, LIMITS.MAX_CLOCK_MS, false, 'ping time');
      normalized.conductorAt = numberIn(value.conductorAt, 0, LIMITS.MAX_CLOCK_MS, false, 'conductor time');
    }
    if (kind === 'ready') {
      if (typeof value.ready !== 'boolean') fail('Ready flag must be boolean.');
      normalized.ready = value.ready;
      normalized.rttMs = numberIn(value.rttMs ?? 0, 0, LIMITS.MAX_CLOCK_RTT, false, 'round-trip time');
    }
    if (kind === 'cue') normalized.cue = normalizeCue(value.cue);
    if (kind === 'cancel') {
      normalized.cueId = value.cueId === undefined ? '' : token(value.cueId, 64, 'cue id');
      normalized.reason = shortString(value.reason ?? '', 120, null, 'cancel reason');
    }
    if (kind === 'ack') {
      normalized.cueId = token(value.cueId, 64, 'cue id');
      normalized.status = enumValue(value.status, ['ready', 'painting', 'done', 'stopped', 'error'], 'cue status');
      normalized.reason = shortString(value.reason ?? '', 120, null, 'acknowledgement reason');
    }
    if (kind === 'leave') normalized.reason = shortString(value.reason ?? '', 120, null, 'leave reason');
    return normalized;
  }

  function encodeWire(value) {
    const normalized = normalizeMessage(value);
    const json = JSON.stringify(normalized);
    if (byteLength(json) > LIMITS.WIRE_BYTES) fail('Orchestra message is too large.');
    return json;
  }

  function decodeWire(raw) {
    if (typeof raw !== 'string' || raw.length > LIMITS.WIRE_BYTES || byteLength(raw) > LIMITS.WIRE_BYTES) fail('Orchestra message is too large.');
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch { fail('Orchestra message is not valid JSON.'); }
    return normalizeMessage(parsed);
  }

  function normalizeSignal(value) {
    exactKeys(value, ['protocol', 'version', 'kind', 'room', 'createdAt', 'description'], ['protocol', 'version', 'kind', 'room', 'createdAt', 'description'], 'signal');
    exactKeys(value.description, ['type', 'sdp'], ['type', 'sdp'], 'session description');
    if (value.protocol !== PROTOCOL || value.version !== VERSION) fail('Unsupported orchestra invite.');
    enumValue(value.kind, ['offer', 'answer'], 'signal kind');
    enumValue(value.description.type, ['offer', 'answer'], 'description type');
    if (value.kind !== value.description.type) fail('Signal type does not match its payload.');
    if (typeof value.description.sdp !== 'string' || !value.description.sdp.trim() || byteLength(value.description.sdp) > LIMITS.SIGNAL_BYTES - 2048) fail('Session description is empty or too large.');
    return {
      protocol: PROTOCOL,
      version: VERSION,
      kind: value.kind,
      room: token(value.room, LIMITS.ROOM_LENGTH, 'room code'),
      createdAt: numberIn(value.createdAt, 0, 1e15, false, 'signal creation time'),
      description: { type: value.description.type, sdp: value.description.sdp },
    };
  }

  function encodeSignal(value) {
    const json = JSON.stringify(normalizeSignal(value));
    if (byteLength(json) > LIMITS.SIGNAL_BYTES) fail('Pairing data is too large.');
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(binary, 'binary').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function signalCode(input) {
    if (typeof input !== 'string') fail('Pairing code must be text.');
    const trimmed = input.trim();
    if (!trimmed || trimmed.length > LIMITS.SIGNAL_TEXT) fail('Pairing code is empty or too large.');
    let code = trimmed;
    if (/^https?:/i.test(code)) {
      let url;
      try { url = new URL(code); }
      catch { fail('Pairing URL is invalid.'); }
      code = url.hash;
    }
    code = code.replace(/^#/, '');
    const match = /^(?:join|answer)=([A-Za-z0-9_-]+)$/.exec(code);
    if (match) code = match[1];
    if (!/^[A-Za-z0-9_-]+$/.test(code)) fail('Pairing code contains unsupported characters.');
    return code;
  }

  function decodeSignal(input, expectedKind) {
    const code = signalCode(input);
    const padded = code.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - code.length % 4) % 4);
    let binary;
    try {
      binary = typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('binary');
    } catch { fail('Pairing code could not be decoded.'); }
    if (binary.length > LIMITS.SIGNAL_BYTES) fail('Pairing data is too large.');
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    let parsed;
    try { parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { fail('Pairing code is not valid UTF-8 JSON.'); }
    const normalized = normalizeSignal(parsed);
    if (expectedKind && normalized.kind !== expectedKind) fail(`Expected an ${expectedKind} code.`);
    if (Date.now() - normalized.createdAt > 60 * 60 * 1000 || normalized.createdAt - Date.now() > 5 * 60 * 1000) fail('Pairing code is outside its one-hour validity window.');
    return normalized;
  }

  class ClockSync {
    constructor(sampleLimit = 9) {
      if (!Number.isInteger(sampleLimit) || sampleLimit < 1 || sampleLimit > 32) fail('Invalid clock sample limit.');
      this.sampleLimit = sampleLimit;
      this.samples = [];
      this.offsetMs = 0;
    }

    addSample(sentAt, receivedAt, conductorAt) {
      numberIn(sentAt, 0, LIMITS.MAX_CLOCK_MS, false, 'ping send time');
      numberIn(receivedAt, 0, LIMITS.MAX_CLOCK_MS, false, 'ping receive time');
      numberIn(conductorAt, 0, LIMITS.MAX_CLOCK_MS, false, 'conductor time');
      const rttMs = receivedAt - sentAt;
      if (rttMs < 0 || rttMs > LIMITS.MAX_CLOCK_RTT) fail('Clock round trip is outside the supported range.');
      const offsetMs = conductorAt - (sentAt + receivedAt) / 2;
      this.samples.push({ rttMs, offsetMs });
      if (this.samples.length > this.sampleLimit) this.samples.shift();
      const preferred = [...this.samples].sort((a, b) => a.rttMs - b.rttMs).slice(0, Math.min(4, this.samples.length));
      const offsets = preferred.map(sample => sample.offsetMs).sort((a, b) => a - b);
      const middle = Math.floor(offsets.length / 2);
      this.offsetMs = offsets.length % 2 ? offsets[middle] : (offsets[middle - 1] + offsets[middle]) / 2;
      this.rttMs = preferred.reduce((sum, sample) => sum + sample.rttMs, 0) / preferred.length;
      return this.snapshot();
    }

    now(localNow) {
      numberIn(localNow, 0, LIMITS.MAX_CLOCK_MS, false, 'local clock');
      return localNow + this.offsetMs;
    }

    snapshot() {
      return Object.freeze({
        ready: this.samples.length > 0,
        offsetMs: this.offsetMs,
        rttMs: this.rttMs ?? 0,
        uncertaintyMs: (this.rttMs ?? 0) / 2,
        samples: this.samples.length,
      });
    }
  }

  function cueState(cue, conductorNow) {
    const value = normalizeCue(cue);
    numberIn(conductorNow, 0, LIMITS.MAX_CLOCK_MS, false, 'shared clock');
    const until = value.startAt - conductorNow;
    if (until > 0) return Object.freeze({ phase: 'waiting', countdown: Math.ceil(until / 1000), progress: 0, remainingMs: until });
    const elapsed = -until;
    if (elapsed >= value.durationMs) return Object.freeze({ phase: 'done', countdown: 0, progress: 1, remainingMs: 0 });
    return Object.freeze({ phase: 'painting', countdown: 0, progress: Math.max(0, elapsed / value.durationMs), remainingMs: value.durationMs - elapsed });
  }

  function partSpan(width, partIndex, partCount) {
    numberIn(partCount, 1, LIMITS.MAX_PARTS, true, 'part count');
    numberIn(width, partCount, 100000, true, 'source width');
    numberIn(partIndex, 0, partCount - 1, true, 'part index');
    const start = Math.floor(width * partIndex / partCount);
    const end = partIndex === partCount - 1 ? width : Math.floor(width * (partIndex + 1) / partCount);
    return Object.freeze({ start, end, length: end - start });
  }

  function randomToken(length = 12) {
    if (!isInteger(length) || length < 4 || length > 48) fail('Invalid token length.');
    const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
    const bytes = new Uint8Array(length);
    if (!globalThis.crypto?.getRandomValues) fail('Secure random values are unavailable in this browser.');
    globalThis.crypto.getRandomValues(bytes);
    return [...bytes].map(value => alphabet[value % alphabet.length]).join('');
  }

  return Object.freeze({
    PROTOCOL,
    VERSION,
    LIMITS,
    SOURCES,
    COLORS,
    DIRECTIONS,
    ValidationError,
    normalizeCue,
    normalizeMessage,
    encodeWire,
    decodeWire,
    encodeSignal,
    decodeSignal,
    ClockSync,
    cueState,
    partSpan,
    randomToken,
    byteLength,
  });
});
