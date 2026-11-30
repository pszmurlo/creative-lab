'use strict';

const $ = id => document.getElementById(id);
const API = 'https://api.wheretheiss.at/v1/satellites/25544';
const STALE_SECONDS = 120;
let data;
let observer = { latitude: 52.23, longitude: 21.01 };
let controller;
let lastRequest = 0;

const utc = timestamp => new Date(timestamp * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC');
const coord = (value, positive, negative) => `${Math.abs(value).toFixed(2)}° ${value < 0 ? negative : positive}`;

function groundDistance(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2
    + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad)
    * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

function validatePosition(position) {
  if (!position || position.id !== 25544 || position.units !== 'kilometers'
      || !Number.isFinite(position.latitude) || Math.abs(position.latitude) > 90
      || !Number.isFinite(position.longitude) || Math.abs(position.longitude) > 180
      || !Number.isFinite(position.altitude) || position.altitude <= 0 || position.altitude > 2000
      || !Number.isInteger(position.timestamp) || position.timestamp < 946684800
      || position.timestamp > Date.now() / 1000 + 30) {
    throw new Error('Invalid ISS position response.');
  }
  return position;
}

async function request(url, signal) {
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!response.ok) throw new Error(`ISS service returned HTTP ${response.status}.`);
  return response.json();
}

function updateFreshness() {
  if (!data) return;
  const age = Math.max(0, Math.floor(Date.now() / 1000 - data.current.timestamp));
  const stale = age > STALE_SECONDS;
  $('mode').textContent = data.example ? 'EXAMPLE — NOT LIVE' : stale ? 'STALE — NOT CURRENT' : 'LIVE API SNAPSHOT';
  $('freshness').textContent = data.example
    ? 'Illustrative, synthetic coordinates dated 2026-01-01. Not an observed or predicted ISS orbit.'
    : `${stale ? 'Stale data: ' : 'Snapshot age: '}${age} seconds. Older than ${STALE_SECONDS} seconds is marked stale. Fetch again for an update.`;
}

