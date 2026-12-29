(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const licenses = new Map([
    ['http://creativecommons.org/publicdomain/zero/1.0/', ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/']],
    ['http://creativecommons.org/licenses/by/4.0/', ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/']]
  ]);
  const licenseFor = value => licenses.get(String(value).replace(/^https:/, 'http:').replace(/\/legalcode\/?$/, '/').replace(/\/?$/, '/'));
  let activeRequest = null;
  let requestNumber = 0;

  function node(tag, text, className) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (className) el.className = className;
    return el;
  }

  function link(text, href) {
    const el = node('a', text);
    el.href = href;
    el.rel = 'noreferrer';
    return el;
  }

  function status(text, error = false) {
    $('status').textContent = text;
    $('status').dataset.error = String(error);
  }

  function clearGuide() {
    $('guide').replaceChildren();
    $('guide').hidden = true;
    $('placeholder').hidden = false;
    $('print-button').disabled = true;
  }

  function page(number, title, eyebrow, eyebrowClass = '') {
    const el = node('article', undefined, 'page');
    el.append(node('span', eyebrow, `eyebrow ${eyebrowClass}`.trim()), node('h3', title));
    const footer = node('footer', `Pocket Wilderness / ${String(number).padStart(2, '0')}`);
    el.append(footer);
    return { el, add: child => el.insertBefore(child, footer) };
  }

  // The fold needs all eight panels, so species slots GBIF could not fill become field-journal pages.
  const fieldPages = [
    ['Your own find', null, ['Name', 'Where', 'When'], 'sketch'],
    ['Sketch it', 'Leaf, feather, wing or bark: draw what you see.', [], 'sketch'],
    ['Field notes', 'Weather, sounds, tracks, who else was looking.', [], 'lines']
  ];

  function fieldPage(number, index) {
    const [title, prompt, fields, area] = fieldPages[index % fieldPages.length];
    const sheet = page(number, title, 'Your page');
    if (prompt) sheet.add(node('p', prompt));
    for (const field of fields) sheet.add(node('p', `${field}:`, 'write-in'));
    sheet.add(node('div', undefined, `field-area ${area}`));
    return sheet.el;
  }

  function render(records, place, sample) {
    const guide = $('guide');
    guide.replaceChildren();
    const cover = sample
      ? page(1, 'Pocket Wilderness', 'Fictional sample · invented records', 'badge')
      : page(1, 'Pocket Wilderness', 'GBIF observation records');
    cover.add(node('div', '✳', 'mark'));
    cover.add(node('p', place));
    cover.add(node('p', `${records.length} species`));
    if (!sample) cover.add(node('p', `Retrieved ${new Date().toISOString().slice(0, 10)}. Coordinates mark the search centre, not each sighting.`));
    cover.add(node('p', 'Reading edition: long entries did not fit the folded sheet. Print these pages separately; do not cut or fold.', 'print-fallback'));
    guide.append(cover.el);

    for (let i = 0; i < 6; i++) {
      const record = records[i];
      if (record) {
        const sheet = page(i + 2, record.species, `Species ${i + 1} of ${records.length}`);
        sheet.add(node('p', `Observed: ${record.eventDate || 'date not supplied'}`));
        sheet.add(node('p', `Recorder: ${record.recordedBy || 'not supplied'}`, 'credits'));
        if (record.rightsHolder) sheet.add(node('p', `Rights holder: ${record.rightsHolder}`, 'credits'));
        sheet.add(node('p', `Dataset: ${record.datasetName || 'title not supplied'}`, 'credits'));
        if (!sample) {
          const source = node('p', undefined, 'credits');
          source.append(link(`gbif.org/occurrence/${record.key}`, `https://www.gbif.org/occurrence/${record.key}`));
          sheet.add(source);
          if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(record.datasetKey || '')) {
            const dataset = node('p', undefined, 'credits');
            dataset.append(link('Dataset & publisher', `https://www.gbif.org/dataset/${record.datasetKey}`));
            sheet.add(dataset);
          }
          const license = licenseFor(record.license);
          const credit = node('p', undefined, 'credits');
          credit.append('Data: ', link(license[0], license[1]), ' · via GBIF.org. Abridged.');
          sheet.add(credit);
        }
        guide.append(sheet.el);
      } else {
        guide.append(fieldPage(i + 2, i - records.length));
      }
    }
    const back = page(8, 'Read with care', 'Before you go');
    back.add(node('p', 'Records can be old, misplaced or misidentified, so treat each one as a lead, not proof the species is here now. This is not an identification or foraging guide. Keep to public paths and leave wildlife undisturbed.'));
    if (!sample) {
      back.add(node('p', 'Up to six species from 100 CC0 / CC BY observations: a sample, not a survey.'));
      const credits = node('p', undefined, 'credits');
      credits.append('Data: ', link('GBIF.org & publishers', 'https://www.gbif.org/'), '. Full sources: gbif.org/occurrence/[record ID]. Research: obtain a GBIF download DOI.');
      back.add(credits);
    }
    back.add(node('p', 'Creative Lab / Pocket Wilderness', 'credits'));
    guide.append(back.el);
    guide.hidden = false;
    $('placeholder').hidden = true;
    $('print-button').disabled = false;
    $('mode').textContent = sample ? 'Fictional sample' : `${records.length} species / GBIF`;
  }

  $('sample-button').addEventListener('click', () => {
    requestNumber++;
    activeRequest?.abort();
    $('search-button').disabled = false;
    document.querySelector('.stage').setAttribute('aria-busy', 'false');
    const names = ['Bellis perennis', 'Turdus merula', 'Quercus robur', 'Bombus terrestris', 'Plantago lanceolata', 'Vanessa atalanta'];
    render(names.map((species, i) => ({
      species, eventDate: `2020-06-${String(i + 10).padStart(2, '0')}`,
      recordedBy: 'An imaginary naturalist', datasetName: 'Fictional garden notebook'
    })), 'An imaginary neighbourhood · no real location', true);
    status('Fictional sample ready. Nothing was sent.');
  });

  $('search').addEventListener('submit', async event => {
    event.preventDefault();
    if (!$('search').reportValidity()) return;
    const latitude = Number($('latitude').value);
    const longitude = Number($('longitude').value);
    const radius = Number($('radius').value);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || ![1, 5, 10, 25].includes(radius)) {
      status('Enter valid coordinates and choose a listed radius.', true);
      return;
    }
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;
    const sequence = ++requestNumber;
    const timeout = setTimeout(() => controller.abort(), 20000);
    clearGuide();
    $('mode').textContent = 'Searching GBIF';
    $('search-button').disabled = true;
    document.querySelector('.stage').setAttribute('aria-busy', 'true');
    status('Searching GBIF for nearby observations…');
    try {
      const params = new URLSearchParams({
        geoDistance: `${latitude},${longitude},${radius}km`,
        hasCoordinate: 'true', hasGeospatialIssue: 'false',
        basisOfRecord: 'HUMAN_OBSERVATION', occurrenceStatus: 'PRESENT', limit: '100'
      });
      // Ask GBIF for reusable licences only; CC BY-NC records would otherwise crowd out the 100.
      params.append('license', 'CC0_1_0');
      params.append('license', 'CC_BY_4_0');
      const response = await fetch(`https://api.gbif.org/v1/occurrence/search?${params}`, {
        signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
      });
      if (!response.ok) throw new Error('GBIF request failed');
      const data = await response.json();
      if (!data || !Array.isArray(data.results)) throw new Error('Unexpected GBIF response');
      if (sequence !== requestNumber) return;
      const seen = new Set();
      const selected = [];
      for (const record of data.results) {
        if (!record || typeof record.species !== 'string' || !record.species.trim() || !/^\d+$/.test(String(record.key)) || !licenseFor(record.license)) continue;
        const identity = record.speciesKey || record.species;
        if (seen.has(identity)) continue;
        seen.add(identity);
        selected.push(record);
        if (selected.length === 6) break;
      }
      if (!selected.length) {
        $('mode').textContent = 'No eligible records';
        status('No species-level CC0 / CC BY records here. Try a larger radius or another public place.');
        return;
      }
      render(selected, `${latitude}, ${longitude} · within ${radius} km`, false);
      status(`Guide ready: ${selected.length} species from ${data.results.length} records.`);
    } catch (error) {
      if (sequence !== requestNumber) return;
      $('mode').textContent = 'Search unavailable';
      status(error.name === 'AbortError' ? 'GBIF took too long to respond. Please retry, or use the fictional sample.' : 'Could not load GBIF observations. Check your connection and retry, or use the fictional sample.', true);
    } finally {
      clearTimeout(timeout);
      if (sequence === requestNumber) {
        $('search-button').disabled = false;
        document.querySelector('.stage').setAttribute('aria-busy', 'false');
      }
    }
  });
  $('print-button').addEventListener('click', () => window.print());
  function preparePrint() {
    const guide = $('guide');
    guide.classList.remove('reading-print');
    if (guide.hidden) return;
    // Measure the physical panels before the browser chooses its page count. Switch the sheet's own
    // media list: changing the link's media attribute here makes Safari count pages from the screen layout.
    const media = $('print-style').sheet?.media;
    if (!media) return;
    media.mediaText = 'all';
    try {
      if ([...guide.children].some(sheet => sheet.scrollHeight > sheet.clientHeight + 1)) {
        guide.classList.add('reading-print');
      }
    } finally {
      media.mediaText = 'print';
    }
  }
  window.addEventListener('beforeprint', preparePrint);
  window.addEventListener('afterprint', () => $('guide').classList.remove('reading-print'));
})();
