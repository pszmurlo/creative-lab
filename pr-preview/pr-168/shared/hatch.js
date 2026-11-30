(function () {
  'use strict';
  /* A tiny, dependency-free hatch channel. 8 symbols -> 8 line angles, 3 bits per cell.
     Layout is fixed so an uploaded photo can be sampled without a full perspective solve. */
  var SYMS = 8, STEP = 180 / SYMS, COLS = 16, ROWS = 6, CELL = 9, OX = 30, OY = 40;
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function b64(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i += 3) {
      var a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
      var n = (a << 16) | (b << 8) | c;
      out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '') + (i + 2 < bytes.length ? B64[n & 63] : '');
    }
    return out;
  }
  function unb64(s) {
    var out = [], n = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var v = B64.indexOf(s[i]); if (v < 0) continue;
      n = (n << 6) | v; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((n >> bits) & 255); }
    }
    return out;
  }
  function symbols(text) {
    var bytes = Array.from(new TextEncoder().encode(String(text || '').slice(0, 56)));
    var cells = [7, 0], sum = 0;
    bytes.forEach(function (b) { cells.push(Math.floor(b / 64), Math.floor(b / 8) % 8, b % 8); sum = (sum + b) % 64; });
    while (cells.length < COLS * ROWS - 2) cells.push(0);
    cells.push(Math.floor(sum / 8), sum % 8);
    return cells.slice(0, COLS * ROWS);
  }
  function read(cells) {
    if (cells.length < COLS * ROWS) return { error: 'Not enough cells in the image.' };
    if (cells[0] !== 7 || cells[1] !== 0) return { error: 'No hatch sync header found — photograph the whole A5 sheet straight on.' };
    var bytes = [], i = 2;
    while (i + 2 < cells.length - 2 && bytes.length < 56) {
      bytes.push(cells[i] * 64 + cells[i + 1] * 8 + cells[i + 2]); i += 3;
    }
    var sum = 0; bytes.forEach(function (b) { sum = (sum + b) % 64; });
    var check = cells[cells.length - 2] * 8 + cells[cells.length - 1];
    if (sum !== check) return { error: 'Checksum failed — the photograph is too blurred, skewed or cropped.' };
    var text = new TextDecoder().decode(new Uint8Array(bytes)).replace(/\0+$/, '');
    if (!text || /[^\x20-\x7e\n]/.test(text)) return { error: 'Decoded bytes are not readable text.' };
    return { text: text, bytes: bytes.length };
  }
  function svg(text, title) {
    var cells = symbols(text), s = [];
    s.push('<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="148mm" viewBox="0 0 210 148" role="img" aria-label="Plotter cryptography hatch drawing">');
    s.push('<rect width="210" height="148" fill="#fff"/>');
    s.push('<text x="30" y="16" font-family="monospace" font-size="5" font-weight="700" fill="#111">' + String(title || 'HATCH MESSAGE').replace(/[<&]/g, '') + '</text>');
    s.push('<text x="30" y="23" font-family="monospace" font-size="3" fill="#555">PLOTTER CRYPTOGRAPHY · 8 ANGLES · 3 BITS PER CELL · PRINT AT 100%</text>');
    s.push('<rect x="' + (OX - 3) + '" y="' + (OY - 3) + '" width="' + (COLS * CELL + 6) + '" height="' + (ROWS * CELL + 6) + '" fill="none" stroke="#111" stroke-width="0.5"/>');
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      var sym = cells[r * COLS + c], a = sym * STEP, x0 = OX + c * CELL, y0 = OY + r * CELL;
      s.push('<g clip-path="url(#clip' + r + '_' + c + ')">');
      s.push('<clipPath id="clip' + r + '_' + c + '"><rect x="' + x0 + '" y="' + y0 + '" width="' + CELL + '" height="' + CELL + '"/></clipPath>');
      for (var k = -12; k <= 12; k++) {
        var off = k * 1.6, rad = a * Math.PI / 180;
        var cx = x0 + CELL / 2 + Math.cos(rad + Math.PI / 2) * off;
        var cy = y0 + CELL / 2 + Math.sin(rad + Math.PI / 2) * off;
        var dx = Math.cos(rad) * 7, dy = Math.sin(rad) * 7;
        s.push('<line x1="' + (cx - dx).toFixed(2) + '" y1="' + (cy - dy).toFixed(2) + '" x2="' + (cx + dx).toFixed(2) + '" y2="' + (cy + dy).toFixed(2) + '" stroke="#111" stroke-width="0.28"/>');
      }
      s.push('</g>');
    }
    s.push('<line x1="30" y1="134" x2="80" y2="134" stroke="#111" stroke-width="0.5"/><text x="82" y="135" font-family="monospace" font-size="3" fill="#111">50 mm scale check</text>');
    s.push('<text x="30" y="143" font-family="monospace" font-size="2.8" fill="#555">DECODE: UPLOAD A STRAIGHT PHOTO OF THIS SHEET IN PLOTTER CRYPTOGRAPHY, OR PASTE ITS LAB1 CODE INTO LAB READER.</text>');
    s.push('</svg>');
    return s.join('');
  }
  function decodeImage(img) {
    var W = Math.min(1800, img.naturalWidth || img.width), H = Math.round(W * (img.naturalHeight || img.height) / (img.naturalWidth || img.width));
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d'); g.drawImage(img, 0, 0, W, H);
    var d = g.getImageData(0, 0, W, H).data, sc = W / 210, out = [];
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      var x0 = Math.round((OX + c * CELL + 1) * sc), y0 = Math.round((OY + r * CELL + 1) * sc);
      var sz = Math.max(8, Math.round((CELL - 2) * sc)), pix = [];
      for (var y = y0; y < Math.min(H, y0 + sz); y++) for (var x = x0; x < Math.min(W, x0 + sz); x++) {
        var p = (y * W + x) * 4;
        pix.push([x - x0, y - y0, (d[p] * .299 + d[p + 1] * .587 + d[p + 2] * .114) / 255]);
      }
      if (!pix.length) return { error: 'Cell ' + (r * COLS + c + 1) + ' is outside the photo.' };
      var best = -1, bestVar = -1;
      for (var sym = 0; sym < SYMS; sym++) {
        var rad = (sym * STEP + 90) * Math.PI / 180, nx = Math.cos(rad), ny = Math.sin(rad);
        var sum = new Float64Array(24), cnt = new Float64Array(24);
        for (var i = 0; i < pix.length; i++) {
          var u = ((pix[i][0] - sz / 2) * nx + (pix[i][1] - sz / 2) * ny) / sz;
          var bin = Math.max(0, Math.min(23, Math.floor((u + 1) * 12)));
          sum[bin] += pix[i][2]; cnt[bin]++;
        }
        var mean = 0, k = 0;
        for (var j = 0; j < 24; j++) if (cnt[j]) { mean += sum[j] / cnt[j]; k++; }
        mean /= Math.max(1, k);
        var variance = 0;
        for (var j2 = 0; j2 < 24; j2++) if (cnt[j2]) { var diff = sum[j2] / cnt[j2] - mean; variance += diff * diff * cnt[j2]; }
        variance /= Math.max(1, pix.length);
        if (variance > bestVar) { bestVar = variance; best = sym; }
      }
      if (bestVar < .002) return { error: 'Cell ' + (r * COLS + c + 1) + ' has no readable hatch — check focus and lighting.' };
      out.push(best);
    }
    return read(out);
  }
  window.Hatch = { encode: b64, decode: unb64, symbols: symbols, svg: svg, decodeImage: decodeImage,
                   COLS: COLS, ROWS: ROWS, STEP: STEP };
})();
