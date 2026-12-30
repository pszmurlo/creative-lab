// Gallery thumbnails, one recipe for every piece (alignment plan, Phase 3):
// the result state at 1280×800, cropped to the artwork, saved as a 256×160 webp.
//
//   node tools/thumbs/shoot.mjs                 every piece on the gallery
//   node tools/thumbs/shoot.mjs dither tap      just these
//   OUT=/tmp/thumbs node tools/thumbs/shoot.mjs write somewhere else (default: thumbs/)
//
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium,
// or any global install). Map and image pieces need the network: run it where
// OpenFreeMap, Overpass, Nominatim, GBIF and images.metmuseum.org are reachable.
// Every run also writes a montage of what it shot (MONTAGE=path, default in the temp folder) to check them as one set.
// Map pieces use Szczecin city centre, the lab's example place.
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// require(), not import: it also finds a global Playwright install (NODE_PATH)
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(process.env.OUT || join(ROOT, 'thumbs'));
const SZ = { lat: 53.4285, lon: 14.5528, name: 'Szczecin' };
const W = 256, H = 160;

// Each recipe: hash or query for the URL, optional setup(page), the artwork selector,
// focus ('center', 'top' or 'left') for the 8:5 crop, and hide: overlays to leave out of the shot.
const RECIPES = {
  // It rises from its page on arrival; wait until it stands and the light has settled
  'paper-creature': { el: '#view', wait: 9000 },
  // The phone's framing, closer to the letter. It opens once on arrival, so wait for that to finish
  'sun-letter': { setup: p => p.setViewportSize({ width: 700, height: 900 }), el: '#view', wait: 9000 },
  'phonograph-card': { setup: p => p.click('[data-id=slide]'), el: '#card' },
  'flipbook': { setup: p => p.fill('#flick', '15'), el: '#stage' },
  'solar-canticle': { el: '.score-frame' },
  'night-sky': { el: '#preview' },
  // The rise into focus takes a moment, longer on a software renderer
  'bent-light': { el: '#view', focus: 'top', wait: 9000 },
  'paper-automaton': { el: '#stage' },
  'morphogenesis': { el: '#canvas', wait: 6000 },
  'sunprint': { setup: p => p.click('#sample'), el: '.stagewrap .sheet' },
  'impossible-group-photo': { el: '.paper-demo' },
  'acoustic-postcard': { el: '.rooms', focus: 'left' },
  'overhead-receipt': { setup: p => p.click('#example'), el: '.receipt', focus: 'top' },
  'pocket-wilderness': { setup: wilderness, el: '.stage', focus: 'top' },
  'double-shadow': { el: '.bench' },
  'life-almanac': { hash: 'v=fold', el: '#foldpanel .sheet' },
  // From the top: the plan, without the hatch legend under it
  'shadow-plotter': { hash: `${SZ.lat},${SZ.lon},200`, el: '#sheet', focus: 'top', wait: 15000 },
  'brick-block': { hash: `${SZ.lat},${SZ.lon},24,architectural`, el: '#c', wait: 15000 },
  'punch-card': { el: '#tape', focus: 'left' },
  'scanimation': { el: '#stage' },
  'paper-sundial': { el: '#stage3d' },
  'dither': { el: '#view' },
  'zine': { el: '#sheet' },
  'light-brush': { el: '#prev' },
  'morning-slip': { el: '#out', focus: 'top', wait: 4000 },
  'city-score': { hash: mapHash(), el: '.stage', wait: 15000 },
  // A fixed set of five Met paintings (the first Surprise pick), shown as the collage
  'moodboard': { hash: 'ids=435952,435868,436591,439405,436407', el: '#collage', wait: 6000 },
  // The paper dial, window turned to midnight so the top disc's title reads upright
  'shared-hour': { setup: async p => { await p.click('#view-paper'); await p.evaluate(() => setScrub(0)); }, el: '#dial' },
  'parking': { el: '#sheet' },
  'tap': { storage: tapSample, el: '.card', focus: 'top' },
  'paintings': { el: '#pair', wait: 4000 },
  // Ink on paper: the default pale outline washes out at thumbnail size
  'diorama': { hash: mapHash(), setup: p => p.selectOption('#style', 'ink'), el: '#c', wait: 15000 },
  // Ink plates: a poster's riso proof, grain and drift included
  'poster-machine': { setup: posterProof, el: '#big', wait: 2000 },
  'ascii-mirror': { el: '#screen', hide: ['#hud', '#toast', '#bar'] },
};

function mapHash() { return new URLSearchParams({ lat: SZ.lat, lon: SZ.lon, r: 200, n: SZ.name }).toString(); }

