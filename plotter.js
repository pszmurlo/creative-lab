// plotter.js — WebSerial pen-plotter bridge for the Creative Lab.
// Takes any lab SVG (millimetre dimensions, layers as <g inkscape:groupmode="layer"> of
// <path d="M…L…">), turns it into G-code and streams it to an AxiDraw-class machine over USB.
// Shared by Perfect Parking, Parking Calendar and Shadow Plotter; include with <script src="../plotter.js">.

const Plotter = (() => {
  'use strict';

  /* ---------- SVG → polylines (millimetres, sheet coordinates) ---------- */
  // Parse the width/height in mm and the viewBox, so we can map user units to millimetres.
  function sheetSize(svg) {
    const mm = (v, dflt) => { const m = /([\d.]+)\s*mm/.exec(v || ''); return m ? parseFloat(m[1]) : dflt; };
    const vb = /viewBox="([^"]+)"/.exec(svg.getAttribute('viewBox') || svg.outerHTML.match(/viewBox="([^"]+)"/)?.[1] || '');
    let w = mm(svg.getAttribute('width')), h = mm(svg.getAttribute('height'));
    let vbw = w, vbh = h;
    if (vb) { const p = vb[1].trim().split(/[\s,]+/).map(Number); vbw = p[2]; vbh = p[3]; }
    return { w: w || vbw, h: h || vbh, vbw: vbw || w, vbh: vbh || h };
  }

  // Tokenise an SVG path 'd' into absolute polylines. Handles M L H V Z (abs + rel); enough for lab output.
  function pathToLines(d) {
    const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [];
    const lines = []; let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = '';
    const num = () => parseFloat(toks[i++]);
    let i = 0;
    const push = (nx, ny) => { if (!cur) { cur = []; lines.push(cur); } cur.push([nx, ny]); x = nx; y = ny; };
    while (i < toks.length) {
      if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
      const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
      if (C === 'M') { cur = null; const nx = num(), ny = num(); x = rel ? x + nx : nx; y = rel ? y + ny : ny; sx = x; sy = y; push(x, y); cmd = rel ? 'l' : 'L'; }
      else if (C === 'L') { const nx = num(), ny = num(); push(rel ? x + nx : nx, rel ? y + ny : ny); }
      else if (C === 'H') { const nx = num(); push(rel ? x + nx : nx, y); }
      else if (C === 'V') { const ny = num(); push(x, rel ? y + ny : ny); }
      else if (C === 'Z') { cur = null; x = sx; y = sy; }
      else { i++; } // skip anything unexpected
    }
    return lines.filter(l => l.length > 1);
  }

  // Pull layers in document order. A layer is a <g inkscape:groupmode="layer">; its pen number comes
  // from a leading integer in the label ("1 roads"), else the order it appears. <text> is skipped (plotters need strokes).
  function parse(svg) {
    const root = typeof svg === 'string' ? new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement : svg;
    const { w, h, vbw, vbh } = sheetSize(root);
    const sx = w / vbw, sy = h / vbh; // user-unit → mm
    const groups = [...root.children].filter(g => g.tagName.toLowerCase() === 'g' && (g.hasAttribute('inkscape:groupmode') || g.querySelector('path')));
    const layers = []; let order = 0;
    for (const g of groups) {
      const paths = [...g.querySelectorAll('path')];
      if (!paths.length) continue;
      const label = g.getAttribute('inkscape:label') || g.getAttribute('id') || '';
      const lead = /^\s*(\d+)/.exec(label);
      const pen = lead ? parseInt(lead[1], 10) : ++order;
      const color = g.getAttribute('stroke') || paths[0].getAttribute('stroke') || '#000';
      const strokes = [];
      for (const p of paths) for (const line of pathToLines(p.getAttribute('d') || '')) {
        strokes.push(line.map(([x, y]) => [x * sx, y * sy]));
      }
      if (strokes.length) layers.push({ pen, label, color, strokes });
    }
    return { w, h, layers };
  }

  /* ---------- G-code ---------- */
  // AxiDraw dialect: G21 mm, G90 absolute, M3 S0 pen up, M3 S90 pen down. Origin bottom-left, Y up,
  // so the sheet's top-left SVG origin is flipped: y_plot = height - y_svg.
  const G = {
    start: ['G21', 'G90', 'M3 S0'],
    up: 'M3 S0', down: 'M3 S90',
    move: (x, y) => 'G0 X' + x.toFixed(3) + ' Y' + y.toFixed(3),
    end: ['M3 S0', 'G0 X0 Y0'],
  };
  function toGcode(parsed, opt = {}) {
    const H = parsed.h, tx = opt.flipY !== false ? (y) => H - y : (y) => y;
    const out = [...G.start];
    for (const layer of parsed.layers) {
      for (const line of layer.strokes) {
        out.push(G.up, G.move(line[0][0], tx(line[0][1])), G.down);
        for (let k = 1; k < line.length; k++) out.push(G.move(line[k][0], tx(line[k][1])));
      }
    }
    out.push(...G.end);
    return out.join('\n') + '\n';
  }

  /* ---------- Serial transport + control panel ---------- */
  const supported = 'serial' in navigator;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // A tiny paper-and-ink overlay, created on demand, removed when done.
  function panel(title) {
    const el = document.createElement('div');
    el.className = 'plotter-panel';
    el.innerHTML =
      '<div class="plotter-card" role="dialog" aria-modal="false" aria-label="Pen plotter">' +
      '<p class="plotter-title"></p>' +
      '<p class="plotter-status" aria-live="polite"></p>' +
      '<progress class="plotter-bar" max="1" value="0"></progress>' +
      '<p class="plotter-swap" hidden>Swap to the <b></b> pen, then continue.</p>' +
      '<div class="plotter-btns"><button type="button" class="plotter-pause" hidden>Pause</button>' +
      '<button type="button" class="plotter-continue" hidden>Continue</button>' +
      '<button type="button" class="plotter-cancel">Cancel</button></div>' +
      '</div>';
    document.body.append(el);
    return el;
  }

  // Stream G-code to the plotter, one pen at a time, pausing for a manual pen swap between pens.
  async function run(parsed, title) {
    const pens = [...new Set(parsed.layers.map(l => l.pen))].sort((a, b) => a - b);
    const ui = panel(title);
    const $ = s => ui.querySelector(s);
    $('.plotter-title').textContent = title;
    const status = $('.plotter-status'), bar = $('.plotter-bar');
    const pauseBtn = $('.plotter-pause'), contBtn = $('.plotter-continue'), swap = $('.plotter-swap');
    let port, writer, cancelled = false, paused = false, resume = null;

    const cleanup = () => { ui.remove(); try { writer?.releaseLock(); } catch {} try { port?.close(); } catch {} };
    const waitResume = () => new Promise(r => { resume = r; });
    pauseBtn.onclick = () => { paused = true; pauseBtn.hidden = true; contBtn.hidden = false; status.textContent = 'Paused.'; };
    contBtn.onclick = () => { paused = false; contBtn.hidden = true; pauseBtn.hidden = false; resume?.(); resume = null; };
    $('.plotter-cancel').onclick = () => { cancelled = true; resume?.(); };

    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 9600 });
      writer = port.writable.getWriter();
      const send = async line => { await writer.write(new TextEncoder().encode(line + '\n')); };

      const total = parsed.layers.reduce((s, l) => s + l.strokes.length, 0);
      let done = 0;
      for (let pi = 0; pi < pens.length; pi++) {
        if (cancelled) break;
        if (pi > 0) { // manual pen change
          swap.querySelector('b').textContent = pens[pi];
          swap.hidden = false; pauseBtn.hidden = true; contBtn.hidden = false;
          status.textContent = 'Waiting for pen ' + pens[pi] + '…';
          await waitResume();
          swap.hidden = true;
        }
        status.textContent = 'Plotting pen ' + pens[pi] + '…';
        pauseBtn.hidden = false; contBtn.hidden = true;
        for (const layer of parsed.layers.filter(l => l.pen === pens[pi])) {
          for (const line of layer.strokes) {
            await send(G.up); await send(G.move(line[0][0], parsed.h - line[0][1])); await send(G.down);
            for (let k = 1; k < line.length; k++) await send(G.move(line[k][0], parsed.h - line[k][1]));
            done++; bar.value = done / total;
            while (paused && !cancelled) await waitResume();
            if (cancelled) break;
          }
          if (cancelled) break;
        }
      }
      for (const line of G.end) await send(line);
      status.textContent = cancelled ? 'Cancelled.' : 'Done.';
    } catch (err) {
      status.textContent = err?.name === 'NotFoundError' ? 'No port selected.' : 'Error: ' + (err?.message || err);
    } finally {
      pauseBtn.hidden = contBtn.hidden = swap.hidden = true;
      $('.plotter-cancel').textContent = 'Close';
      $('.plotter-cancel').onclick = cleanup;
      if (!cancelled && status.textContent === 'Done.') setTimeout(() => { if (ui.isConnected) cleanup(); }, 1800);
    }
  }

  // Public: plot an SVG (string or element). Returns false if WebSerial is unavailable.
  function plot(svg, title = 'Plot') {
    if (!supported) return false;
    let parsed;
    try { parsed = parse(svg); } catch (e) { return false; }
    if (!parsed.layers.length) return false;
    run(parsed, title);
    return true;
  }

  return { plot, parse, toGcode, supported };
})();

