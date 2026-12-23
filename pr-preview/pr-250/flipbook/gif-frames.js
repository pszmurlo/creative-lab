/* Reads the frames of an animated GIF in browsers without ImageDecoder (Safari before 27.3).
 *
 *   const gif = GifFrames.open(bytes);       // { width, height, count }, throws if it isn't a GIF
 *   for (const rgba of gif.frames()) …       // each frame as the viewer would see it
 *
 * Every frame builds on the one before, so they come in order. The array is reused: copy what you keep.
 * A file cut short gives the frames that arrived whole.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GifFrames = api;
}(globalThis, () => {
  'use strict';
  const MAX_PIXELS = 4096 * 4096;

  function open(bytes) {
    const word = at => bytes[at] | bytes[at + 1] << 8;
    if (bytes.length < 13 || !/^GIF8[79]a$/.test(String.fromCharCode(...bytes.subarray(0, 6)))) throw new Error('This file is not a GIF.');
    const width = word(6), height = word(8);
    if (!width || !height) throw new Error('This GIF has no size.');
    if (width * height > MAX_PIXELS) throw new Error('This GIF is too large to open.');
    const palette = (at, flags) => flags & 0x80 ? bytes.subarray(at, at + 3 * (2 << (flags & 7))) : null;
    const skip = at => { while (at < bytes.length && bytes[at]) at += bytes[at] + 1; return at + 1; }; // past a chain of data blocks

    // One pass over the block headers finds the images; nothing is decoded yet
    const shared = palette(13, bytes[10]), images = [];
    let at = 13 + (shared ? shared.length : 0), clear = -1, disposal = 0;
    while (at < bytes.length) {
      const kind = bytes[at];
      if (kind === 0x21) {
        if (bytes[at + 1] === 0xF9) { const flags = bytes[at + 3]; disposal = flags >> 2 & 7; clear = flags & 1 ? bytes[at + 6] : -1; }
        at = skip(at + 2);
      } else if (kind === 0x2C) {
        const flags = bytes[at + 9], own = palette(at + 10, flags), data = at + 10 + (own ? own.length : 0), end = skip(data + 1);
        if (end > bytes.length) break;
        images.push({ x: word(at + 1), y: word(at + 3), w: word(at + 5), h: word(at + 7), interlaced: !!(flags & 0x40), colours: own || shared, data, clear, disposal });
        at = end; clear = -1; disposal = 0;
      } else break; // the trailer, or something that isn't GIF
    }

    function* frames() {
      const seen = new Uint8ClampedArray(width * height * 4);
      for (const image of images) {
        const before = image.disposal === 3 ? seen.slice() : null;
        paint(seen, image);
        yield seen;
        if (before) seen.set(before);
        else if (image.disposal === 2) {
          const right = Math.min(width, image.x + image.w), bottom = Math.min(height, image.y + image.h);
          if (image.x < right) for (let y = image.y; y < bottom; y++) seen.fill(0, (y * width + image.x) * 4, (y * width + right) * 4);
        }
      }
    }
    function paint(out, { x, y, w, h, interlaced, colours, data, clear }) {
      if (!colours || !w || !h) return;
      const pixels = unpack(data, w * h);
      let row = 0, pass = 0;
      const START = [0, 4, 2, 1], STEP = [8, 8, 4, 2];
      for (let line = 0; line < h; line++) {
        if (interlaced) { if (line) row += STEP[pass]; while (row >= h) row = START[++pass]; } else row = line;
        if (y + row >= height) continue;
        for (let i = 0, n = Math.min(w, width - x); i < n; i++) {
          const c = pixels[line * w + i];
          if (c === clear || c * 3 >= colours.length) continue;
          const to = ((y + row) * width + x + i) * 4;
          out[to] = colours[c * 3]; out[to + 1] = colours[c * 3 + 1]; out[to + 2] = colours[c * 3 + 2]; out[to + 3] = 255;
        }
      }
    }
    // LZW: codes grow from the minimum size to 12 bits; each is a string one longer than one already known
    function unpack(at, total) {
      const min = bytes[at++], reset = 1 << min, stop = reset + 1, out = new Uint8Array(total);
      if (min < 1 || min > 11) return out;
      const prefix = new Uint16Array(4096), last = new Uint8Array(4096), length = new Uint16Array(4096);
      for (let c = 0; c < reset; c++) { last[c] = c; length[c] = 1; }
      let next = stop + 1, size = min + 1, previous = -1, n = 0, bits = 0, held = 0, left = bytes[at++];
      const write = (code, to) => { let c = code; for (let k = length[code] - 1; k >= 0; k--) { if (to + k < total) out[to + k] = last[c]; if (k) c = prefix[c]; } return last[c]; };
      while (n < total) {
        while (held < size) {
          if (!left) { left = bytes[at++]; if (!left) return out; }
          bits |= bytes[at++] << held; held += 8; left--;
        }
        const code = bits & (1 << size) - 1;
        bits >>>= size; held -= size;
        if (code === stop) break;
        if (code === reset) { next = stop + 1; size = min + 1; previous = -1; continue; }
        if (code > next || code === next && previous < 0 || previous < 0 && code >= reset) break; // damaged data
        let first;
        if (code < next) { first = write(code, n); n += length[code]; }
        else { first = write(previous, n); n += length[previous]; if (n < total) out[n] = first; n++; }
        if (previous >= 0 && next < 4096) {
          prefix[next] = previous; last[next] = first; length[next] = length[previous] + 1; next++;
          if (next === 1 << size && size < 12) size++;
        }
        previous = code;
      }
      return out;
    }
    return { width, height, count: images.length, frames };
  }
  return { open };
}));
