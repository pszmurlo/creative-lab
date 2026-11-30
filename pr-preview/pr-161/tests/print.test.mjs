import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function load() {
  const code = fs.readFileSync(new URL('../shared/print.js', import.meta.url), 'utf8');
  const ctx = { console };
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(code, ctx); return ctx.labPrint;
}

test('unit conversions', () => {
  const p = load();
  assert.equal(p.mmToInch(25.4), 1);
  assert.equal(p.inchToMm(1), 25.4);
  assert.equal(p.ptToMm(72), 25.4);
  assert.equal(p.mmToPx(25.4, 203), 203);
});

test('receipt dots', () => {
  const p = load();
  assert.equal(p.receiptDots(58), 384);
  assert.equal(p.receiptDots(80), 576);
});

test('mono raster and escpos header', () => {
  const p = load();
  const imageData = { width: 8, height: 1, data: new Uint8ClampedArray([
    0,0,0,255, 255,255,255,255, 0,0,0,255, 255,255,255,255,
    0,0,0,255, 255,255,255,255, 0,0,0,255, 255,255,255,255,
  ]) };
  const mono = p.toMonoRaster(imageData);
  assert.equal(mono.bytesPerRow, 1);
  assert.equal(mono.bytes[0], 0b10101010);
  const cmd = p.escposRaster(imageData);
  assert.deepEqual(Array.from(cmd.slice(0,8)), [0x1d,0x76,0x30,0,1,0,1,0]);
});
