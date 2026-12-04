/* Creative Lab animated GIF encoder, used by ASCII Mirror (5-second clips) and Street Diorama (turntables).
 *
 * One file, two roles. A page loads it with <script src="../shared/gif.js"></script> and gets
 *
 *   const blob = await LabGif.encode(frames, width, height, { delay: 8, onProgress: p => … });
 *
 * where frames is an array of RGBA pixel arrays (ImageData.data), all width × height, and delay is in
 * hundredths of a second (one number for every frame, or one per frame). The encoding runs in a worker
 * started from this same file, so the page keeps painting; the frames' buffers are handed to the worker
 * (transferred), so don't read them afterwards. Where a worker can't start (a page opened from file://),
 * it encodes on the page instead, which is slower but gives the same file.
 *
 * The GIF: one shared 256-colour palette built from the clip's most common colours (each the average of the
 * pixels it stands for, so flat artwork keeps its exact colours), no dithering, LZW-compressed frames, looping forever.
 */
(() => {
  'use strict';

  function encodeGif(frames, w, h, { delay = 8, onProgress } = {}) {
    if (!frames.length) throw new Error('No frames to encode');
    if (!(w > 0 && h > 0) || w > 65535 || h > 65535) throw new Error(`Bad GIF size ${w}×${h}`);
    for (const f of frames) if (f.length !== w * h * 4) throw new Error('Every frame must be width × height RGBA pixels');

    // Palette: a 15-bit histogram of every fourth pixel, the 256 fullest buckets, each coloured by its average
    const key = (r, g, b) => (r >> 3) << 10 | (g >> 3) << 5 | (b >> 3);
    const hist = new Uint32Array(32768), sum = new Float64Array(32768 * 3);
    for (const f of frames) for (let i = 0; i < f.length; i += 16) {
      const k = key(f[i], f[i + 1], f[i + 2]); hist[k]++; sum[k * 3] += f[i]; sum[k * 3 + 1] += f[i + 1]; sum[k * 3 + 2] += f[i + 2];
    }
    const top = [];
    for (let k = 0; k < 32768; k++) if (hist[k]) top.push(k);
    top.sort((a, b) => hist[b] - hist[a]).length = Math.min(top.length, 256);
    const pal = top.map(k => [0, 1, 2].map(c => Math.round(sum[k * 3 + c] / hist[k])));
    while (pal.length < 256) pal.push([0, 0, 0]);
    // Nearest palette entry for each 15-bit colour, worked out the first time it is needed
    const near = new Int16Array(32768).fill(-1);
    for (let i = 0; i < top.length; i++) near[top[i]] = i;
    const index = k => {
      if (near[k] >= 0) return near[k];
      const r = ((k >> 10) & 31) << 3 | 4, g = ((k >> 5) & 31) << 3 | 4, b = (k & 31) << 3 | 4; let bi = 0, bd = Infinity;
      for (let i = 0; i < top.length; i++) { const p = pal[i], d = (p[0] - r) ** 2 + (p[1] - g) ** 2 + (p[2] - b) ** 2; if (d < bd) { bd = d; bi = i; } }
      return near[k] = bi;
    };

    const out = bytes(w * h * frames.length / 2 + 1024);
    out.put(0x47, 0x49, 0x46, 0x38, 0x39, 0x61); // GIF89a
    out.word(w); out.word(h); out.put(0xF7, 0, 0); // global colour table of 256
    for (const [r, g, b] of pal) out.put(r, g, b);
    out.put(0x21, 0xFF, 11, ...[...'NETSCAPE2.0'].map(c => c.charCodeAt(0)), 3, 1, 0, 0, 0); // loop forever
    const px = new Uint8Array(w * h);
    frames.forEach((f, n) => {
      const d = Math.max(0, Math.min(65535, Math.round(Array.isArray(delay) ? delay[n] ?? 8 : delay)));
      out.put(0x21, 0xF9, 4, 0, d & 255, d >> 8, 0, 0);
      out.put(0x2C); out.word(0); out.word(0); out.word(w); out.word(h); out.put(0);
      for (let i = 0, j = 0; j < px.length; i += 4, j++) px[j] = index(key(f[i], f[i + 1], f[i + 2]));
      out.put(8); lzw(px, 8, out); out.put(0);
      onProgress?.((n + 1) / frames.length);
    });
    out.put(0x3B);
    return out.done();
  }

  // A growing byte buffer
  function bytes(guess) {
    let buf = new Uint8Array(Math.max(1024, guess | 0)), n = 0;
    const room = k => { if (n + k > buf.length) { const b = new Uint8Array(Math.max(buf.length * 2, n + k)); b.set(buf.subarray(0, n)); buf = b; } };
    return {
      put(...a) { room(a.length); for (const v of a) buf[n++] = v; },
      byte(v) { room(1); buf[n++] = v; },
      word(v) { room(2); buf[n++] = v & 255; buf[n++] = v >> 8; },
      done: () => buf.slice(0, n),
    };
  }

  // LZW-compress one frame's palette indices straight into 255-byte sub-blocks
  function lzw(px, minSize, out) {
    const clear = 1 << minSize, eoi = clear + 1;
    const block = new Uint8Array(255); let fill = 0;
    const flush = () => { if (fill) { out.byte(fill); out.put(...block.subarray(0, fill)); fill = 0; } };
    const pushByte = v => { block[fill++] = v; if (fill === 255) flush(); };
    let size = minSize + 1, next = eoi + 1, cur = 0, bits = 0;
    const emit = c => { cur |= c << bits; bits += size; while (bits >= 8) { pushByte(cur & 255); cur >>= 8; bits -= 8; } };
    let dict = new Map(); emit(clear);
    let w = px[0];
    for (let i = 1; i < px.length; i++) {
      const k = px[i], wk = w * 4096 + k;
      const hit = dict.get(wk);
      if (hit !== undefined) { w = hit; continue; }
      emit(w);
      if (next < 4096) { dict.set(wk, next++); if (next > (1 << size) && size < 12) size++; }
      else { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
      w = k;
    }
    emit(w); emit(eoi); if (bits > 0) pushByte(cur & 255);
    flush();
  }

  /* ---------- Inside the worker: answer encode requests ---------- */
  if (typeof document === 'undefined') {
    self.onmessage = ({ data: { frames, w, h, delay } }) => {
      try {
        let last = 0;
        const gif = encodeGif(frames, w, h, { delay, onProgress: p => { if (p - last >= .05 || p === 1) { last = p; self.postMessage({ progress: p }); } } });
        self.postMessage({ gif }, [gif.buffer]);
      } catch (e) { self.postMessage({ error: e?.message || String(e) }); }
    };
    self.postMessage({ ready: true });
    return;
  }

  /* ---------- On the page ---------- */
  const workerUrl = document.currentScript?.src;
  // Start a worker and wait for it to say it's ready, so frames are only handed over to a worker that runs
  function startWorker() {
    return new Promise(resolve => {
      let wk;
      try { wk = new Worker(workerUrl); } catch { return resolve(null); }
      const t = setTimeout(() => { wk.terminate(); resolve(null); }, 5000);
      wk.onmessage = e => { if (e.data?.ready) { clearTimeout(t); resolve(wk); } };
      wk.onerror = e => { e.preventDefault?.(); clearTimeout(t); wk.terminate(); resolve(null); };
    });
  }
  async function encode(frames, w, h, { delay = 8, onProgress } = {}) {
    const wk = workerUrl && await startWorker();
    if (!wk) {
      const gif = encodeGif(frames, w, h, { delay, onProgress });
      return new Blob([gif], { type: 'image/gif' });
    }
    return new Promise((resolve, reject) => {
      wk.onmessage = ({ data }) => {
        if (data.progress != null) return onProgress?.(data.progress);
        wk.terminate();
        if (data.error) reject(new Error(data.error)); else resolve(new Blob([data.gif], { type: 'image/gif' }));
      };
      wk.onerror = e => { e.preventDefault?.(); wk.terminate(); reject(new Error(e.message || 'The GIF encoder stopped')); };
      const buffers = [...new Set(frames.map(f => f.buffer))];
      wk.postMessage({ frames, w, h, delay }, buffers);
    });
  }
  window.LabGif = { encode };
})();
