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

  function page(number, title, badge) {
    const el = node('article', undefined, 'page');
    el.append(node('span', badge, 'eyebrow'), node('h3', title));
    const footer = node('footer', `Pocket Wilderness / ${String(number).padStart(2, '0')}`);
    el.append(footer);
    return { el, add: child => el.insertBefore(child, footer) };
  }

  function render(records, place, sample) {
    const guide = $('guide');
    guide.replaceChildren();
    const badge = sample ? 'Fictional sample / not GBIF data' : 'GBIF / historical observations';
    const cover = page(1, 'Pocket Wilderness', badge);
    cover.add(node('div', '✳', 'mark'));
    cover.add(node('p', place));
    cover.add(node('p', `${records.length} species · a partial record, not a census.`));
    cover.add(node('p', sample ? 'Invented records for trying the layout. Not evidence of any species at any location.' : `Retrieved ${new Date().toISOString().slice(0, 10)}. Coordinates describe the search centre, not exact sightings.`));
    cover.add(node('p', 'Old, incomplete, or incorrect records do not establish current presence.'));
    cover.add(node('p', 'Reading edition: long entries did not fit the folded sheet. Print these pages separately; do not cut or fold.', 'print-fallback'));
    guide.append(cover.el);

    for (let i = 0; i < 6; i++) {
      const record = records[i];
      const sheet = page(i + 2, record ? record.species : 'Room to notice', badge);
      if (record) {
        sheet.add(node('p', `Observed: ${record.eventDate || 'date not supplied'}`));
        sheet.add(node('p', `Recorder: ${record.recordedBy || 'not supplied'}`, 'credits'));
        if (record.rightsHolder) sheet.add(node('p', `Rights holder: ${record.rightsHolder}`, 'credits'));
        sheet.add(node('p', `Dataset: ${record.datasetName || 'title not supplied'}`, 'credits'));
        if (sample) {
          sheet.add(node('p', 'Fictional observation · no external source.', 'credits'));
        } else {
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
        sheet.add(node('p', 'Look, don’t disturb. A past record is only a starting point.'));
      } else {
        sheet.add(node('p', 'No further species selected. This is not evidence of absence.'));
        sheet.add(node('p', 'Your notes: __________________\n\n____________________________\n\n____________________________'));
      }
      guide.append(sheet.el);
    }
    const back = page(8, 'Read with care', badge);
    back.add(node('p', 'Old, incomplete, misidentified, or misplaced records do not establish current presence. Not an identification or foraging safety guide.'));
    back.add(node('p', sample ? 'All sample records are invented. No GBIF data is reproduced.' : 'At most six species from 100 human-observation records. Not a complete survey.'));
    back.add(node('p', 'No photographs reproduced. Respect habitats; keep to public paths.'));
    const credits = node('p', undefined, 'credits');
    credits.append('Data: ', link('GBIF.org & publishers', 'https://www.gbif.org/'), '. Full sources: gbif.org/occurrence/[record ID]. Research: obtain a GBIF download DOI.');
    back.add(credits);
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
    status('Fictional sample ready. Dates and records are invented; no network request was made for this sample.');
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
        status('No eligible species in the returned records. Try another radius or public location. Only CC0 / CC BY species-level records are used; no results does not mean no wildlife.');
        return;
      }
      render(selected, `${latitude}, ${longitude} · within ${radius} km`, false);
      status(`Guide ready: ${selected.length} distinct species selected from ${data.results.length} returned records (up to 100 checked). Not a complete or current inventory.`);
    } catch (error) {
      if (sequence !== requestNumber) return;
      $('mode').textContent = 'Search unavailable';
      status(error.name === 'AbortError' ? 'GBIF took too long to respond. Please retry, or use the fictional sample.' : 'Could not load GBIF observations. Check your connection and retry, or use the fictional sample. No live guide was created.', true);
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
    const stylesheet = $('print-style');
    // Measure the physical panels before the browser chooses its page count.
    stylesheet.media = 'all';
    try {
      if ([...guide.children].some(sheet => sheet.scrollHeight > sheet.clientHeight + 1)) {
        guide.classList.add('reading-print');
      }
    } finally {
      stylesheet.media = 'print';
    }
  }
  window.addEventListener('beforeprint', preparePrint);
  window.addEventListener('afterprint', () => $('guide').classList.remove('reading-print'));
})();
