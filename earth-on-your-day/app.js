'use strict';

const $ = id => document.getElementById(id);
const endpoint = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const layerId = 'MODIS_Terra_CorrectedReflectance_TrueColor';
const today = () => new Date().toISOString().slice(0, 10);
let active;
let imageURL;

$('date').max = today();

function clearImage() {
  $('print').disabled = true;
  $('image').hidden = true;
  $('image').removeAttribute('src');
  if (imageURL) URL.revokeObjectURL(imageURL);
  imageURL = undefined;
}

function invalidate() {
  if (active) active.abort();
  active = undefined;
  clearImage();
  $('badge').textContent = 'Not ready / fetch imagery for these settings';
  $('card-title').textContent = 'A day on Earth';
  $('card-date').textContent = 'No dated imagery loaded';
  $('card-region').textContent = '';
  $('source').textContent = 'No verified image. Use Fetch dated imagery to make a postcard.';
  $('layer-details').textContent = 'Layer metadata has not been verified for these settings.';
  $('status').textContent = 'Settings changed. Fetch imagery to update the postcard.';
  $('fetch').disabled = false;
}

$('request').addEventListener('input', invalidate);
$('preset').addEventListener('change', () => {
  if (!$('preset').value) return;
  const [lat, lon, name] = $('preset').value.split(',');
  $('lat').value = lat;
  $('lon').value = lon;
  $('place').value = name;
  invalidate();
});
for (const id of ['lat', 'lon']) {
  $(id).addEventListener('input', () => { $('preset').value = ''; });
}
$('example').addEventListener('click', () => {
  invalidate();
  $('request').reset();
  $('image').src = 'example.svg';
  $('image').hidden = false;
  $('image').alt = 'Stylized island illustration; not a satellite image or an observation of Sicily.';
  $('badge').textContent = 'Illustrated example / not satellite imagery';
  $('card-title').textContent = 'Sicily / a day on Earth';
  $('card-date').textContent = 'Example date: 2024-06-21 · no observation verified';
  $('card-region').textContent = 'Example center: 37.500°, 15.000° · regional view';
  $('source').textContent = 'Local illustration by Creative Lab. Fetch imagery to create a NASA GIBS postcard.';
  $('status').textContent = 'Local illustrated example restored. No NASA request was made for this example.';
});
$('print').addEventListener('click', () => window.print());

function day(value) {
  if (!/^\d{4}-\d{2}-\d{2}(T00:00:00(?:\.000)?Z)?$/.test(value)) return NaN;
  const date = value.slice(0, 10);
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date ? time : NaN;
}

function supportsDate(coverage, date) {
  const requested = day(date);
  return Number.isFinite(requested) && coverage.split(',').some(entry => {
    const parts = entry.trim().split('/');
    if (parts.length === 1) return day(parts[0]) === requested;
    if (parts.length !== 3 || parts[2] !== 'P1D') return false;
    const end = parts[1] === 'current' ? day(today()) : day(parts[1]);
    return requested >= day(parts[0]) && requested <= end;
  });
}

function readLayer(text, date) {
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror') || xml.documentElement.localName !== 'WMS_Capabilities' ||
      xml.documentElement.getAttribute('version') !== '1.3.0') {
    throw new Error('NASA returned unreadable layer metadata. No image was requested.');
  }
  const layer = [...xml.querySelectorAll('Layer')].find(item =>
    [...item.children].some(child => child.localName === 'Name' && child.textContent.trim() === layerId));
  if (!layer) throw new Error('The required Terra true-color layer is unavailable. No substitute was used.');
  const title = [...layer.children].find(child => child.localName === 'Title')?.textContent.trim();
  let coverage = '';
  let credit = '';
  let crs = false;
  for (let item = layer; item && item.localName === 'Layer'; item = item.parentElement) {
    for (const child of item.children) {
      if (!coverage && child.localName === 'Dimension' && child.getAttribute('name') === 'time') coverage = child.textContent.trim();
      if (!credit && child.localName === 'Attribution') credit = child.querySelector('Title')?.textContent.trim() || '';
      if (child.localName === 'CRS' && child.textContent.trim() === 'EPSG:4326') crs = true;
    }
  }
  if (!title || !crs || !supportsDate(coverage, date)) {
    throw new Error('That date is not verified in this layer’s published daily coverage, or the layer metadata is incomplete. Choose another date; no fallback was used.');
  }
  return { title, coverage, credit: credit || 'NASA EOSDIS GIBS / MODIS Terra' };
}

async function get(url, signal) {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`NASA request failed (HTTP ${response.status}). Try again later.`);
  return response;
}

