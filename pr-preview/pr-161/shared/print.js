// Shared print primitives for Creative Lab receipt/plotter experiments.
// Dependency-free, deterministic helpers. Browser + Node friendly.
(() => {
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  const MM_PER_INCH = 25.4;
  const PT_PER_INCH = 72;

  function mmToInch(mm) { return mm / MM_PER_INCH; }
  function inchToMm(inch) { return inch * MM_PER_INCH; }
  function mmToPx(mm, dpi) { return Math.round((mm / MM_PER_INCH) * dpi); }
  function pxToMm(px, dpi) { return (px / dpi) * MM_PER_INCH; }
  function ptToMm(pt) { return (pt / PT_PER_INCH) * MM_PER_INCH; }

  const PAPER = {
    A4: { wMm: 210, hMm: 297 },
    LETTER: { wMm: 215.9, hMm: 279.4 },
    RECEIPT_58: { wMm: 58, dots: 384 },
    RECEIPT_80: { wMm: 80, dots: 576 },
  };

  function receiptDots(widthMm, dpi = 203) {
    if (widthMm <= 60) return 384;
    if (widthMm <= 82) return dpi >= 300 ? 640 : 576;
    return Math.round(mmToInch(widthMm) * dpi);
  }

  function cropMarksSvg({ wMm, hMm, markMm = 5, insetMm = 0, stroke = '#000', strokeWidthMm = 0.2 }) {
    const m = markMm, i = insetMm;
    const lines = [
      [i, -m, i, 0], [wMm - i, -m, wMm - i, 0],
      [i, hMm, i, hMm + m], [wMm - i, hMm, wMm - i, hMm + m],
      [-m, i, 0, i], [-m, hMm - i, 0, hMm - i],
      [wMm, i, wMm + m, i], [wMm, hMm - i, wMm + m, hMm - i],
    ];
    return lines.map(([x1,y1,x2,y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${strokeWidthMm}" />`).join('');
  }

  function toMonoRaster(imageData, { threshold = 128, invert = false } = {}) {
    const { data, width, height } = imageData;
    const bytesPerRow = Math.ceil(width / 8);
    const out = new Uint8Array(bytesPerRow * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const r = data[idx], gc = data[idx + 1], b = data[idx + 2], a = data[idx + 3];
        const lum = a === 0 ? 255 : (0.2126 * r + 0.7152 * gc + 0.0722 * b);
        let bit = lum < threshold ? 1 : 0;
        if (invert) bit ^= 1;
        if (bit) out[y * bytesPerRow + (x >> 3)] |= (0x80 >> (x & 7));
      }
    }
    return { bytes: out, width, height, bytesPerRow };
  }

  function escposRaster(imageData, opts = {}) {
    const { bytes, width, height, bytesPerRow } = toMonoRaster(imageData, opts);
    const header = [0x1d, 0x76, 0x30, 0, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff];
    const cmd = new Uint8Array(header.length + bytes.length);
    cmd.set(header, 0);
    cmd.set(bytes, header.length);
    return cmd;
  }

  function chunkBytes(bytes, size = 4096) {
    const out = [];
    for (let i = 0; i < bytes.length; i += size) out.push(bytes.slice(i, i + size));
    return out;
  }

  g.labPrint = { MM_PER_INCH, PT_PER_INCH, PAPER, mmToInch, inchToMm, mmToPx, pxToMm, ptToMm, receiptDots, cropMarksSvg, toMonoRaster, escposRaster, chunkBytes };
})();