function render() {
  const { current, samples, example, trackError } = data;
  $('time').textContent = utc(current.timestamp);
  $('latitude').textContent = coord(current.latitude, 'N', 'S');
  $('longitude').textContent = coord(current.longitude, 'E', 'W');
  $('altitude').textContent = `${current.altitude.toFixed(1)} km`;
  $('source').textContent = example
    ? 'Source: built-in synthetic example. No live data is shown.'
    : `Source: api.wheretheiss.at (ISS 25544). Fetched ${utc(data.fetched)}.`;
  $('track-status').textContent = trackError
    ? 'Ground track unavailable. Only the latest position is shown; retry Fetch current ISS.'
    : `${utc(samples[0].timestamp)} → ${utc(current.timestamp)}. ${samples.length} samples, 60 seconds apart; no interpolation of pass times.`;
  $('samples').replaceChildren(...samples.map(position => {
    const row = document.createElement('tr');
    for (const value of [
      utc(position.timestamp).slice(11, 19), position.latitude.toFixed(2),
      position.longitude.toFixed(2), position.altitude.toFixed(1),
    ]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    return row;
  }));
  $('track-caption').textContent = `Ground-track samples · ${utc(current.timestamp).slice(0, 10)} · UTC · km${samples[0].timestamp < current.timestamp - (current.timestamp % 86400) ? ' (starts previous day)' : ''}`;
  let path = '';
  samples.forEach((point, index) => {
    const previous = samples[index - 1];
    // Break at the date line rather than drawing a false path across the world.
    path += `${!previous || Math.abs(point.longitude - previous.longitude) > 180 ? 'M' : 'L'}${point.longitude + 180},${90 - point.latitude}`;
  });
  $('track').setAttribute('d', path);
  $('station').setAttribute('cx', current.longitude + 180);
  $('station').setAttribute('cy', 90 - current.latitude);
  const x = observer.longitude + 180, y = 90 - observer.latitude;
  $('observer').setAttribute('d', `M${x - 4},${y - 4}l8,8m0,-8l-8,8`);
  $('proximity').textContent = `${example ? 'Example separation' : 'Separation at the position time'}: ${Math.round(groundDistance(observer, current)).toLocaleString('en')} km from ${coord(observer.latitude, 'N', 'S')}, ${coord(observer.longitude, 'E', 'W')} to the ISS subpoint.`;
  updateFreshness();
}

function example() {
  controller?.abort();
  controller = null;
  $('fetch').disabled = false;
  const timestamp = 1767268800;
  const samples = Array.from({ length: 10 }, (_, index) => ({
    latitude: 12 + index * 3.6, longitude: 157 + index * 4.7 > 180 ? 157 + index * 4.7 - 360 : 157 + index * 4.7,
    altitude: 420 + index * 0.1, timestamp: timestamp - (9 - index) * 60,
  }));
  data = { current: samples[9], samples, example: true };
  $('status').textContent = 'Example mode. Synthetic data only; click Fetch current ISS for a live snapshot.';
  $('receipt-status').textContent = '';
  render();
}

async function load() {
  if (Date.now() - lastRequest < 2000) {
    $('status').textContent = 'Please wait two seconds between ISS requests.';
    return;
  }
  lastRequest = Date.now();
  controller?.abort();
  const active = new AbortController();
  controller = active;
  const timeout = setTimeout(() => active.abort(), 15000);
  $('fetch').disabled = true;
  $('status').textContent = 'Fetching ISS position and recent ground track…';
  $('receipt-status').textContent = 'Update in progress; the previous receipt remains below.';
  try {
    const current = validatePosition(await request(`${API}?units=kilometers`, active.signal));
    if (controller !== active) return;
    data = { current, samples: [current], fetched: Math.floor(Date.now() / 1000), example: false, trackError: true };
    render();
    $('receipt-status').textContent = 'Position received; fetching ground-track samples…';
    const timestamps = Array.from({ length: 9 }, (_, index) => current.timestamp - (9 - index) * 60);
    // The provider asks for approximately one request per second.
    await new Promise(resolve => setTimeout(resolve, 1100));
    if (active.signal.aborted) throw new Error('ISS request timed out.');
    const positions = await request(`${API}/positions?timestamps=${timestamps.join(',')}&units=kilometers`, active.signal);
    if (controller !== active) return;
    if (!Array.isArray(positions) || positions.length !== timestamps.length) throw new Error('Incomplete ground-track response.');
    const samples = positions.map(validatePosition).sort((a, b) => a.timestamp - b.timestamp);
    if (samples.some((position, index) => position.timestamp !== timestamps[index])) throw new Error('Unexpected ground-track times.');
    data.samples = [...samples, current];
    data.trackError = false;
    $('status').textContent = 'ISS snapshot received. No automatic network refresh; all times are UTC.';
    $('receipt-status').textContent = '';
    render();
  } catch (error) {
    if (controller !== active) return;
    const message = active.signal.aborted ? 'ISS request timed out.' : error instanceof SyntaxError ? 'Invalid ISS service response.' : error.message;
    $('status').textContent = `${message} Check your connection and retry, or load the example.`;
    $('receipt-status').textContent = `NETWORK / DATA ERROR: ${message} ${data.example ? 'Example remains; not live.' : 'Last received position retained; check its timestamp.'}`;
    render();
  } finally {
    clearTimeout(timeout);
    if (controller === active) {
      controller = null;
      $('fetch').disabled = false;
    }
  }
}

$('city').addEventListener('change', () => {
  const [latitude, longitude] = $('city').value.split(',').map(Number);
  $('lat').value = latitude;
  $('lon').value = longitude;
  observer = { latitude, longitude };
  render();
});
for (const id of ['lat', 'lon']) {
  $(id).addEventListener('input', () => { $('city').value = 'custom'; });
}
$('location').addEventListener('submit', event => {
  event.preventDefault();
  if (!$('location').reportValidity()) return;
  observer = { latitude: Number($('lat').value), longitude: Number($('lon').value) };
  render();
  $('status').textContent = 'Proximity updated locally for the position time shown on the receipt.';
});
$('fetch').addEventListener('click', load);
$('example').addEventListener('click', example);
$('print').addEventListener('click', () => { updateFreshness(); window.print(); });
window.addEventListener('beforeprint', updateFreshness);
setInterval(updateFreshness, 1000);
example();
