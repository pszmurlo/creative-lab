// Prints for the front page's table: runs the pieces, captures their own output and packs it into table/atlas-2.webp,
// then writes where each print sits into table/scene.json. The first page, atlas.webp, is left as it is.
//
//   node tools/table/bake.mjs
//
// To put a new piece on the table: add a recipe here, run this, then follow the note at the top of table/objects.js.
// Needs Playwright with Chromium, like tools/thumbs/shoot.mjs. No recipe below needs the network.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..'), PAGE = 'atlas-2.webp', GAP = 8;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.woff2': 'font/woff2' };

const svg = (box, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" style="display:block;width:100%;height:100%">${body}</svg>`;
// Each recipe opens a piece and returns prints: name → { w, h } in pixels (about 2 per mm) and html to draw at that size,
// or src, an image of that size. in: names for smaller rectangles inside a print, [x, y, w, h] in its own pixels
// data: goes into table/scene.json under the piece's own key
const DATA = {};
const RECIPES = {
  // The cat, folded at 13 cm: its drawing as one print, its body as corners and faces, the band's colours at its corners
  'paper-creature': async page => {
    const { src, body } = await page.evaluate(async () => {
      const { draw, SAMPLES } = await import('/paper-creature/drawing.mjs'), { trace, build } = await import('/paper-creature/shape.mjs');
      const page = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); draw(g, SAMPLES.cat.marks, w / 1000); return [c, g]; };
      const [big] = page(1000, 800), [small, g] = page(420, 336); void small; const b = build(trace(g.getImageData(0, 0, 420, 336)), { size: 130, detail: 'medium' }), r = v => Math.round(v * 100) / 100;
      const [art, a] = page(340, 272); a.drawImage(big, 0, 0, 340, 272); const at = ([u, v]) => [...a.getImageData(Math.round(u / 420 * 340), Math.round(v / 336 * 272), 1, 1).data].slice(0, 3);
      return { src: art.toDataURL(), body: { size: [b.width, b.depth, b.height].map(r), v: b.V.map(p => p.map(r)), uv: b.uv.map(([u, v]) => [u / 420, v / 336].map(x => Math.round(x * 1000) / 1000)), f: b.F.filter(f => f.part !== 'band').map(f => f.v), band: b.F.filter(f => f.part === 'band').map(f => f.v), dye: b.inset.map(at) } };
    });
    DATA.creature = body; return { creature: { w: 340, h: 272, src } };
  },
  // Both wheels, unturned. The mask comes twice, because its hours move with daylight saving
  'night-sky': async page => {
    const art = await page.evaluate(() => {
      const mask = offset => { document.getElementById('offset').value = offset; render(); return mask0(); }, mask0 = window.mask;
      return { disc: disc(), winter: mask(1), summer: mask(2) };
    });
    return { stardisc: { w: 360, h: 360, html: svg('-82 -82 164 164', art.disc) }, starmask0: { w: 312, h: 312, html: svg('-71.2 -71.2 142.4 142.4', art.winter) }, starmask1: { w: 312, h: 312, html: svg('-71.2 -71.2 142.4 142.4', art.summer) } };
  },
  // The player without its curve: the table draws today's sun into the empty score
  'solar-canticle': async page => {
    await page.setViewportSize({ width: 620, height: 900 });
    await page.addStyleTag({ content: '.record-top, #sun-path, #day-fill, #milestones, .summary, .duration, .transport .small, nav, .masthead, .below { display: none !important } .wrap { padding: 0 } .record { width: 620px; height: 310px; box-sizing: border-box; padding: 18px 20px; display: grid; align-content: space-between } .score-frame { width: 580px } .score-labels { font-size: 21px } .transport { margin: 0; flex-wrap: nowrap } .transport button { width: auto }' });
    const el = page.locator('.record'), outer = await el.boundingBox(), score = await page.locator('#score').boundingBox(), k = 310 / 620;
    return { canticle: { w: 310, h: 155, src: await shot(el), in: { score: [(score.x - outer.x) * k, (score.y - outer.y) * k, score.width * k, score.height * k] } } };
  },
  'flipbook': async page => {
    await page.selectOption('#count', '20');
    const { leaves, leaf, art } = await page.evaluate(() => ({ leaves: frames, leaf: LEAF, art: [WIDTH, HEIGHT] }));
    return Object.fromEntries(leaves.map((src, k) => [`leaf${k}`, { w: 190, h: 100, html: svg(`0 0 ${leaf.w} ${leaf.h}`, `<rect width="${leaf.w}" height="${leaf.h}" fill="#fff"/><image href="${src}" x="${leaf.bind}" y="${leaf.top}" width="${leaf.art}" height="${leaf.art * art[1] / art[0]}"/><text x="4" y="8" font-family="Space Mono" font-size="4">${k + 1}</text>`) }]));
  },
  'phonograph-card': async page => ({ phono: { w: 340, h: 241, html: await page.evaluate(async () => { const c = await import('/phonograph-card/card.mjs'); return c.cardSVG(c.preset('kotek')).replace(/width="[^"]+" height="[^"]+"/, 'style="display:block;width:100%;height:100%"'); }) } }),
  // The light a 60 mm glass throws 80 mm away, from rays traced through its surface. No blur for the sun's disc: the table adds
  // it as it draws. Stored as a share of CAST_PEAK, the brightest light table/light.js can read back
  'bent-light': async page => ({ cast: { w: 180, h: 180, src: await page.evaluate(async () => {
    const o = await import('/bent-light/optics.mjs'), m = 256, n = 256, size = 60, throwMm = 80, index = 1.54, PEAK = 4;
    const img = await createImageBitmap(await (await fetch('/bent-light/laugh.webp')).blob()), c = new OffscreenCanvas(m, m), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, m, m);
    const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, d = g.getImageData(0, 0, m, m).data;
    const pixels = Float64Array.from({ length: m * m }, (_, k) => 0.2126 * lin(d[k * 4]) + 0.7152 * lin(d[k * 4 + 1]) + 0.0722 * lin(d[k * 4 + 2]));
    const t = o.relief(o.transport(pixels, m, n, { dark: 0.06 }), { size, throwMm, index }), pix = 180;
    const light = o.trace(o.solid(t, n, size), n, { size, index, distance: throwMm, rays: 2160, pix, sun: false });
    const out = new OffscreenCanvas(pix, pix), p = new ImageData(pix, pix);
    light.forEach((v, k) => { const s = Math.min(1, v / PEAK), e = Math.round(255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055)); p.data.set([e, e, e, 255], k * 4); });
    out.getContext('2d').putImageData(p, 0, 0);
    const bytes = new Uint8Array(await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = ''; for (const b of bytes) s += String.fromCharCode(b);
    return `data:image/png;base64,${btoa(s)}`;
  }) } }),
};
// Flat colours for what the table draws onto the Solar Canticle screen itself
const SWATCHES = { 'score-line': '#743d34', 'score-day': '#eeb068', 'score-now': '#9c3d28' };

