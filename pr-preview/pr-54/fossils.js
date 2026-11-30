// Browser Fossils: small, validated, portable Creative Lab state envelopes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BrowserFossils = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const FORMAT = 'creative-lab/fossil';
  const VERSION = 1;
  const LIMITS = Object.freeze({
    fileBytes: 16 * 1024,
    jsonBytes: 8 * 1024,
    fragmentChars: 4096,
    encodedBytes: 3 * 1024,
    titleBytes: 128,
  });
  const SPECS = Object.freeze({
    'perfect-parking': Object.freeze({
      version: 1,
      defaults: Object.freeze({ layout: 'grid', paper: 'A3', pens: 2, ghosts: 14, count: 12, seed: 1 }),
      defaultTitle: 'Perfect Parking',
    }),
  });

  class FossilError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'FossilError';
      this.code = code;
    }
  }

  const fail = (code, message) => { throw new FossilError(code, message); };
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const byteLength = text => new TextEncoder().encode(text).byteLength;
  function specFor(appId) {
    if (typeof appId !== 'string' || !Object.prototype.hasOwnProperty.call(SPECS, appId)) {
      fail('unknown-app', `This viewer does not support the “${String(appId)}” experiment.`);
    }
    return SPECS[appId];
  }

  function exactKeys(value, expected, label) {
    if (!record(value)) fail('invalid-shape', `${label} must be an object.`);
    const allowed = new Set(expected);
    for (const key of Object.keys(value)) {
      if (!allowed.has(key)) fail('unknown-field', `Unknown field “${label}.${key}”.`);
    }
    for (const key of expected) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) fail('missing-field', `Missing field “${label}.${key}”.`);
    }
  }

  function title(value) {
    if (typeof value !== 'string') fail('invalid-metadata', 'The fossil title must be text.');
    if (/[\u0000-\u001f\u007f]/.test(value)) fail('invalid-metadata', 'The fossil title contains control characters.');
    const out = value.normalize('NFC').trim().replace(/\s+/g, ' ');
    if (!out || byteLength(out) > LIMITS.titleBytes) fail('invalid-metadata', `The fossil title must be 1–${LIMITS.titleBytes} UTF-8 bytes.`);
    return out;
  }

  function createdAt(value) {
    if (typeof value !== 'string') fail('invalid-metadata', 'The fossil creation time must be an ISO timestamp.');
    const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
    if (!match) fail('invalid-metadata', 'The fossil creation time must be an ISO timestamp ending in Z.');
    const canonical = `${match[1]}.${(match[2] || '').padEnd(3, '0')}Z`;
    const date = new Date(canonical);
    if (!Number.isFinite(date.getTime()) || date.toISOString() !== canonical) fail('invalid-metadata', 'The fossil creation time is not a valid date.');
    return date.toISOString();
  }

  function state(appId, value) {
    if (appId !== 'perfect-parking') fail('unknown-app', `This page does not support the “${appId}” experiment.`);
    exactKeys(value, ['layout', 'paper', 'pens', 'ghosts', 'count', 'seed'], 'state');
    const enums = {
      layout: ['grid', 'street', 'rosette'],
      paper: ['A4', 'A3', 'Square'],
      pens: [1, 2],
    };
    for (const [key, allowed] of Object.entries(enums)) {
      if (!allowed.includes(value[key])) fail('invalid-state', `“state.${key}” must be one of ${allowed.join(', ')}.`);
    }
    const ranges = { ghosts: [4, 40], count: [1, 24], seed: [0, 1000000] };
    for (const [key, [min, max]] of Object.entries(ranges)) {
      if (!Number.isInteger(value[key]) || value[key] < min || value[key] > max) {
        fail('invalid-state', `“state.${key}” must be a whole number from ${min} to ${max}.`);
      }
    }
    return {
      layout: value.layout,
      paper: value.paper,
      pens: value.pens,
      ghosts: value.ghosts,
      count: value.count,
      seed: value.seed,
    };
  }

  function validateFossil(value) {
    if (!record(value)) fail('invalid-shape', 'A fossil must be a JSON object.');
    if (value.format !== FORMAT) fail('invalid-format', `This is not a ${FORMAT} file.`);
    if (!Number.isInteger(value.version)) fail('invalid-version', 'The fossil version must be a whole number.');
    if (value.version > VERSION) fail('future-version', `This fossil uses version ${value.version}; this viewer supports version ${VERSION}.`);
    if (value.version < VERSION) fail('unsupported-version', `This fossil uses unsupported version ${value.version}.`);
    exactKeys(value, ['format', 'version', 'app', 'metadata', 'state'], 'fossil');

    if (!record(value.app)) fail('invalid-shape', 'The fossil app must be an object.');
    exactKeys(value.app, ['id', 'version'], 'app');
    const spec = specFor(value.app.id);
    if (!Number.isInteger(value.app.version)) fail('invalid-app-version', 'The app schema version must be a whole number.');
    if (value.app.version > spec.version) {
      fail('future-app-version', `This ${value.app.id} fossil uses app version ${value.app.version}; this viewer supports ${spec.version}.`);
    }
    if (value.app.version < spec.version) fail('unsupported-app-version', `This ${value.app.id} app version is no longer supported.`);

    exactKeys(value.metadata, ['title', 'createdAt'], 'metadata');
    return {
      format: FORMAT,
      version: VERSION,
      app: { id: value.app.id, version: spec.version },
      metadata: {
        title: title(value.metadata.title),
        createdAt: createdAt(value.metadata.createdAt),
      },
      state: state(value.app.id, value.state),
    };
  }

  function createFossil(appId, rawState, options = {}) {
    const spec = specFor(appId);
    if (options === null || typeof options !== 'object' || Array.isArray(options)) fail('invalid-metadata', 'Fossil options must be an object.');
    const at = options.createdAt === undefined ? new Date() : options.createdAt;
    if (at instanceof Date && !Number.isFinite(at.getTime())) fail('invalid-metadata', 'The fossil creation time is not a valid date.');
    const iso = at instanceof Date ? at.toISOString() : String(at);
    return validateFossil({
      format: FORMAT,
      version: VERSION,
      app: { id: appId, version: spec.version },
      metadata: {
        title: options.title === undefined ? spec.defaultTitle : options.title,
        createdAt: iso,
      },
      state: rawState,
    });
  }

  function checkTextSize(text, limit, code) {
    const size = byteLength(text);
    if (size > limit) fail(code, `The fossil is ${size} bytes; the maximum is ${limit}.`);
    return size;
  }

  function parseFossilText(text) {
    if (typeof text !== 'string') fail('invalid-json', 'The fossil file must contain UTF-8 JSON.');
    checkTextSize(text, LIMITS.fileBytes, 'file-too-large');
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    checkTextSize(text, LIMITS.jsonBytes, 'payload-too-large');
    let value;
    try { value = JSON.parse(text); }
    catch (error) { fail('invalid-json', 'The fossil file is not valid JSON.'); }
    return validateFossil(value);
  }

  function parseFossilBytes(input) {
    let bytes;
    if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
    else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    else fail('invalid-json', 'The fossil file must contain UTF-8 JSON bytes.');
    if (bytes.byteLength > LIMITS.fileBytes) fail('file-too-large', `The fossil file is ${bytes.byteLength} bytes; the maximum is ${LIMITS.fileBytes}.`);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (error) { fail('invalid-json', 'The fossil file is not valid UTF-8 JSON.'); }
    return parseFossilText(text);
  }

  function serializeFossil(fossil, pretty = true) {
    const clean = validateFossil(fossil);
    const text = JSON.stringify(clean, null, pretty ? 2 : 0) + (pretty ? '\n' : '');
    checkTextSize(text, LIMITS.jsonBytes, 'payload-too-large');
    checkTextSize(text, LIMITS.fileBytes, 'file-too-large');
    return text;
  }

  function base64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function unbase64Url(text) {
    if (!text || !/^[A-Za-z0-9_-]+$/.test(text) || text.length % 4 === 1) fail('invalid-encoding', 'The fossil fragment is not valid base64url data.');
    let binary;
    try { binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4)); }
    catch (error) { fail('invalid-encoding', 'The fossil fragment is not valid base64url data.'); }
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    if (base64Url(bytes) !== text) fail('invalid-encoding', 'The fossil fragment is not canonical base64url data.');
    return bytes;
  }

  async function readAtMost(stream, limit) {
    const reader = stream.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
        size += chunk.byteLength;
        if (size > limit) {
          try { await reader.cancel('size limit'); } catch (error) {}
          fail('expanded-too-large', `The expanded fossil exceeds the ${limit}-byte limit.`);
        }
        chunks.push(chunk);
      }
    } finally {
      reader.releaseLock();
    }
    const out = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
    return out;
  }

  async function gzip(bytes) {
    if (typeof CompressionStream === 'undefined') fail('compression-unavailable', 'Gzip compression is not available in this browser.');
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    return readAtMost(stream, LIMITS.encodedBytes);
  }

  async function gunzip(bytes) {
    if (typeof DecompressionStream === 'undefined') fail('decompression-unavailable', 'This fossil is compressed, but this browser cannot read gzip fragments.');
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await readAtMost(stream, LIMITS.jsonBytes);
    } catch (error) {
      if (error instanceof FossilError) throw error;
      fail('invalid-compression', 'The fossil fragment contains damaged gzip data.');
    }
  }

  async function encodeFragment(fossil, options = {}) {
    const json = JSON.stringify(validateFossil(fossil));
    const bytes = new TextEncoder().encode(json);
    if (bytes.byteLength > LIMITS.jsonBytes) fail('payload-too-large', `The fossil JSON exceeds the ${LIMITS.jsonBytes}-byte limit.`);
    const raw = `u1.${base64Url(bytes)}`;
    const mode = options.compression === undefined ? 'auto' : options.compression;
    let out = raw;
    if (mode === 'gzip' || mode === 'auto' && typeof CompressionStream !== 'undefined') {
      try {
        const compressed = await gzip(bytes);
        const packed = `g1.${base64Url(compressed)}`;
        if (mode === 'gzip' || packed.length < out.length) out = packed;
      } catch (error) {
        if (mode === 'gzip') throw error;
      }
    } else if (mode !== 'none' && mode !== 'auto') {
      fail('invalid-option', 'Fragment compression must be auto, gzip, or none.');
    }
    if (out.length > LIMITS.fragmentChars) fail('fragment-too-large', `The fossil URL fragment exceeds the ${LIMITS.fragmentChars}-character limit.`);
    return out;
  }

  async function decodeFragment(fragment) {
    if (typeof fragment !== 'string') fail('invalid-encoding', 'The fossil fragment must be text.');
    if (fragment.length > LIMITS.fragmentChars) fail('fragment-too-large', `The fossil URL fragment exceeds the ${LIMITS.fragmentChars}-character limit.`);
    const match = /^(u1|g1)\.([A-Za-z0-9_-]+)$/.exec(fragment);
    if (!match) fail('invalid-encoding', 'The fossil fragment has an unknown or malformed encoding.');
    const bytes = unbase64Url(match[2]);
    if (bytes.byteLength > LIMITS.encodedBytes) fail('encoded-too-large', `The fossil fragment expands from more than ${LIMITS.encodedBytes} encoded bytes.`);
    const expanded = match[1] === 'g1' ? await gunzip(bytes) : bytes;
    if (expanded.byteLength > LIMITS.jsonBytes) fail('payload-too-large', `The fossil JSON exceeds the ${LIMITS.jsonBytes}-byte limit.`);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(expanded); }
    catch (error) { fail('invalid-encoding', 'The fossil fragment is not valid UTF-8.'); }
    return parseFossilText(text);
  }

  function normalizeLegacyState(appId, source) {
    const spec = specFor(appId);
    const get = key => {
      if (typeof source?.getAll === 'function') {
        const values = source.getAll(key);
        return values.length ? values[values.length - 1] : null;
      }
      if (typeof source?.get === 'function') return source.get(key);
      return source && Object.prototype.hasOwnProperty.call(source, key) ? source[key] : null;
    };
    const number = (key, fallback, min, max) => {
      const raw = get(key), value = raw === null ? fallback : Math.round(Number(raw));
      return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
    };
    const out = { ...spec.defaults };
    const layout = get('layout'), paper = get('paper');
    if (['grid', 'street', 'rosette'].includes(layout)) out.layout = layout;
    if (['A4', 'A3', 'Square'].includes(paper)) out.paper = paper;
    const pens = get('pens');
    if (pens !== null && [1, 2].includes(Number(pens))) out.pens = Number(pens);
    else if (pens !== null) out.pens = spec.defaults.pens;
    out.ghosts = number('ghosts', out.ghosts, 4, 40);
    out.count = number('count', out.count, 1, 24);
    out.seed = number('seed', out.seed, 0, 1000000);
    return state(appId, out);
  }

  function fragmentFromHash(hash) {
    const params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    const values = params.getAll('fossil');
    if (!values.length) return null;
    if (values.length !== 1) fail('ambiguous-fragment', 'The URL contains more than one fossil fragment.');
    for (const key of new Set(params.keys())) {
      if (key !== 'fossil') fail('ambiguous-fragment', 'A fossil URL cannot contain legacy state fields at the same time.');
    }
    return values[0];
  }

  return Object.freeze({
    FORMAT,
    VERSION,
    LIMITS,
    FossilError,
    validateFossil,
    createFossil,
    parseFossilText,
    parseFossilBytes,
    serializeFossil,
    encodeFragment,
    decodeFragment,
    normalizeLegacyState,
    fragmentFromHash,
  });
});
