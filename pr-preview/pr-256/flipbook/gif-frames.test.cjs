// node flipbook/gif-frames.test.cjs
const assert = require('node:assert/strict');
const { open } = require('./gif-frames.js');

const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255], NONE = [0, 0, 0, 0];
const PALETTE = [255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0];
// 2-bit pixels as 3-bit codes, with a reset before the code size would grow
function pack(pixels) {
  const codes = []; pixels.forEach((p, i) => { if (i % 2 === 0) codes.push(4); codes.push(p); }); codes.push(5);
  const out = []; let bits = 0, held = 0;
  for (const c of codes) { bits |= c << held; held += 3; while (held >= 8) { out.push(bits & 255); bits >>= 8; held -= 8; } }
  if (held) out.push(bits);
  const blocks = []; for (let i = 0; i < out.length; i += 255) { const b = out.slice(i, i + 255); blocks.push(b.length, ...b); }
  return [2, ...blocks, 0];
}
const image = ({ x = 0, y = 0, w, h, px, disposal = 0, clear = -1, interlaced = false, palette = null }) => [
  0x21, 0xF9, 4, disposal << 2 | (clear >= 0 ? 1 : 0), 5, 0, Math.max(clear, 0), 0,
  0x2C, x, 0, y, 0, w, 0, h, 0, (interlaced ? 0x40 : 0) | (palette ? 0x81 : 0), ...(palette || []), ...pack(px)];
const gif = (w, h, ...images) => Uint8Array.from([...Buffer.from('GIF89a'), w, 0, h, 0, 0x81, 0, 0, ...PALETTE, 0x21, 0xFE, 2, 104, 105, 0, ...images.flat(), 0x3B]);
const read = bytes => [...open(bytes).frames()].length && (() => { const out = []; for (const f of open(bytes).frames()) out.push(Array.from({ length: f.length / 4 }, (_, i) => [...f.subarray(i * 4, i * 4 + 4)])); return out; })();

// A patch over the frame before, with a see-through pixel
let f = read(gif(2, 2, image({ w: 2, h: 2, px: [0, 0, 0, 0] }), image({ x: 1, w: 1, h: 2, px: [1, 3], clear: 3 })));
assert.deepEqual(f, [[RED, RED, RED, RED], [RED, GREEN, RED, RED]]);
// Disposal 2 clears the patch, disposal 3 puts back what was under it
f = read(gif(2, 1, image({ w: 2, h: 1, px: [0, 0] }), image({ w: 1, h: 1, px: [1], disposal: 3 }), image({ x: 1, w: 1, h: 1, px: [2], disposal: 2 }), image({ w: 1, h: 1, px: [2] })));
assert.deepEqual(f, [[RED, RED], [GREEN, RED], [RED, BLUE], [BLUE, NONE]]);
// Interlaced rows arrive as 0 8 | 4 | 2 6 | 1 3 5 7 9
const rows = [0, 8, 4, 2, 6, 1, 3, 5, 7, 9];
f = read(gif(1, 10, image({ w: 1, h: 10, px: rows.map(r => r % 3), interlaced: true })));
assert.deepEqual(f[0], Array.from({ length: 10 }, (_, r) => [RED, GREEN, BLUE][r % 3]));
// Fewer rows than the first interlace steps
assert.deepEqual(read(gif(1, 2, image({ w: 1, h: 2, px: [0, 1], interlaced: true })))[0], [RED, GREEN]);
// A patch hanging over the edge, and a palette of its own
f = read(gif(2, 1, image({ x: 1, w: 2, h: 2, px: [0, 1, 2, 2], palette: [9, 9, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0] })));
assert.deepEqual(f, [[NONE, [9, 9, 9, 255]]]);
// Cut short: only whole frames count
const two = gif(2, 1, image({ w: 2, h: 1, px: [0, 0] }), image({ w: 2, h: 1, px: [1, 1] }));
assert.equal(open(two).count, 2);
assert.equal(open(two.subarray(0, two.length - 4)).count, 1);
assert.equal(open(two.subarray(0, 25)).count, 0);
// Not a GIF, or absurdly large
assert.throws(() => open(Uint8Array.from(Buffer.from('not a gif at all'))), /not a GIF/);
assert.throws(() => open(Uint8Array.from([...Buffer.from('GIF89a'), 255, 255, 255, 255, 0, 0, 0])), /too large/);
console.log('gif-frames: ok');
