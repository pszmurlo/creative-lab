const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Switchboard = require('../lab-switchboard.js');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const NOW = 1700000000000;
let checks = 0;

function check(name, fn) {
  fn();
  checks++;
  process.stdout.write(`ok ${String(checks).padStart(2, '0')} - ${name}\n`);
}

async function checkAsync(name, fn) {
  await fn();
  checks++;
  process.stdout.write(`ok ${String(checks).padStart(2, '0')} - ${name}\n`);
}

function fixture(overrides = {}) {
  return {
    format: Switchboard.FORMAT,
    version: Switchboard.VERSION,
    kind: 'image',
    id: 'fixture-1',
    source: 'dither',
    target: 'light-brush',
    title: 'Dither Booth photo',
    mime: 'image/png',
    width: 1,
    height: 1,
    createdAt: NOW,
    dataUrl: PNG,
    ...overrides,
  };
}

function expectCode(code, fn) {
  assert.throws(fn, error => error instanceof Switchboard.SwitchboardError && error.code === code);
}

function memoryStorage(initial = null) {
  let value = initial;
  return {
    getItem(key) { assert.equal(key, Switchboard.STORAGE_KEY); return value; },
    setItem(key, next) { assert.equal(key, Switchboard.STORAGE_KEY); value = next; },
    removeItem(key) { assert.equal(key, Switchboard.STORAGE_KEY); value = null; },
    value() { return value; },
  };
}

