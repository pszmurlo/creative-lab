const API = 'https://api.artic.edu/api/v1/artworks/search';
const FIELDS = 'id,title,artist_display,date_display,place_of_origin,medium_display,is_public_domain,image_id';

export function searchURL({ year = '', place = '', material = '' }) {
  year = String(year).trim();
  place = place.trim();
  material = material.trim();
  if (!year && !place && !material) throw new Error('Enter a year, place, or material.');
  if (year && (!/^-?\d+$/.test(year) || Number(year) < -5000 || Number(year) > 2100)) {
    throw new Error('Use a whole year between −5000 and 2100.');
  }
  if (place.length > 100 || material.length > 100) throw new Error('Keep each search field under 101 characters.');
  const filter = [{ term: { is_public_domain: true } }, { exists: { field: 'image_id' } }];
  if (year) filter.push({ range: { date_start: { lte: Number(year) } } }, { range: { date_end: { gte: Number(year) } } });
  if (place) filter.push({ match_phrase: { place_of_origin: place } });
  if (material) filter.push({ match: { medium_display: { query: material, operator: 'and' } } });
  const url = new URL(API);
  url.searchParams.set('params', JSON.stringify({ query: { bool: { filter } }, fields: FIELDS.split(','), limit: 12 }));
  return url.href;
}

export function publicArtwork(record) {
  if (!record || record.is_public_domain !== true || !Number.isSafeInteger(record.id) || record.id <= 0 ||
      typeof record.title !== 'string' || !record.title.trim() ||
      typeof record.image_id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(record.image_id)) return null;
  return {
    id: record.id,
    title: record.title,
    creator: typeof record.artist_display === 'string' && record.artist_display.trim() ? record.artist_display : 'Creator not recorded',
    date: typeof record.date_display === 'string' && record.date_display.trim() ? record.date_display : 'Date not recorded',
    place: typeof record.place_of_origin === 'string' ? record.place_of_origin : '',
    material: typeof record.medium_display === 'string' ? record.medium_display : '',
    source: `https://www.artic.edu/artworks/${record.id}`,
    image: `https://www.artic.edu/iiif/2/${record.image_id}/full/843,/0/default.jpg`,
  };
}

export function extractPalette(pixels, count = 5) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const key = rgb.map(v => v >> 5).join(',');
    const bin = bins.get(key) || { sum: [0, 0, 0], n: 0 };
    rgb.forEach((v, k) => { bin.sum[k] += v; });
    bin.n++;
    bins.set(key, bin);
  }
  const ranked = [...bins.values()].sort((a, b) => b.n - a.n).map(b => b.sum.map(v => Math.round(v / b.n)));
  if (!ranked.length) throw new Error('No visible pixels in this image.');
  const chosen = [];
  for (const rgb of ranked) {
    if (chosen.every(c => Math.hypot(...c.map((v, k) => v - rgb[k])) >= 48)) chosen.push(rgb);
    if (chosen.length === count) break;
  }
  return chosen.map(rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join(''));
}

export function retryDelay(value, now = Date.now()) {
  if (!value) return 60000;
  const seconds = Number(value);
  const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return Number.isFinite(delay) ? Math.max(1500, delay) : 60000;
}