$('request').addEventListener('submit', async event => {
  event.preventDefault();
  invalidate();
  const lat = Number($('lat').value);
  const lon = Number($('lon').value);
  const date = $('date').value;
  const width = Number($('span').value);
  if (!Number.isFinite(lat) || Math.abs(lat) > 85 || !Number.isFinite(lon) || Math.abs(lon) > 180 ||
      !Number.isFinite(day(date)) || date > today() || date < '2000-02-24' || ![400, 800, 1600].includes(width)) {
    $('status').textContent = 'Enter valid coordinates and a UTC date from 2000-02-24 through today.';
    return;
  }
  const dx = width / (111.32 * Math.cos(lat * Math.PI / 180)) / 2;
  const dy = width / 1.6 / 111.32 / 2;
  if (lon - dx < -180 || lon + dx > 180 || lat - dy < -90 || lat + dy > 90) {
    $('status').textContent = 'This region crosses the date line or a pole. Choose a smaller width or move the center away from that boundary.';
    return;
  }
  const title = $('place').value.trim() || 'A day on Earth';
  const controller = new AbortController();
  active = controller;
  const timeout = setTimeout(() => controller.abort(), 45000);
  $('fetch').disabled = true;
  $('status').textContent = 'Checking NASA’s layer and date coverage…';
  try {
    const metadata = await get(`${endpoint}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities`, controller.signal);
    const layer = readLayer(await metadata.text(), date);
    if (active !== controller) return;
    $('layer-details').textContent = `${layer.title} · ${layerId} · published UTC coverage: ${layer.coverage} · attribution: ${layer.credit}`;
    $('status').textContent = 'Date is in published coverage. Requesting the regional image; local coverage is not yet verified…';
    const params = new URLSearchParams({
      SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: layerId,
      STYLES: '', FORMAT: 'image/png', TRANSPARENT: 'TRUE', CRS: 'EPSG:4326',
      BBOX: [lat - dy, lon - dx, lat + dy, lon + dx].join(','),
      WIDTH: '1024', HEIGHT: '640', TIME: date, EXCEPTIONS: 'XML'
    });
    const response = await get(`${endpoint}?${params}`, controller.signal);
    const blob = await response.blob();
    if (blob.type.split(';')[0] !== 'image/png') {
      throw new Error('NASA returned no PNG imagery for this request. The image may be unavailable; no substitute was used.');
    }
    const bitmap = await createImageBitmap(blob);
    let visible = false;
    try {
      if (bitmap.width !== 1024 || bitmap.height !== 640) throw new Error('NASA returned an unexpected image resolution. Please retry.');
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] && (pixels[i] || pixels[i + 1] || pixels[i + 2])) { visible = true; break; }
      }
    } finally { bitmap.close(); }
    if (!visible) throw new Error('No visible imagery was returned for this region and date. Try another date; clouds, darkness and coverage gaps vary.');
    if (controller.signal.aborted || active !== controller) return;
    imageURL = URL.createObjectURL(blob);
    $('image').src = imageURL;
    await $('image').decode();
    if (controller.signal.aborted || active !== controller) return;
    $('image').hidden = false;
    $('image').alt = `NASA GIBS regional Terra true-color imagery centered at ${lat.toFixed(3)}, ${lon.toFixed(3)}, requested for ${date} UTC. Local observation and cloud-free coverage unverified.`;
    $('badge').textContent = 'Earth on your day / NASA GIBS';
    $('card-title').textContent = title;
    $('card-date').textContent = `Requested imagery date: ${date} UTC · local acquisition unverified`;
    $('card-region').textContent = `Center: ${lat.toFixed(3)}°, ${lon.toFixed(3)}° · approx. ${width} km wide · 1,024 × 640 px`;
    $('source').textContent = `Source: ${layer.credit} · ${layer.title} (${layerId}) · gibs.earthdata.nasa.gov`;
    $('print').disabled = false;
    $('status').textContent = 'Image returned for the requested date, not proof of a local observation. Inspect clouds and coverage before printing. Source detail is nominally 250 m, resampled to this regional view.';
  } catch (error) {
    if (active !== controller) return;
    clearImage();
    $('badge').textContent = 'Imagery unavailable / no postcard ready';
    $('status').textContent = controller.signal.aborted
      ? 'NASA request timed out. Check your connection and retry; no substitute imagery was used.'
      : (error instanceof TypeError ? 'Could not reach NASA GIBS. Check your connection or try later. No substitute imagery was used.' : error.message);
  } finally {
    clearTimeout(timeout);
    if (active === controller) {
      active = undefined;
      $('fetch').disabled = false;
    }
  }
});
