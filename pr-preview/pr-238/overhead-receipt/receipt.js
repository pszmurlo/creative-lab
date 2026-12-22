'use strict';

const $ = id => document.getElementById(id);
const API = 'https://api.wheretheiss.at/v1/satellites/25544';
const STALE_SECONDS = 120;
// One ISS orbit is about 93 minutes: 30 past samples 186 s apart, plus the current position.
const STEP_SECONDS = 186;
const PAST_SAMPLES = 30;
const BATCH_SIZE = 10; // The positions endpoint accepts up to 10 timestamps per call.
const TABLE_EVERY = 5;
let data;
let observer = { latitude: 53.43, longitude: 14.55 };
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

function trackTimestamps(end) {
  return Array.from({ length: PAST_SAMPLES }, (_, index) => end - (PAST_SAMPLES - index) * STEP_SECONDS);
}

function batches(list, size = BATCH_SIZE) {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, index) => list.slice(index * size, (index + 1) * size));
}

const round = value => Math.round(value * 100) / 100;

function trackPath(samples) {
  let path = '';
  samples.forEach((point, index) => {
    const previous = samples[index - 1];
    if (previous && Math.abs(point.longitude - previous.longitude) > 180) {
      // Crossing the date line: run to the map edge and resume from the opposite edge.
      const edge = previous.longitude > 0 ? 180 : -180;
      const unwrapped = point.longitude + 2 * edge;
      const share = (edge - previous.longitude) / (unwrapped - previous.longitude);
      const y = round(90 - (previous.latitude + share * (point.latitude - previous.latitude)));
      path += `L${edge + 180},${y}M${180 - edge},${y}`;
    }
    path += `${previous ? 'L' : 'M'}${round(point.longitude + 180)},${round(90 - point.latitude)}`;
  });
  return path;
}

// A plausible circular-orbit ground track (51.64° inclination) for the offline example.
function sampleTrack(end) {
  const rad = Math.PI / 180;
  const inclination = 51.64 * rad, period = 5574, earthRate = 2 * Math.PI / 86164;
  return Array.from({ length: PAST_SAMPLES + 1 }, (_, index) => {
    const t = (index - PAST_SAMPLES) * STEP_SECONDS;
    const u = 0.75 + 2 * Math.PI * t / period;
    const latitude = Math.asin(Math.sin(inclination) * Math.sin(u)) / rad;
    let longitude = (Math.atan2(Math.cos(inclination) * Math.sin(u), Math.cos(u)) - earthRate * t) / rad - 30;
    longitude = ((longitude + 540) % 360) - 180;
    return { latitude: round(latitude), longitude: round(longitude), altitude: round(418 + 3 * Math.sin(u)), timestamp: end + t };
  });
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
  $('mode').textContent = data.example ? 'SAMPLE ORBIT — NOT LIVE' : stale ? 'STALE — NOT CURRENT' : 'LIVE API SNAPSHOT';
  $('freshness').textContent = data.example
    ? ''
    : `${stale ? 'Stale data: ' : 'Snapshot age: '}${age} seconds. Older than ${STALE_SECONDS} seconds is marked stale. Fetch again for an update.`;
}

function render() {
  const { current, samples, example, trackError } = data;
  $('time').textContent = utc(current.timestamp);
  $('latitude').textContent = coord(current.latitude, 'N', 'S');
  $('longitude').textContent = coord(current.longitude, 'E', 'W');
  $('altitude').textContent = `${current.altitude.toFixed(1)} km`;
  $('source').textContent = `${example
    ? 'Source: built-in sample orbit.'
    : `Source: api.wheretheiss.at (ISS 25544), fetched ${utc(data.fetched)}.`} Coastline: Natural Earth (public domain).`;
  $('track-status').textContent = trackError
    ? 'Ground track unavailable. Only the latest position is shown; retry Fetch current ISS.'
    : `${utc(samples[0].timestamp)} → ${utc(current.timestamp)}. ${samples.length} samples, ${STEP_SECONDS / 60} min apart; every ${TABLE_EVERY}th listed.`;
  const listed = samples.filter((_, index) => (samples.length - 1 - index) % TABLE_EVERY === 0);
  $('samples').replaceChildren(...listed.map(position => {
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
  $('track').setAttribute('d', trackPath(samples));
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
  const samples = sampleTrack(1767268800);
  data = { current: samples[samples.length - 1], samples, example: true };
  $('status').textContent = 'Showing a sample orbit. Fetch current ISS for live data.';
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
  const timeout = setTimeout(() => active.abort(), 20000);
  $('fetch').disabled = true;
  $('status').textContent = 'Fetching ISS position and recent ground track…';
  $('receipt-status').textContent = 'Update in progress; the previous receipt remains below.';
  try {
    const current = validatePosition(await request(`${API}?units=kilometers`, active.signal));
    if (controller !== active) return;
    data = { current, samples: [current], fetched: Math.floor(Date.now() / 1000), example: false, trackError: true };
    render();
    $('receipt-status').textContent = 'Position received; fetching ground-track samples…';
    const timestamps = trackTimestamps(current.timestamp);
    const positions = [];
    for (const batch of batches(timestamps)) {
      // The provider asks for approximately one request per second.
      await new Promise(resolve => setTimeout(resolve, 1100));
      if (active.signal.aborted) throw new Error('ISS request timed out.');
      const part = await request(`${API}/positions?timestamps=${batch.join(',')}&units=kilometers`, active.signal);
      if (controller !== active) return;
      if (!Array.isArray(part) || part.length !== batch.length) throw new Error('Incomplete ground-track response.');
      positions.push(...part);
    }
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