// Injected styles (kept here so each page only adds a button, not CSS).
if (typeof document !== 'undefined' && !document.getElementById('plotter-css')) {
  const s = document.createElement('style'); s.id = 'plotter-css';
  s.textContent =
    '.plotter-panel{position:fixed;inset:0;display:grid;place-items:end center;padding:16px;' +
    'background:rgb(0 0 0 / .25);z-index:50}' +
    '.plotter-card{background:var(--bg,#e9e6df);color:var(--fg,#111);border:2px solid var(--line,#111);' +
    'padding:16px;width:min(420px,100%);font:14px/1.5 var(--mono,"Space Mono",monospace);box-shadow:0 18px 40px -20px rgb(0 0 0/.5)}' +
    '.plotter-title{font:400 28px/1 var(--display,"Anton",sans-serif);text-transform:uppercase;margin:0 0 8px}' +
    '.plotter-status{color:var(--dim,#57544f);margin:0 0 10px}' +
    '.plotter-bar{display:block;width:100%;height:8px;accent-color:var(--acc,#ff3b1f);margin:0 0 10px}' +
    '.plotter-swap{margin:0 0 10px}' +
    '.plotter-btns{display:flex;gap:8px;flex-wrap:wrap}' +
    (matchMedia('(prefers-reduced-motion: reduce)').matches ? '' : '.plotter-bar{transition:value 120ms linear}');
  document.head.append(s);
}