async function main() {
  check('valid capsule round-trips', () => {
    const capsule = Switchboard.validateArtifact(fixture(), { now: NOW + 1000 });
    assert.deepEqual(Switchboard.parseArtifactText(JSON.stringify(capsule)), capsule);
  });

  check('canvas conversion creates a versioned PNG capsule', () => {
    const canvas = { width: 1, height: 1, toDataURL: type => { assert.equal(type, 'image/png'); return PNG; } };
    const capsule = Switchboard.createImageArtifact(canvas, {
      id: 'canvas-1', source: 'dither', target: 'light-brush', title: 'Photo', now: NOW,
    });
    assert.equal(capsule.dataUrl, PNG);
    assert.equal(capsule.createdAt, NOW);
  });

  check('malformed JSON is rejected', () => {
    expectCode('invalid-json', () => Switchboard.parseArtifactText('{nope'));
  });

  check('unsupported format and version are rejected', () => {
    expectCode('format', () => Switchboard.validateArtifact(fixture({ format: 'other' }), { now: NOW }));
    expectCode('version', () => Switchboard.validateArtifact(fixture({ version: 2 }), { now: NOW }));
  });

  check('unsupported kinds and MIME types are rejected', () => {
    expectCode('kind', () => Switchboard.validateArtifact(fixture({ kind: 'text' }), { now: NOW }));
    expectCode('mime', () => Switchboard.validateArtifact(fixture({ mime: 'image/jpeg' }), { now: NOW }));
  });

  check('bad tokens, titles, and identifiers are rejected', () => {
    expectCode('experiment', () => Switchboard.validateArtifact(fixture({ source: '../dither' }), { now: NOW }));
    expectCode('id', () => Switchboard.validateArtifact(fixture({ id: '<script>' }), { now: NOW }));
    expectCode('title', () => Switchboard.validateArtifact(fixture({ title: ' ' }), { now: NOW }));
  });

  check('declared dimensions must match the PNG and stay bounded', () => {
    expectCode('dimensions', () => Switchboard.validateArtifact(fixture({ width: 2 }), { now: NOW }));
    expectCode('dimensions', () => Switchboard.validateArtifact(fixture({ width: 32768, height: 32768 }), { now: NOW }));
  });

  check('unsafe or malformed data URLs are rejected', () => {
    expectCode('mime', () => Switchboard.validateArtifact(fixture({ dataUrl: 'https://example.test/image.png' }), { now: NOW }));
    expectCode('malformed-data', () => Switchboard.validateArtifact(fixture({ dataUrl: 'data:image/png;base64,AAAA' }), { now: NOW }));
    expectCode('malformed-data', () => Switchboard.validateArtifact(fixture({ dataUrl: PNG.slice(0, -8) + 'AAAA' }), { now: NOW }));
  });

  check('oversized encoded images are rejected', () => {
    const data = Buffer.alloc(Switchboard.MAX_BINARY_BYTES + 1).toString('base64');
    expectCode('too-large', () => Switchboard.validateArtifact(fixture({ dataUrl: `data:image/png;base64,${data}` }), { now: NOW }));
  });

  check('same-target inbox writes and reads round-trip', () => {
    const storage = memoryStorage();
    const written = Switchboard.writeInbox(fixture(), { storage, now: NOW });
    const read = Switchboard.readInbox({ storage, target: 'light-brush', now: NOW + 10 });
    assert.equal(written.ok, true);
    assert.equal(read.ok, true);
    assert.deepEqual(read.artifact, written.artifact);
  });

  check('other-target inbox data is left untouched', () => {
    const storage = memoryStorage(JSON.stringify(fixture({ target: 'poster-machine' })));
    const read = Switchboard.readInbox({ storage, target: 'light-brush', now: NOW + 10 });
    assert.equal(read.artifact, null);
    assert.equal(read.otherTarget, 'poster-machine');
    assert.notEqual(storage.value(), null);
  });

  check('expired inbox data is discarded but old files remain portable', () => {
    const old = fixture({ createdAt: NOW - Switchboard.MAX_AGE_MS - 1 });
    const storage = memoryStorage(JSON.stringify(old));
    const read = Switchboard.readInbox({ storage, target: 'light-brush', now: NOW });
    assert.equal(read.code, 'expired');
    assert.equal(storage.value(), null);
    assert.equal(Switchboard.parseArtifactText(JSON.stringify(old), { now: NOW }).id, old.id);
  });

  check('malformed saved state is discarded', () => {
    const storage = memoryStorage('{broken');
    const read = Switchboard.readInbox({ storage, target: 'light-brush', now: NOW });
    assert.equal(read.code, 'malformed');
    assert.equal(read.discarded, true);
    assert.equal(storage.value(), null);
  });

  check('blocked storage returns recoverable errors', () => {
    const blocked = {
      getItem() { throw new Error('blocked'); },
      setItem() { throw new Error('blocked'); },
      removeItem() { throw new Error('blocked'); },
    };
    assert.equal(Switchboard.readInbox({ storage: blocked, target: 'light-brush', now: NOW }).code, 'storage-read');
    assert.equal(Switchboard.writeInbox(fixture(), { storage: blocked, now: NOW }).code, 'storage-write');
    assert.equal(Switchboard.removeInbox('fixture-1', { storage: blocked }).ok, false);
  });

  check('a stale dismissal cannot remove a newer inbox artifact', () => {
    const storage = memoryStorage(JSON.stringify(fixture({ id: 'newer' })));
    const result = Switchboard.removeInbox('older', { storage });
    assert.deepEqual(result, { ok: true, removed: false });
    assert.notEqual(storage.value(), null);
  });

  await checkAsync('image decoding falls back when createImageBitmap is unavailable', async () => {
    class FakeImage {
      set src(value) {
        assert.equal(value, PNG);
        this.naturalWidth = 1;
        this.naturalHeight = 1;
        queueMicrotask(() => this.onload());
      }
    }
    const image = await Switchboard.decodeImage(fixture(), { now: NOW, createImageBitmap: null, Image: FakeImage });
    assert.equal(image.naturalWidth, 1);
  });

  await checkAsync('image decoding falls back after createImageBitmap fails', async () => {
    class FakeImage {
      set src(value) { this.width = 1; this.height = 1; queueMicrotask(() => this.onload()); }
    }
    const image = await Switchboard.decodeImage(fixture(), {
      now: NOW,
      createImageBitmap: async () => { throw new Error('unsupported'); },
      Image: FakeImage,
    });
    assert.equal(image.width, 1);
  });

  await checkAsync('portable files use the same parser', async () => {
    const artifact = await Switchboard.readArtifactFile({
      size: JSON.stringify(fixture()).length,
      text: async () => JSON.stringify(fixture()),
    });
    assert.equal(artifact.source, 'dither');
  });

  check('changed pages load the shared support files and controls', () => {
    const root = path.resolve(__dirname, '..');
    const dither = fs.readFileSync(path.join(root, 'dither/index.html'), 'utf8');
    const light = fs.readFileSync(path.join(root, 'light-brush/index.html'), 'utf8');
    assert.match(dither, /lab-switchboard\.css/);
    assert.match(dither, /lab-switchboard\.js/);
    assert.match(dither, /Send to Light Brush/);
    assert.match(light, /Import switchboard file/);
    assert.match(light, /readInbox\(\{ target: 'light-brush' \}\)/);
  });

  check('all inline JavaScript still parses', () => {
    const root = path.resolve(__dirname, '..');
    for (const relative of ['dither/index.html', 'light-brush/index.html']) {
      const html = fs.readFileSync(path.join(root, relative), 'utf8');
      const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
      scripts.forEach((match, index) => new vm.Script(match[1], { filename: `${relative}:inline-${index + 1}` }));
    }
  });

  console.log(`Lab Switchboard: ${checks} checks passed`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
