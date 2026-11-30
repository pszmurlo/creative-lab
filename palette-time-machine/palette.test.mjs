import test from 'node:test';
import assert from 'node:assert/strict';
import { searchURL, publicArtwork, extractPalette, retryDelay } from './palette.mjs';

test('search combines public-domain and image filters with year overlap, place, and material', () => {
  const url = new URL(searchURL({ year: '1889', place: ' France ', material: 'oil on canvas' }));
  assert.equal(url.origin, 'https://api.artic.edu');
  const params = JSON.parse(url.searchParams.get('params'));
  assert.equal(params.limit, 12);
  assert.ok(params.fields.includes('is_public_domain'));
  assert.deepEqual(params.query.bool.filter, [
    { term: { is_public_domain: true } },
    { exists: { field: 'image_id' } },
    { range: { date_start: { lte: 1889 } } },
    { range: { date_end: { gte: 1889 } } },
    { match_phrase: { place_of_origin: 'France' } },
    { match: { medium_display: { query: 'oil on canvas', operator: 'and' } } },
  ]);
});

test('each field works independently, including year zero and BCE dates', () => {
  for (const fields of [{ year: '0' }, { year: '-500' }, { place: 'Japan' }, { material: 'silk' }]) {
    assert.ok(new URL(searchURL(fields)).searchParams.has('params'));
  }
});

test('empty, invalid, and oversized searches are rejected', () => {
  for (const fields of [{}, { place: ' ' }, { year: '1.5' }, { year: '1e3' }, { year: '2101' },
    { year: '-5001' }, { place: 'x'.repeat(101) }, { material: 'x'.repeat(101) }]) {
    assert.throws(() => searchURL(fields));
  }
});

const record = {
  id: 28560, title: 'An artwork', artist_display: 'Artist\n(1840–1920)', date_display: '1889',
  is_public_domain: true, image_id: 'abc-123', place_of_origin: 'France', medium_display: 'Oil on canvas',
};

test('rights must be explicitly true, with safe IDs and usable metadata', () => {
  for (const patch of [{ is_public_domain: false }, { is_public_domain: 'true' }, { is_public_domain: null },
    { id: '28560' }, { id: -1 }, { id: 1.5 }, { image_id: null }, { image_id: '../other' },
    { image_id: 'https://example.com' }, { title: '' }]) {
    assert.equal(publicArtwork({ ...record, ...patch }), null);
  }
  assert.equal(publicArtwork(null), null);
});

test('metadata stays accurate and URLs are built only on museum hosts', () => {
  const art = publicArtwork(record);
  assert.equal(art.creator, record.artist_display);
  assert.equal(art.date, '1889');
  assert.equal(art.source, 'https://www.artic.edu/artworks/28560');
  assert.equal(art.image, 'https://www.artic.edu/iiif/2/abc-123/full/843,/0/default.jpg');
  assert.equal(publicArtwork({ ...record, artist_display: '', date_display: null }).creator, 'Creator not recorded');
  assert.equal(publicArtwork({ ...record, date_display: null }).date, 'Date not recorded');
});

test('palette uses pixel colours, ignores transparency, and retains flat monochrome', () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0,
  ]);
  assert.deepEqual(extractPalette(pixels), ['#ff0000', '#00ff00', '#0000ff']);
  assert.deepEqual(extractPalette([32, 32, 32, 255, 32, 32, 32, 255]), ['#202020']);
  assert.throws(() => extractPalette([0, 0, 0, 0]));
});

test('palette is bounded and deterministic, and near colours are merged', () => {
  const pixels = [0, 0, 0, 255, 2, 2, 2, 255, 255, 255, 255, 255, 255, 0, 0, 255];
  assert.deepEqual(extractPalette(pixels, 2), ['#010101', '#ffffff']);
  assert.deepEqual(extractPalette(pixels), extractPalette(pixels));
});

test('rate-limit cooldown respects seconds and HTTP dates without automatic retry', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(retryDelay('120', now), 120000);
  assert.equal(retryDelay('Thu, 01 Jan 2026 00:02:00 GMT', now), 120000);
  assert.equal(retryDelay('0', now), 1500);
  assert.equal(retryDelay(null, now), 60000);
  assert.equal(retryDelay('invalid', now), 60000);
});
