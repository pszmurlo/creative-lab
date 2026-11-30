import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function load(contextGlobals = {}) {
  const code = fs.readFileSync(new URL('../shared/capabilities.js', import.meta.url), 'utf8');
  const context = { console, URL, setTimeout, clearTimeout, ...contextGlobals };
  context.globalThis = context;
  context.window = context;
  vm.createContext(context);
  vm.runInContext(code, context);
  return context.labCapabilities;
}

test('capabilities return booleans and do not throw on missing globals', () => {
  const caps = load({ navigator: {}, document: {}, isSecureContext: false });
  const all = caps.all();
  for (const [k, v] of Object.entries(all)) assert.equal(typeof v, 'boolean', k);
  assert.equal(all.camera, false);
  assert.equal(all.webSerial, false);
});

test('capabilities detect present APIs', () => {
  const store = new Map();
  const caps = load({
    navigator: { mediaDevices: { getUserMedia(){} }, wakeLock: { request(){} }, serial: {}, requestMIDIAccess(){} },
    document: {},
    isSecureContext: true,
    AudioContext: function(){},
    OffscreenCanvas: function(){},
    NDEFReader: function(){},
    localStorage: { setItem:(k,v)=>store.set(k,v), removeItem:(k)=>store.delete(k) },
  });
  const all = caps.all();
  assert.equal(all.audioContext, true);
  assert.equal(all.camera, true);
  assert.equal(all.wakeLock, true);
  assert.equal(all.webSerial, true);
  assert.equal(all.webNFC, true);
  assert.equal(all.webMIDI, true);
  assert.equal(all.offscreenCanvas, true);
  assert.equal(all.storage, true);
});

test('message fallback', () => {
  const caps = load({ navigator: {}, document: {} });
  assert.match(caps.message('webSerial'), /Web Serial/);
  assert.match(caps.message('unknown'), /not available/);
});
