/* Creative Lab Switchboard: versioned, local-only image handoffs between experiments. */
(function (root) {
  'use strict';

  const FORMAT = 'creative-lab-switchboard';
  const VERSION = 1;
  const STORAGE_KEY = 'creative-lab:switchboard:v1';
  const MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const MAX_BINARY_BYTES = 3 * 1024 * 1024;
  const MAX_FILE_CHARS = 4.25 * 1024 * 1024;
  const MAX_DIMENSION = 32768;
  const MAX_PIXELS = 40000000;
  const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
  const EXPERIMENTS = Object.freeze({
    dither: 'Dither Booth',
    'light-brush': 'Light Brush',
  });

  class SwitchboardError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'SwitchboardError';
      this.code = code;
    }
  }

  const fail = (code, message) => { throw new SwitchboardError(code, message); };
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isToken = value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(value);

  function base64Info(payload) {
    if (!payload || payload.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) {
      fail('malformed-data', 'The image data is not valid base64 PNG data.');
    }
    const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
    const bytes = payload.length / 4 * 3 - padding;
    if (!Number.isSafeInteger(bytes) || bytes <= 0) fail('malformed-data', 'The image data is empty or invalid.');
    if (bytes > MAX_BINARY_BYTES) {
      fail('too-large', `The image is over the ${formatBytes(MAX_BINARY_BYTES)} local handoff limit.`);
    }
    return bytes;
  }

  function decodeBase64(payload) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const out = new Uint8Array(base64Info(payload));
    let at = 0;
    for (let i = 0; i < payload.length; i += 4) {
      const a = alphabet.indexOf(payload[i]);
      const b = alphabet.indexOf(payload[i + 1]);
      const c = payload[i + 2] === '=' ? 0 : alphabet.indexOf(payload[i + 2]);
      const d = payload[i + 3] === '=' ? 0 : alphabet.indexOf(payload[i + 3]);
      if (a < 0 || b < 0 || c < 0 || d < 0) fail('malformed-data', 'The PNG data is malformed.');
      out[at++] = (a << 2) | (b >> 4);
      if (payload[i + 2] !== '=') out[at++] = ((b & 15) << 4) | (c >> 2);
      if (payload[i + 3] !== '=') out[at++] = ((c & 3) << 6) | d;
    }
    return out;
  }

  function pngDimensions(dataUrl) {
    const prefix = 'data:image/png;base64,';
    if (!dataUrl.startsWith(prefix)) {
      fail('mime', 'Only PNG image capsules are supported by this version of Lab Switchboard.');
    }
    const payload = dataUrl.slice(prefix.length);
    const bytes = base64Info(payload);
    const png = decodeBase64(payload);
    if (bytes < 45 || PNG_SIGNATURE.some((byte, i) => png[i] !== byte)) {
      fail('malformed-data', 'The image is not a valid PNG file.');
    }
    const read = start => (((png[start] * 256 + png[start + 1]) * 256 + png[start + 2]) * 256 + png[start + 3]) >>> 0;
    let offset = 8, sawIHDR = false, sawIDAT = false, sawIEND = false;
    while (offset < png.length) {
      if (png.length - offset < 12) fail('malformed-data', 'The PNG contains a truncated chunk.');
      const length = read(offset);
      if (length > png.length - offset - 12) fail('malformed-data', 'The PNG contains an invalid chunk length.');
      const type = String.fromCharCode(png[offset + 4], png[offset + 5], png[offset + 6], png[offset + 7]);
      if (!/^[A-Za-z]{4}$/.test(type)) fail('malformed-data', 'The PNG contains an invalid chunk type.');
      if (!sawIHDR && (offset !== 8 || type !== 'IHDR' || length !== 13)) {
        fail('malformed-data', 'The PNG is missing a valid IHDR chunk.');
      }
      if (type === 'IHDR') {
        if (sawIHDR) fail('malformed-data', 'The PNG contains more than one IHDR chunk.');
        sawIHDR = true;
      }
      if (type === 'IDAT') sawIDAT = true;
      offset += length + 12;
      if (type === 'IEND') {
        if (length !== 0 || offset !== png.length) fail('malformed-data', 'The PNG has an invalid end chunk.');
        sawIEND = true;
        break;
      }
    }
    if (!sawIHDR || !sawIDAT || !sawIEND) fail('malformed-data', 'The PNG is missing required image chunks.');
    return { width: read(16), height: read(20), bytes };
  }

  function validateArtifact(input, options = {}) {
    const now = options.now ?? Date.now();
    if (!isObject(input)) fail('envelope', 'The switchboard file does not contain an artifact.');
    if (input.format !== FORMAT) fail('format', 'This file is not a Creative Lab switchboard capsule.');
    if (input.version !== VERSION) fail('version', 'This switchboard capsule version is not supported.');
    if (input.kind !== 'image') fail('kind', 'Only image artifacts are supported in this switchboard version.');
    if (typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(input.id)) {
      fail('id', 'The switchboard artifact has an invalid identifier.');
    }
    if (!isToken(input.source) || !isToken(input.target)) {
      fail('experiment', 'The switchboard capsule names an invalid source or target.');
    }
    if (input.mime !== 'image/png') {
      fail('mime', 'Only PNG image capsules are supported by this version of Lab Switchboard.');
    }
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120) {
      fail('title', 'The switchboard artifact needs a short title.');
    }
    if (!Number.isSafeInteger(input.width) || !Number.isSafeInteger(input.height)
      || input.width < 1 || input.height < 1
      || input.width > MAX_DIMENSION || input.height > MAX_DIMENSION
      || input.width * input.height > MAX_PIXELS) {
      fail('dimensions', 'The switchboard image dimensions are invalid or too large.');
    }
    if (!Number.isSafeInteger(input.createdAt) || input.createdAt <= 0 || input.createdAt > now + MAX_AGE_MS) {
      fail('created-at', 'The switchboard artifact has an invalid creation time.');
    }
    if (typeof input.dataUrl !== 'string') fail('data', 'The switchboard artifact has no image data.');
    const image = pngDimensions(input.dataUrl);
    if (image.width !== input.width || image.height !== input.height) {
      fail('dimensions', 'The capsule dimensions do not match its PNG data.');
    }
    if (options.enforceExpiry !== false && now - input.createdAt > MAX_AGE_MS) {
      fail('expired', 'That local handoff expired. Send it again from its original experiment.');
    }
    return Object.freeze({
      format: FORMAT,
      version: VERSION,
      kind: 'image',
      id: input.id,
      source: input.source,
      target: input.target,
      title: input.title.trim(),
      mime: 'image/png',
      width: input.width,
      height: input.height,
      createdAt: input.createdAt,
      dataUrl: input.dataUrl,
    });
  }

  function parseArtifactText(text, options = {}) {
    if (typeof text !== 'string' || text.length > MAX_FILE_CHARS) {
      fail('too-large', 'That switchboard file is too large to import safely.');
    }
    let parsed;
    try { parsed = JSON.parse(text); }
    catch { fail('invalid-json', 'That file is not valid switchboard JSON.'); }
    return validateArtifact(parsed, { ...options, enforceExpiry: false });
  }

  function serializeArtifact(artifact) {
    return JSON.stringify(validateArtifact(artifact, { enforceExpiry: false }));
  }

  function randomId() {
    try {
      if (typeof root.crypto?.randomUUID === 'function') return root.crypto.randomUUID();
      if (typeof root.crypto?.getRandomValues === 'function') {
        const values = new Uint32Array(4);
        root.crypto.getRandomValues(values);
        return Array.from(values, value => value.toString(16).padStart(8, '0')).join('-');
      }
    } catch {}
    return `lab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }

  function createImageArtifact(canvas, options = {}) {
    if (!canvas || !Number.isInteger(canvas.width) || !Number.isInteger(canvas.height)
      || typeof canvas.toDataURL !== 'function') {
      fail('canvas', 'No canvas image is available to send.');
    }
    const artifact = {
      format: FORMAT,
      version: VERSION,
      kind: 'image',
      id: options.id || randomId(),
      source: options.source,
      target: options.target,
      title: options.title,
      mime: 'image/png',
      width: canvas.width,
      height: canvas.height,
      createdAt: options.now ?? Date.now(),
      dataUrl: canvas.toDataURL('image/png'),
    };
    return validateArtifact(artifact, { now: options.now ?? Date.now(), enforceExpiry: false });
  }

  function defaultStorage() {
    try { return root.localStorage || null; }
    catch { return null; }
  }

  function storageFrom(options) {
    return Object.prototype.hasOwnProperty.call(options, 'storage') ? options.storage : defaultStorage();
  }

  function discard(storage) {
    try { storage?.removeItem(STORAGE_KEY); return true; }
    catch { return false; }
  }

  function writeInbox(artifact, options = {}) {
    const storage = storageFrom(options);
    if (!storage) return { ok: false, code: 'storage-unavailable', error: new SwitchboardError('storage', 'Local browser storage is unavailable.') };
    const value = validateArtifact(artifact, { now: options.now ?? Date.now(), enforceExpiry: false });
    const text = JSON.stringify(value);
    if (text.length > MAX_FILE_CHARS) fail('too-large', 'The local switchboard handoff is too large to store.');
    try { storage.setItem(STORAGE_KEY, text); }
    catch { return { ok: false, code: 'storage-write', error: new SwitchboardError('storage', 'This browser could not save the local handoff.') }; }
    return { ok: true, artifact: value };
  }

  function readInbox(options = {}) {
    const storage = storageFrom(options);
    if (!storage) return { ok: false, artifact: null, code: 'storage-unavailable', error: new SwitchboardError('storage', 'Local browser storage is unavailable.') };
    let text;
    try { text = storage.getItem(STORAGE_KEY); }
    catch { return { ok: false, artifact: null, code: 'storage-read', error: new SwitchboardError('storage', 'This browser could not read the local handoff.') }; }
    if (text === null) return { ok: true, artifact: null };
    let artifact;
    try {
      if (text.length > MAX_FILE_CHARS) fail('too-large', 'The saved local handoff is too large to read safely.');
      artifact = validateArtifact(JSON.parse(text), { now: options.now ?? Date.now(), enforceExpiry: true });
    } catch (error) {
      discard(storage);
      const safe = error instanceof SwitchboardError ? error : new SwitchboardError('malformed', 'The saved local handoff is malformed and was ignored.');
      return { ok: false, artifact: null, code: safe.code, discarded: true, error: safe };
    }
    if (options.target && artifact.target !== options.target) return { ok: true, artifact: null, otherTarget: artifact.target };
    return { ok: true, artifact };
  }

  function removeInbox(id, options = {}) {
    const storage = storageFrom(options);
    if (!storage) return { ok: false, removed: false };
    try {
      if (id) {
        const text = storage.getItem(STORAGE_KEY);
        if (text === null) return { ok: true, removed: false };
        let saved;
        try { saved = JSON.parse(text); }
        catch { storage.removeItem(STORAGE_KEY); return { ok: true, removed: true }; }
        if (saved.id !== id) return { ok: true, removed: false };
      }
      storage.removeItem(STORAGE_KEY);
      return { ok: true, removed: true };
    } catch { return { ok: false, removed: false }; }
  }

  async function readArtifactFile(file) {
    if (!file) fail('file', 'No switchboard file was selected.');
    if (Number.isFinite(file.size) && file.size > MAX_FILE_CHARS) {
      fail('too-large', 'That switchboard file is too large to import safely.');
    }
    let text;
    if (typeof file.text === 'function') text = await file.text();
    else {
      if (typeof root.FileReader !== 'function') fail('unsupported', 'This browser cannot read a switchboard file.');
      text = await new Promise((resolve, reject) => {
        const reader = new root.FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new SwitchboardError('file', 'The switchboard file could not be read.'));
        reader.readAsText(file);
      });
    }
    return parseArtifactText(text);
  }

  function fileName(artifact) {
    const source = String(artifact.source || 'artifact').replace(/[^a-z0-9-]/g, '-');
    const title = String(artifact.title || 'image').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'image';
    return `${source}-${title}.lab.json`;
  }

  function downloadArtifact(artifact, options = {}) {
    const text = serializeArtifact(artifact);
    const doc = options.document || root.document;
    if (!doc?.createElement) fail('unsupported', 'This browser cannot save a switchboard file.');
    const anchor = doc.createElement('a');
    let url;
    if (typeof root.Blob === 'function' && typeof root.URL?.createObjectURL === 'function') {
      url = root.URL.createObjectURL(new root.Blob([text], { type: 'application/json' }));
      anchor.href = url;
    } else {
      anchor.href = `data:application/json;charset=utf-8,${encodeURIComponent(text)}`;
    }
    anchor.download = options.name || fileName(artifact);
    anchor.hidden = true;
    doc.body.append(anchor);
    anchor.click();
    anchor.remove();
    if (url) setTimeout(() => root.URL.revokeObjectURL(url), 2000);
    return anchor.download;
  }

  function dataUrlBlob(dataUrl) {
    const payload = dataUrl.slice(dataUrl.indexOf(',') + 1);
    if (typeof root.atob !== 'function') return null;
    const binary = root.atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new root.Blob([bytes], { type: 'image/png' });
  }

  function assertDecodedSize(image, artifact) {
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (width !== artifact.width || height !== artifact.height) {
      image.close?.();
      fail('dimensions', 'The PNG opened with dimensions that do not match its capsule.');
    }
  }

  async function decodeImage(artifact, options = {}) {
    const valid = validateArtifact(artifact, { now: options.now ?? Date.now(), enforceExpiry: false });
    const factory = Object.prototype.hasOwnProperty.call(options, 'createImageBitmap')
      ? options.createImageBitmap
      : root.createImageBitmap;
    if (typeof factory === 'function' && typeof root.Blob === 'function') {
      const blob = dataUrlBlob(valid.dataUrl);
      if (blob) {
        try {
          const image = await factory(blob);
          assertDecodedSize(image, valid);
          return image;
        } catch (error) {
          if (error instanceof SwitchboardError) throw error;
        }
      }
    }
    const ImageConstructor = options.Image || root.Image;
    if (typeof ImageConstructor !== 'function') fail('unsupported', 'This browser cannot decode the switchboard image.');
    const image = await new Promise((resolve, reject) => {
      const candidate = new ImageConstructor();
      candidate.onload = () => resolve(candidate);
      candidate.onerror = () => reject(new SwitchboardError('decode', 'The PNG could not be decoded by this browser.'));
      candidate.src = valid.dataUrl;
    });
    assertDecodedSize(image, valid);
    return image;
  }

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function experimentName(id) {
    return EXPERIMENTS[id] || id.replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
  }

  const api = Object.freeze({
    FORMAT,
    VERSION,
    STORAGE_KEY,
    MAX_AGE_MS,
    MAX_BINARY_BYTES,
    SwitchboardError,
    validateArtifact,
    parseArtifactText,
    serializeArtifact,
    createImageArtifact,
    readArtifactFile,
    writeInbox,
    readInbox,
    removeInbox,
    downloadArtifact,
    decodeImage,
    formatBytes,
    experimentName,
  });

  root.LabSwitchboard = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
