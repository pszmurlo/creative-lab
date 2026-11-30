(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.TapGarden = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DAY_MS = 86400000;
  const PERIODS = ['morning', 'day', 'evening', 'night'];
  const PERIOD_LABELS = {
    morning: 'morning (05–11)',
    day: 'day (12–16)',
    evening: 'evening (17–21)',
    night: 'night (22–04)',
    mixed: 'mixed times',
    none: 'no taps'
  };

  const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const pad2 = value => String(value).padStart(2, '0');

  function cleanControlText(value) {
    return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').trim();
  }

  function cleanSlug(value) {
    if (typeof value !== 'string') return '';
    const cleaned = cleanControlText(value);
    return cleaned && cleaned.length <= 160 ? cleaned : '';
  }

  function localDate(timestamp) {
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) ? date : null;
  }

  function dayKey(timestamp) {
    const date = localDate(timestamp);
    if (!date) return '';
    const year = date.getFullYear();
    if (year < 1 || year > 9999) return '';
    return `${String(year).padStart(4, '0')}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function todayKey(now = Date.now()) {
    return dayKey(now);
  }

  function parseDay(value) {
    if (typeof value !== 'string') return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const year = +match[1], month = +match[2], date = +match[3];
    if (year < 1 || month < 1 || month > 12 || date < 1 || date > 31) return null;
    const result = new Date(0);
    result.setHours(0, 0, 0, 0);
    result.setFullYear(year, month - 1, date);
    return result.getFullYear() === year && result.getMonth() === month - 1 && result.getDate() === date
      ? result
      : null;
  }

  function dayNumber(value) {
    const date = parseDay(value);
    if (!date) return NaN;
    const utc = new Date(0);
    utc.setUTCHours(0, 0, 0, 0);
    utc.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.round(utc.getTime() / DAY_MS);
  }

  function addDays(value, amount) {
    const date = parseDay(value);
    if (!date || !Number.isInteger(amount)) return '';
    date.setDate(date.getDate() + amount);
    return dayKey(date);
  }

  function normalizeTimestamp(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (typeof value === 'string' && !value.trim()) return null;
    const timestamp = Math.trunc(Number(value));
    if (!Number.isFinite(timestamp) || !dayKey(timestamp)) return null;
    return timestamp;
  }

  function normalizeData(rawTags, rawLog) {
    const tags = Object.create(null);
    let discardedTags = 0, discardedEvents = 0;

    if (isRecord(rawTags)) {
      for (const [rawSlug, value] of Object.entries(rawTags)) {
        const slug = cleanSlug(rawSlug);
        if (!slug || !isRecord(value)) { discardedTags++; continue; }
        const rawName = typeof value.n === 'string' ? cleanControlText(value.n) : '';
        const rawEmoji = typeof value.e === 'string' ? cleanControlText(value.e) : '';
        tags[slug] = {
          n: (rawName || slug).slice(0, 160),
          e: (rawEmoji || '●').slice(0, 32),
          go: typeof value.go === 'string' ? value.go.trim() : ''
        };
      }
    } else if (rawTags !== undefined && rawTags !== null) {
      discardedTags = 1;
    }

    const log = [];
    if (Array.isArray(rawLog)) {
      for (const entry of rawLog) {
        if (!isRecord(entry)) { discardedEvents++; continue; }
        const slug = cleanSlug(entry.t), timestamp = normalizeTimestamp(entry.ts);
        if (!slug || timestamp === null) { discardedEvents++; continue; }
        log.push({ t: slug, ts: timestamp });
      }
    } else if (rawLog !== undefined && rawLog !== null) {
      discardedEvents = 1;
    }
    log.sort((a, b) => (a.ts - b.ts) || compareText(a.t, b.t));

    return { tags, log, discardedTags, discardedEvents };
  }

  function periodForHour(hour) {
    if (hour >= 5 && hour <= 11) return 'morning';
    if (hour >= 12 && hour <= 16) return 'day';
    if (hour >= 17 && hour <= 21) return 'evening';
    return 'night';
  }

  function indexEvents(log) {
    const index = new Map();
    if (!Array.isArray(log)) return index;
    for (const event of log) {
      if (!isRecord(event)) continue;
      const slug = cleanSlug(event.t), timestamp = normalizeTimestamp(event.ts);
      const key = timestamp === null ? '' : dayKey(timestamp);
      if (!slug || !key) continue;
      let habit = index.get(slug);
      if (!habit) {
        habit = { total: 0, first: timestamp, last: timestamp, days: new Map() };
        index.set(slug, habit);
      }
      habit.total++;
      habit.first = Math.min(habit.first, timestamp);
      habit.last = Math.max(habit.last, timestamp);
      let daily = habit.days.get(key);
      if (!daily) {
        daily = { taps: 0, first: timestamp, last: timestamp, periods: { morning: 0, day: 0, evening: 0, night: 0 } };
        habit.days.set(key, daily);
      }
      daily.taps++;
      daily.first = Math.min(daily.first, timestamp);
      daily.last = Math.max(daily.last, timestamp);
      daily.periods[periodForHour(localDate(timestamp).getHours())]++;
    }
    return index;
  }

  function dominantPeriod(periods) {
    let top = 0, winners = [];
    for (const period of PERIODS) {
      const count = periods[period] || 0;
      if (count > top) { top = count; winners = [period]; }
      else if (count === top && count > 0) winners.push(period);
    }
    if (!winners.length) return 'none';
    return winners.length === 1 ? winners[0] : 'mixed';
  }

  function checkedRange(start, end) {
    const first = parseDay(start), last = parseDay(end);
    if (!first || !last || start > end) throw new RangeError('Choose a valid range with From on or before Through.');
    return { start, end, days: dayNumber(end) - dayNumber(start) + 1 };
  }

  function buildGardenModel(options) {
    const { tags = {}, log = [], start, end } = options || {};
    const range = checkedRange(start, end);
    const index = options && options.index instanceof Map ? options.index : indexEvents(log);
    const slugs = new Set(Object.keys(tags));
    const inRangeSlugs = new Set();

    for (const [slug, habit] of index) {
      for (const key of habit.days.keys()) {
        if (key >= range.start && key <= range.end) { inRangeSlugs.add(slug); break; }
      }
    }
    for (const slug of inRangeSlugs) slugs.add(slug);

    const plants = [...slugs].sort(compareText).map(slug => {
      const tag = isRecord(tags[slug]) ? tags[slug] : Object.create(null);
      const habit = index.get(slug);
      const days = [];
      const periods = { morning: 0, day: 0, evening: 0, night: 0 };
      let taps = 0, lastDay = '';

      if (habit) {
        for (const [key, daily] of habit.days) {
          if (key < range.start || key > range.end) continue;
          days.push({ key, taps: daily.taps });
          taps += daily.taps;
          if (!lastDay || key > lastDay) lastDay = key;
          for (const period of PERIODS) periods[period] += daily.periods[period] || 0;
        }
      }
      days.sort((a, b) => compareText(a.key, b.key));
      const activeSet = new Set(days.map(item => item.key));
      let streak = 0, cursor = activeSet.has(range.end) ? range.end : addDays(range.end, -1);
      while (cursor && cursor >= range.start && activeSet.has(cursor)) {
        streak++;
        cursor = addDays(cursor, -1);
      }
      const activeDays = days.length;
      const recency = lastDay ? dayNumber(range.end) - dayNumber(lastDay) : null;

      return {
        slug,
        name: cleanControlText(typeof tag.n === 'string' && tag.n.trim() ? tag.n : slug).slice(0, 160),
        emoji: cleanControlText(typeof tag.e === 'string' && tag.e.trim() ? tag.e : '●').slice(0, 32),
        orphan: !Object.hasOwn(tags, slug),
        taps,
        activeDays,
        spanDays: range.days,
        consistency: activeDays / range.days,
        streak,
        recency,
        lastDay: lastDay || null,
        dominantTime: dominantPeriod(periods),
        periodCounts: periods
      };
    });

    let maxTaps = 0, maxStreak = 0;
    for (const plant of plants) {
      maxTaps = Math.max(maxTaps, plant.taps);
      maxStreak = Math.max(maxStreak, plant.streak);
    }

    return {
      start: range.start,
      end: range.end,
      spanDays: range.days,
      plants,
      countedTaps: plants.reduce((sum, plant) => sum + plant.taps, 0),
      activePlants: plants.filter(plant => plant.taps > 0).length,
      maxTaps,
      maxStreak
    };
  }

  function presetRange(preset, log = [], now = Date.now()) {
    const end = todayKey(now);
    if (!end) throw new RangeError('Could not determine a valid local date.');
    if (preset === 'year') return { start: `${end.slice(0, 4)}-01-01`, end };
    if (preset === '4w') return { start: addDays(end, -27), end };
    if (preset === '12w') return { start: addDays(end, -83), end };
    if (preset === '52w') return { start: addDays(end, -363), end };
    if (preset !== 'all') throw new RangeError('Unknown garden range preset.');

    let first = '', last = '';
    const index = indexEvents(log);
    for (const habit of index.values()) {
      for (const key of habit.days.keys()) {
        if (!first || key < first) first = key;
        if (!last || key > last) last = key;
      }
    }
    return { start: first || end, end: last || end };
  }

  function xml(value) {
    return String(value).replace(/[<>&"']/g, character => ({
      '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
    })[character]);
  }

  const number = value => Number(value.toFixed(2)).toString();

  function crownShape(period, x, y, radius) {
    const cx = number(x), cy = number(y), r = number(radius);
    const half = number(radius * .5), quarter = number(radius * .34);
    if (period === 'morning') {
      const rays = Array.from({ length: 8 }, (_, i) => {
        const angle = i * Math.PI / 4;
        const x1 = number(x + Math.cos(angle) * radius * 1.15);
        const y1 = number(y + Math.sin(angle) * radius * 1.15);
        const x2 = number(x + Math.cos(angle) * radius * 1.55);
        const y2 = number(y + Math.sin(angle) * radius * 1.55);
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
      }).join('');
      return `<g class="crown morning">${rays}<circle cx="${cx}" cy="${cy}" r="${half}" /></g>`;
    }
    if (period === 'day') {
      return `<g class="crown day"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none" /><circle cx="${cx}" cy="${cy}" r="${quarter}" class="paper" stroke="none" /></g>`;
    }
    if (period === 'evening') {
      return `<path class="crown evening" d="M ${number(x - radius)} ${cy} A ${r} ${r} 0 0 0 ${number(x + radius)} ${cy} Z" /><line x1="${number(x - radius * 1.2)}" y1="${number(y + radius * .25)}" x2="${number(x + radius * 1.2)}" y2="${number(y + radius * .25)}" />`;
    }
    if (period === 'night') {
      const outer = number(radius);
      return `<path class="crown night" d="M ${number(x + radius * .55)} ${number(y - radius)} A ${outer} ${outer} 0 1 0 ${number(x + radius * .7)} ${number(y + radius * .86)} A ${number(radius * .72)} ${number(radius * .72)} 0 1 1 ${number(x + radius * .55)} ${number(y - radius)} Z" />`;
    }
    return `<g class="crown mixed"><rect x="${number(x - radius * .72)}" y="${number(y - radius * .72)}" width="${number(radius * 1.44)}" height="${number(radius * 1.44)}" transform="rotate(45 ${cx} ${cy})" /><line x1="${number(x - radius)}" y1="${cy}" x2="${number(x + radius)}" y2="${cy}" /><line x1="${cx}" y1="${number(y - radius)}" x2="${cx}" y2="${number(y + radius)}" /></g>`;
  }

  function leafPath(x, y, width, direction) {
    const endX = x + width * direction;
    const bend = width * .45 * direction;
    return `M ${number(x)} ${number(y)} Q ${number(x + bend)} ${number(y - width * .55)} ${number(endX)} ${number(y - width * .18)} Q ${number(x + bend)} ${number(y + width * .28)} ${number(x)} ${number(y)} Z`;
  }

  function plantSvg(plant, x, baseY, model) {
    const cleanName = plant.name.replace(/\s+/g, ' ');
    const shortName = cleanName.length > 24 ? `${cleanName.slice(0, 23)}…` : cleanName;
    const title = `${cleanName}: ${plant.taps} taps across ${plant.activeDays} of ${plant.spanDays} days; ${plant.streak}-day end streak; ${PERIOD_LABELS[plant.dominantTime]}; ${plant.recency === null ? 'no tap in range' : `${plant.recency} days since the last tap`}.`;
    if (!plant.taps) {
      return `<g class="plant dormant">
  <title>${xml(title)}</title>
  <ellipse cx="${number(x)}" cy="${number(baseY)}" rx="9" ry="5" class="seed" />
  <line x1="${number(x)}" y1="${number(baseY + 7)}" x2="${number(x)}" y2="${number(baseY + 12)}" class="root" />
  <text x="${number(x)}" y="${number(baseY + 30)}" class="plant-name">${xml(shortName)}</text>
  <text x="${number(x)}" y="${number(baseY + 47)}" class="plant-data">DORMANT SEED</text>
  <text x="${number(x)}" y="${number(baseY + 64)}" class="plant-data">0 / ${plant.spanDays} days · 0 taps</text>
</g>`;
    }

    const height = Math.max(8, 118 * plant.consistency);
    const topY = baseY - height;
    const tapShare = model.maxTaps ? plant.taps / model.maxTaps : 0;
    const leafWidth = 11 + 28 * tapShare;
    const streakShare = model.maxStreak ? plant.streak / model.maxStreak : 0;
    const bloomRadius = 9 + 8 * streakShare;
    const recencyShare = model.spanDays > 1 && plant.recency !== null
      ? Math.max(0, 1 - plant.recency / (model.spanDays - 1))
      : 1;
    const rootWidth = 8 + 22 * recencyShare;
    const leaves = [.26, .51, .76].map((fraction, index) => {
      const y = baseY - height * fraction;
      const direction = index % 2 ? 1 : -1;
      return leafPath(x, y, leafWidth * (1 - index * .08), direction);
    });
    const recent = plant.recency === 0 ? 'today' : plant.recency === 1 ? 'yesterday' : `${plant.recency}d idle`;

    return `<g class="plant">
  <title>${xml(title)}</title>
  <path d="M ${number(x)} ${number(baseY)} Q ${number(x - 2)} ${number(baseY - height * .5)} ${number(x)} ${number(topY)}" class="stem" />
  ${leaves.map(path => `<path d="${path}" class="leaf" />`).join('')}
  ${crownShape(plant.dominantTime, x, topY, bloomRadius)}
  <path d="M ${number(x)} ${number(baseY)} Q ${number(x - rootWidth)} ${number(baseY + 8)} ${number(x - rootWidth * 1.15)} ${number(baseY + 18)} M ${number(x)} ${number(baseY)} Q ${number(x + rootWidth)} ${number(baseY + 9)} ${number(x + rootWidth)} ${number(baseY + 18)}" class="root" />
  <text x="${number(x)}" y="${number(baseY + 34)}" class="plant-name">${xml(shortName)}</text>
  <text x="${number(x)}" y="${number(baseY + 51)}" class="plant-data">${plant.activeDays} / ${plant.spanDays} active days · ${plant.taps} taps</text>
  <text x="${number(x)}" y="${number(baseY + 68)}" class="plant-data">${plant.streak}d streak · ${xml(plant.dominantTime)} · ${recent}</text>
</g>`;
  }

  function renderSvg(model) {
    checkedRange(model.start, model.end);
    const width = 1160;
    const count = model.plants.length;
    const columns = Math.max(1, Math.min(4, count || 1));
    const rows = Math.max(1, Math.ceil(count / columns));
    const header = 116;
    const rowHeight = 250;
    const footer = 132;
    const height = header + rows * rowHeight + footer;
    const margin = 46;
    const cellWidth = (width - margin * 2) / columns;
    const description = count
      ? `${count} plants from ${model.start} through ${model.end}. ${model.countedTaps} valid taps. Stem height is active-day consistency. Leaf spread is total tap frequency relative to the busiest plant. Bloom size is the streak ending at the range end or one day before it. Crown shape is the dominant local time of day. Root spread grows with recency. Dormant seeds are stickers with no taps in the range.`
      : `No stickers or taps are visible from ${model.start} through ${model.end}.`;
    const plants = model.plants.map((plant, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = margin + cellWidth * column + cellWidth / 2;
      const baseY = header + row * rowHeight + 157;
      const left = x - cellWidth / 2 + 14;
      const right = x + cellWidth / 2 - 14;
      return `${plantSvg(plant, x, baseY, model)}
<line x1="${number(left)}" y1="${number(baseY)}" x2="${number(right)}" y2="${number(baseY)}" class="soil" />`;
    }).join('');
    const footerY = header + rows * rowHeight + 22;
    const legend = [
      ['STEM', 'taller = active on more days'],
      ['LEAVES', 'wider = more taps'],
      ['BLOOM', 'larger = longer end streak'],
      ['CROWN / ROOT', 'time bucket / recent tap'],
    ];
    const legendWidth = (width - margin * 2) / legend.length;

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="garden-svg-title garden-svg-desc">
  <title id="garden-svg-title">Ritual Garden, ${xml(model.start)} through ${xml(model.end)}</title>
  <desc id="garden-svg-desc">${xml(description)}</desc>
  <style>
    text { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; fill: #111; text-anchor: middle; }
    .garden-title { font: 700 40px Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif; letter-spacing: .02em; }
    .garden-meta { font-size: 14px; }
    .garden-note, .empty-copy { fill: #57544f; font-size: 14px; }
    .stem, .root, .crown line, .crown path, .crown rect, .crown circle, .plant line, .soil { fill: none; stroke: #111; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
    .leaf { fill: #f4f2ed; stroke: #111; stroke-width: 2.2; stroke-linejoin: round; }
    .crown .paper { fill: #f4f2ed; }
    .day circle { fill: #111; }
    .seed { fill: #111; stroke: none; }
    .plant-name { font-size: 18px; font-weight: 700; }
    .plant-data { fill: #57544f; font-size: 14px; }
    .soil { stroke-width: 2; }
    .rule { stroke: #111; stroke-width: 1; }
    .legend-label { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-anchor: start; }
    .legend-copy { font-size: 12px; text-anchor: start; }
    .garden-footnote { fill: #57544f; font-size: 14px; text-anchor: start; }
    @media (forced-colors: active) {
      text { fill: CanvasText; }
      .garden-paper, .leaf, .crown .paper { fill: Canvas; }
      .stem, .root, .leaf, .crown line, .crown path, .crown rect, .crown circle, .plant line, .soil, .rule { stroke: CanvasText; }
      .day circle, .seed, .crown.evening, .crown.night { fill: CanvasText; }
    }
  </style>
  <rect class="garden-paper" width="${width}" height="${height}" fill="#fff" />
  <text x="${width / 2}" y="47" class="garden-title">RITUAL GARDEN</text>
  <text x="${width / 2}" y="74" class="garden-meta">${xml(model.start)} — ${xml(model.end)} · ${count} ${count === 1 ? 'plant' : 'plants'} · ${model.countedTaps} ${model.countedTaps === 1 ? 'tap' : 'taps'}</text>
  <text x="${width / 2}" y="94" class="garden-note">Generated locally from Tap Log. Calendar dates use this device's local time.</text>
  ${count ? plants : `<text x="${width / 2}" y="${header + 88}" class="empty-copy">No plants in this range. Choose All history or log a new sticker.</text><ellipse cx="${width / 2}" cy="${header + 122}" rx="12" ry="7" class="seed" />`}
  <line x1="${margin}" y1="${footerY}" x2="${width - margin}" y2="${footerY}" class="rule" />
  <text x="${margin}" y="${footerY + 24}" class="legend-label" text-anchor="start">LEGEND</text>
  ${legend.map((item, index) => {
    const x = margin + legendWidth * index + 8;
    return `<text x="${x}" y="${footerY + 47}" class="legend-label" text-anchor="start">${item[0]}</text><text x="${x}" y="${footerY + 66}" class="legend-copy" text-anchor="start">${item[1]}</text>`;
  }).join('')}
  <text x="${margin}" y="${footerY + 91}" class="garden-footnote">Time: rays morning · disc day · setting sun evening · moon night · diamond tie. A small stem floor keeps single active days visible.</text>
</svg>`;
  }

  return {
    PERIOD_LABELS,
    addDays,
    buildGardenModel,
    dayKey,
    dayNumber,
    indexEvents,
    normalizeData,
    parseDay,
    presetRange,
    renderSvg,
    todayKey
  };
});
