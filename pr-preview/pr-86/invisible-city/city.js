'use strict';
const $ = id => document.getElementById(id);
let activeRequest;

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function link(text, url) {
  const element = node('a', text);
  element.href = url;
  return element;
}

function articleURL(title) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`;
}

function distance(lat, lon, point) {
  const radians = value => value * Math.PI / 180;
  const a = Math.sin(radians(point.lat - lat) / 2) ** 2
    + Math.cos(radians(lat)) * Math.cos(radians(point.lat))
    * Math.sin(radians(point.lon - lon) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}

function render(pages, lat, lon, radius, sample = false) {
  $('guide').replaceChildren();
  $('stories').replaceChildren();
  $('edition').textContent = sample ? 'Offline sample · not a live search' : 'Wikipedia walking edition';
  $('origin').textContent = `Starting point: ${lat.toFixed(4)}, ${lon.toFixed(4)} · radius ${radius / 1000} km · ${pages.length} stops`
    + (sample ? ' · illustrative coordinates' : ` · retrieved ${new Date().toLocaleDateString('en-GB')}`);
  pages.forEach((page, index) => {
    const point = page.coordinates[0];
    const coords = `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`;
    const source = articleURL(page.title);
    const item = node('li', '');
    item.append(link(page.title, source), node('small', `${coords} · ${Math.round(distance(lat, lon, point))} m from start`));
    $('guide').append(item);
    const story = node('article', '', 'stop');
    story.append(node('p', `Stop ${index + 1} · ${coords}`, 'eyebrow'), node('h3', page.title));
    story.append(node('p', sample
      ? 'Layout sample only: open the source article to read its story. No article excerpt has been downloaded.'
      : page.extract?.trim() || 'No introduction is available for this article. Follow the source link to read more.', 'excerpt'));
    const credits = node('p', '', 'credits');
    credits.append(link('Source: English Wikipedia', source), node('span', source, 'source-url'));
    if (!sample) {
      credits.append(document.createTextNode('By Wikipedia contributors · '),
        link('Contributor history', `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent(page.title)}&action=history`),
        document.createTextNode(' · '), link('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'));
      const revision = page.revisions?.[0]?.revid;
      if (Number.isSafeInteger(revision) && revision > 0) {
        credits.append(document.createElement('br'),
          link(`Article revision ${revision}`, `https://en.wikipedia.org/w/index.php?oldid=${revision}`));
      }
    }
    story.append(credits);
    $('stories').append(story);
  });
  $('zine').hidden = false;
  $('print').disabled = false;
}

function clearZine() {
  $('zine').hidden = true;
  $('print').disabled = true;
}

$('place').addEventListener('change', () => {
  if (!$('place').value) return;
  [$('lat').value, $('lon').value] = $('place').value.split(',');
});
for (const id of ['lat', 'lon']) {
  $(id).addEventListener('input', () => { $('place').value = ''; });
}

$('search').addEventListener('submit', async event => {
  event.preventDefault();
  if (!$('search').reportValidity()) return;
  const lat = $('lat').valueAsNumber, lon = $('lon').valueAsNumber;
  const radius = Number($('radius').value);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return;
  activeRequest?.abort();
  const controller = new AbortController();
  activeRequest = controller;
  const timeout = setTimeout(() => controller.abort(), 15000);
  clearZine();
  $('find').disabled = true;
  $('zine').setAttribute('aria-busy', 'true');
  $('status').textContent = 'Searching English Wikipedia…';
  try {
    const params = new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', origin: '*',
      generator: 'geosearch', ggscoord: `${lat}|${lon}`, ggsradius: String(radius),
      ggslimit: '6', ggsnamespace: '0',
      prop: 'extracts|coordinates|revisions', exintro: '1', explaintext: '1',
      exchars: '700', exlimit: '6', colimit: 'max', coprimary: 'primary', rvprop: 'ids'
    });
    const response = await fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
    });
    if (!response.ok) throw new Error('HTTP error');
    const data = await response.json();
    if (data.error || !data.batchcomplete || (data.query && !Array.isArray(data.query.pages))) {
      throw new Error('Unexpected Wikipedia response');
    }
    if (activeRequest !== controller) return;
    const pages = (data.query?.pages || []).filter(page => {
      const point = page.coordinates?.[0];
      return typeof page.title === 'string' && point && Number.isFinite(point.lat)
        && Number.isFinite(point.lon) && Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
    }).sort((a, b) => distance(lat, lon, a.coordinates[0]) - distance(lat, lon, b.coordinates[0])).slice(0, 6);
    if (!pages.length) {
      $('status').textContent = 'No nearby articles with coordinates were found. Try a wider radius, another starting point, or the offline sample.';
      return;
    }
    render(pages, lat, lon, radius);
    $('status').textContent = `${pages.length} of up to 6 stories found. `
      + (pages.length < 6 ? 'Coverage is sparse; try a wider radius for more. ' : '')
      + 'Your zine is ready below.';
  } catch (error) {
    if (activeRequest !== controller) return;
    $('status').textContent = error.name === 'AbortError'
      ? 'Wikipedia took too long to respond. Retry, or use the offline sample.'
      : 'Could not load Wikipedia stories. Check your connection and retry, or use the offline sample.';
  } finally {
    clearTimeout(timeout);
    if (activeRequest === controller) {
      $('find').disabled = false;
      $('zine').removeAttribute('aria-busy');
      activeRequest = null;
    }
  }
});

$('sample').addEventListener('click', () => {
  activeRequest?.abort();
  activeRequest = null;
  $('find').disabled = false;
  $('zine').removeAttribute('aria-busy');
  render([
    { title: 'British Museum', coordinates: [{ lat: 51.5194, lon: -0.1270 }] },
    { title: 'Russell Square', coordinates: [{ lat: 51.5220, lon: -0.1264 }] },
    { title: 'British Library', coordinates: [{ lat: 51.5294, lon: -0.1269 }] }
  ], 51.5194, -0.1270, 3000, true);
  $('status').textContent = 'Offline sample loaded: three illustrative London stops, source links only. No request was sent.';
});

$('print').addEventListener('click', () => window.print());