const shot = async el => `data:image/png;base64,${(await el.screenshot()).toString('base64')}`;

const browser = await chromium.launch(), context = await browser.newContext({ deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce' });
await context.route('**/*', r => {
  const u = new URL(r.request().url()), file = join(ROOT, decodeURIComponent(u.pathname), u.pathname.endsWith('/') ? 'index.html' : '');
  return u.host === 'lab.test' && existsSync(file) && statSync(file).isFile() ? r.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file)] || 'application/octet-stream' }) : r.abort();
});
const prints = {};
for (const [slug, make] of Object.entries(RECIPES)) {
  const page = await context.newPage();
  page.on('pageerror', e => { throw e; });
  await page.goto(`http://lab.test/${slug}/`); await page.evaluate(() => document.fonts.ready);
  Object.assign(prints, await make(page)); await page.close();
}
for (const [name, color] of Object.entries(SWATCHES)) prints[name] = { w: 32, h: 32, html: `<div style="height:100%;background:${color}"></div>`, inset: 12 };

// Shelves, tallest prints first
const scene = JSON.parse(readFileSync(join(ROOT, 'table/scene.json'), 'utf8')), { atlas } = scene, W = atlas.size[0], first = atlas.pages?.[1]?.y ?? atlas.size[1];
let x = 4, y = 4, shelf = 0;
const order = Object.entries(prints).sort((a, b) => b[1].h - a[1].h);
for (const [, p] of order) {
  if (x + p.w + 4 > W) { x = 4; y += shelf + GAP; shelf = 0; }
  p.x = x; p.y = y; x += p.w + GAP; shelf = Math.max(shelf, p.h);
}
const H = Math.ceil((y + shelf + 4) / 16) * 16;
for (const [name, [, top]] of Object.entries(atlas.rects)) if (top >= first) delete atlas.rects[name];
const round = v => Math.round(v * 10) / 10;
for (const [name, p] of order) {
  const i = p.inset || 0;
  atlas.rects[name] = [p.x + i, first + p.y + i, p.w - 2 * i, p.h - 2 * i];
  for (const [part, [a, b, w, h]] of Object.entries(p.in || {})) atlas.rects[part] = [round(p.x + a), round(first + p.y + b), round(w), round(h)];
}
atlas.pages = [{ src: 'atlas.webp', y: 0 }, { src: PAGE, y: first }]; atlas.size = [W, first + H];

const page = await context.newPage(); await page.setViewportSize({ width: W, height: H });
await page.goto('http://lab.test/fonts/fonts.css');
await page.setContent(`<link rel="stylesheet" href="/fonts/fonts.css"><style>html, body { margin: 0; background: transparent } div.p { position: absolute; overflow: hidden }</style>${order.map(([, p]) => `<div class="p" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px">${p.html || `<img src="${p.src}" style="display:block;width:100%;height:100%">`}</div>`).join('')}`);
await page.evaluate(() => document.fonts.ready); await page.waitForLoadState('networkidle');
const png = `data:image/png;base64,${(await page.screenshot({ omitBackground: true })).toString('base64')}`;
const webp = await page.evaluate(async src => {
  const img = new Image(); img.src = src; await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }); c.getContext('2d').drawImage(img, 0, 0);
  return c.toDataURL('image/webp', 0.86).split(',')[1];
}, png);
await browser.close();
writeFileSync(join(ROOT, 'table', PAGE), Buffer.from(webp, 'base64'));
writeFileSync(join(ROOT, 'table/scene.json'), JSON.stringify(Object.assign(scene, DATA)));
console.log(`table/${PAGE}: ${order.length} prints, ${W} × ${H}, ${Math.round(webp.length * 0.75 / 1024)} KB`);
