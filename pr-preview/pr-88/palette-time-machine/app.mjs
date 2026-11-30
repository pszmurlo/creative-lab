import { searchURL, publicArtwork, extractPalette, retryDelay } from './palette.mjs';

const $ = id => document.getElementById(id);
const searchCache = new Map(), paletteCache = new Map();
let busy = false, nextRequest = 0;
const NS = 'http://www.w3.org/2000/svg';

function setBusy(value) {
  busy = value;
  $('find').disabled = $('sample').disabled = value;
  $('results').querySelectorAll('button').forEach(button => { button.disabled = value; });
  $('results').setAttribute('aria-busy', String(value));
  $('print').disabled = value || $('poster').hidden;
}

function clearPoster() {
  $('poster').hidden = $('preview').hidden = true;
  $('print').disabled = true;
  $('artwork').hidden = true;
}

function renderPoster(art, palette, sample = false) {
  $('poster-label').textContent = sample ? 'Offline sample · original colour study' : 'Palette Time Machine · Art Institute of Chicago';
  $('poster-title').textContent = art.title;
  $('poster-meta').textContent = `${art.creator} · ${art.date}`;
  $('poster-credit').textContent = sample ? 'Sample only — not a museum artwork or a collection search result.' : 'Public-domain artwork · CC0 image · Art Institute of Chicago';
  $('palette-method').textContent = sample ? 'Hand-picked sample colours. No museum image was used.' : `${palette.length} representative colour${palette.length === 1 ? '' : 's'} extracted locally from a reduced museum image; not colour-calibrated.`;
  $('poster-source').hidden = sample;
  if (!sample) {
    $('poster-source').href = art.source;
    $('poster-source').textContent = art.source;
  } else {
    $('poster-source').removeAttribute('href');
    $('poster-source').textContent = '';
  }
  $('composition').replaceChildren();
  const shape = (tag, attrs) => {
    const el = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    $('composition').append(el);
  };
  shape('rect', { width: 600, height: 500, fill: palette[0] });
  for (let i = 0; i < 5; i++) {
    shape('rect', { x: i * 120, y: 240, width: 120, height: 260, fill: palette[i % palette.length] });
    shape('circle', { cx: 300, cy: 225, r: 200 - i * 36, fill: palette[(i + 1) % palette.length] });
  }
  $('swatches').replaceChildren(...palette.map(colour => {
    const li = document.createElement('li'), chip = document.createElement('i');
    chip.style.backgroundColor = colour;
    chip.setAttribute('aria-hidden', 'true');
    li.append(chip, colour.toUpperCase());
    return li;
  }));
  $('poster').hidden = false;
  $('print').disabled = false;
}

function sample() {
  if (busy) return;
  clearPoster();
  $('results').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', 'false'));
  renderPoster({ title: 'A season out of time', creator: 'Creative Lab colour study', date: 'Offline sample' },
    ['#304b4a', '#b8573e', '#e3b65b', '#a8b5a0', '#ede4cf'], true);
  $('art-status').textContent = 'Offline sample ready. These are hand-picked colours, not extracted from an artwork.';
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => { finish(); image.src = ''; reject(new Error('image')); }, 15000);
    function finish() { clearTimeout(timer); image.onload = image.onerror = null; }
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => { finish(); resolve(image); };
    image.onerror = () => { finish(); reject(new Error('image')); };
    image.src = url;
  });
}

async function selectArtwork(art, button) {
  if (busy) return;
  setBusy(true);
  clearPoster();
  $('art-status').textContent = 'Loading museum image and extracting its palette…';
  $('results').querySelectorAll('button').forEach(el => el.setAttribute('aria-pressed', String(el === button)));
  try {
    let cached = paletteCache.get(art.id);
    if (!cached) {
      const image = await loadImage(art.image);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 96;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0, 96, 96);
      const palette = extractPalette(context.getImageData(0, 0, 96, 96).data);
      cached = { image, palette };
      if (paletteCache.size >= 12) paletteCache.delete(paletteCache.keys().next().value);
      paletteCache.set(art.id, cached);
    }
    const image = cached.image;
    image.id = 'artwork';
    image.alt = `${art.title} — ${art.creator}`;
    image.hidden = false;
    $('artwork').replaceWith(image);
    $('art-caption').replaceChildren();
    const caption = document.createElement('span'), link = document.createElement('a');
    caption.textContent = `${art.title} · ${art.creator} · ${art.date}. ${[art.place, art.material].filter(Boolean).join(' · ')}. `;
    link.href = art.source;
    link.textContent = 'View original at the Art Institute of Chicago';
    $('art-caption').append(caption, link);
    $('preview').hidden = false;
    renderPoster(art, cached.palette);
    $('art-status').textContent = 'Palette ready. Your poster includes the artwork’s attribution and source.';
  } catch {
    clearPoster();
    $('art-status').textContent = 'Could not load or read the museum image. Select the artwork again to retry, choose another work, or use the offline sample.';
  } finally { setBusy(false); }
}

function showResults(records) {
  const artworks = records.map(publicArtwork).filter(Boolean);
  $('results').replaceChildren(...artworks.map(art => {
    const li = document.createElement('li'), button = document.createElement('button');
    const title = document.createElement('strong'), detail = document.createElement('small');
    button.type = 'button';
    button.className = 'pick framed';
    button.setAttribute('aria-pressed', 'false');
    title.textContent = art.title;
    detail.textContent = `${art.creator} · ${art.date}`;
    button.append(title, detail);
    button.addEventListener('click', () => selectArtwork(art, button));
    li.append(button);
    return li;
  }));
  $('status').textContent = artworks.length
    ? `${artworks.length} public-domain result${artworks.length === 1 ? '' : 's'}. Select a work to make its palette.`
    : 'No public-domain artworks with usable images found. Try fewer fields, a different year, place, or material.';
}

$('search').addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  let url;
  try { url = searchURL({ year: $('year').value, place: $('place').value, material: $('material').value }); }
  catch (error) { $('status').textContent = error.message; return; }
  if (searchCache.has(url)) { showResults(searchCache.get(url)); return; }
  if (Date.now() < nextRequest) {
    $('status').textContent = `Please wait ${Math.ceil((nextRequest - Date.now()) / 1000)} seconds before another museum request.`;
    return;
  }
  setBusy(true);
  $('results').replaceChildren();
  $('status').textContent = 'Searching the museum’s public-domain collection…';
  nextRequest = Date.now() + 1500;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (response.status === 429) {
      nextRequest = Date.now() + retryDelay(response.headers.get('Retry-After'));
      $('status').textContent = 'The museum is limiting requests. Please wait before searching again, or use the offline sample.';
      return;
    }
    if (!response.ok) throw new Error('response');
    const json = await response.json();
    if (!Array.isArray(json.data)) throw new Error('data');
    const records = json.data.slice(0, 12);
    if (searchCache.size >= 12) searchCache.delete(searchCache.keys().next().value);
    searchCache.set(url, records);
    showResults(records);
  } catch {
    $('status').textContent = 'The museum search is unavailable or timed out. Check your connection and search again, or use the offline sample.';
  } finally { clearTimeout(timer); setBusy(false); }
});
$('sample').addEventListener('click', sample);
$('print').addEventListener('click', () => { if (!busy && !$('poster').hidden) window.print(); });