// Pocket Wilderness: a live GBIF search at Szczecin; the fictional sample if GBIF is out of reach
async function wilderness(page) {
  await page.fill('#latitude', String(SZ.lat));
  await page.fill('#longitude', String(SZ.lon));
  await page.click('#search-button');
  const ok = await page.waitForFunction(() => !document.querySelector('#print-button')?.disabled, null, { timeout: 20000 }).then(() => true, () => false);
  if (!ok) await page.click('#sample-button');
}

// Poster Machine: the press proof of the Rauch poster, a riso job in orange and black
async function posterProof(page) {
  await page.waitForTimeout(1500);
  await page.locator('.wall .poster').nth(29).click();
  await page.click('#lbPlates');
}

// Tap Log: three stickers with a few weeks of taps, so the cards show streaks and heatmaps
function tapSample() {
  const tags = { coffee: { n: 'Coffee', e: '☕', go: '' }, plant: { n: 'Plant', e: '🪴', go: '' }, run: { n: 'Run', e: '🏃', go: '' } };
  const day = 864e5, now = Date.parse('2026-06-21T10:30:00+02:00'), log = [];
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let d = 0; d < 42; d++) for (const [slug, p] of [['coffee', .9], ['plant', .35], ['run', .5]])
    if (rnd() < p) log.push({ t: slug, ts: now - d * day - Math.floor(rnd() * 8) * 36e5 });
  return { 'tap-tags': JSON.stringify(tags), 'tap-log': JSON.stringify(log) };
}

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

const slugs = process.argv.slice(2).length ? process.argv.slice(2)
  : [...readFileSync(join(ROOT, 'index.html'), 'utf8').matchAll(/thumbs\/([a-z0-9-]+)\.webp/g)].map(m => m[1]);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const done = [];
for (const slug of slugs) {
  const r = RECIPES[slug];
  if (!r) { console.log(`${slug}: no recipe, skipped`); continue; }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', timezoneId: 'Europe/Warsaw', locale: 'en-GB' });
  // The repo is served from a fake origin, so no local server is needed; everything else goes to the network
  await ctx.route('http://lab.test/**', route => {
    let p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(ROOT, p);
    if (!existsSync(f)) return route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 200, body: readFileSync(f), contentType: TYPES[extname(f).slice(1)] || 'application/octet-stream' });
  });
  // Same picks on every run: a seeded Math.random, and the storage a recipe asks for
  const storage = r.storage ? r.storage() : {};
  await ctx.addInitScript(st => {
    let s = 42; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    try { for (const [k, v] of Object.entries(st)) localStorage.setItem(k, v); } catch {}
  }, storage);
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date('2026-06-21T10:30:00+02:00'));
  page.on('pageerror', e => console.log(`${slug}: page error: ${e.message}`));
  try {
    await page.goto(`http://lab.test/${slug}/${r.hash ? '#' + r.hash : ''}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    if (r.setup) await r.setup(page);
    await page.waitForTimeout(r.wait ?? 1500);
    if (r.hide) await page.addStyleTag({ content: `${r.hide.join(', ')} { visibility: hidden !important; }` });
    const el = page.locator(r.el).first();
    await el.scrollIntoViewIfNeeded();
    const png = await el.screenshot({ animations: 'disabled' });
    // Cover-crop to 8:5 and scale down in the page, so webp needs no extra package
    const webp = await page.evaluate(async ({ b64, W, H, focus }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const k = Math.max(W / img.width, H / img.height), sw = W / k, sh = H / k;
      const sx = focus === 'left' ? 0 : (img.width - sw) / 2, sy = focus === 'top' ? 0 : (img.height - sh) / 2;
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      return c.toDataURL('image/webp', 0.86).split(',')[1];
    }, { b64: png.toString('base64'), W, H, focus: r.focus || 'center' });
    writeFileSync(join(OUT, `${slug}.webp`), Buffer.from(webp, 'base64'));
    done.push(slug);
    console.log(`${slug}: ok`);
  } catch (e) {
    console.log(`${slug}: FAILED ${e.message.split('\n')[0]}`);
  }
  await ctx.close();
}

// Montage: every thumbnail written this run, four across, to check them as one set
if (done.length) {
  const page = await browser.newPage();
  const cells = done.map(s => `<figure><img src="data:image/webp;base64,${readFileSync(join(OUT, s + '.webp')).toString('base64')}"><figcaption>${s}</figcaption></figure>`).join('');
  await page.setContent(`<style>body{margin:0;padding:12px;background:#e9e6df;font:11px monospace;display:grid;grid-template-columns:repeat(4,256px);gap:12px}
    figure{margin:0}img{display:block;width:256px;height:160px;border:2px solid #111}figcaption{padding-top:4px}</style>${cells}`);
  const montage = resolve(process.env.MONTAGE || join(tmpdir(), 'thumbs-montage.png'));
  await page.screenshot({ path: montage, fullPage: true });
  console.log(`montage: ${montage}`);
}
await browser.close();
