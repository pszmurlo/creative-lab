(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DayReissued = api;
})(typeof globalThis === 'undefined' ? this : globalThis, function () {
  'use strict';

  const pad = n => String(n).padStart(2, '0');
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  function dayKey(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function parseDayKey(key) {
    if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    const [year, month, day] = key.split('-').map(Number);
    if (year < 1000 || year > 9999) return null;
    const date = new Date(0);
    date.setHours(12, 0, 0, 0);
    date.setFullYear(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
  }

  function shiftDay(key, amount) {
    const date = parseDayKey(key);
    if (!date || !Number.isFinite(amount)) return null;
    date.setDate(date.getDate() + amount);
    return dayKey(date);
  }

  function dayOfYear(key) {
    const date = parseDayKey(key);
    if (!date) return 0;
    return Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 86400000);
  }

  function read(storage, key) {
    if (!storage) return { state: 'blocked', value: null };
    let raw;
    try { raw = storage.getItem(key); }
    catch { return { state: 'blocked', value: null }; }
    if (raw === null) return { state: 'missing', value: null };
    try { return { state: 'ok', value: JSON.parse(raw) }; }
    catch { return { state: 'malformed', value: null }; }
  }

  function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function normalizeTask(task, warnings) {
    if (!isObject(task) || typeof task.text !== 'string' || !task.text.trim()) {
      warnings.add('daily');
      return null;
    }
    const from = parseDayKey(task.from) ? task.from : null;
    if (task.from && !from) warnings.add('daily');
    return { text: task.text.trim(), done: task.done === true, from };
  }

  function buildDay(storage, key) {
    const selected = parseDayKey(key);
    if (!selected) throw new RangeError('A valid YYYY-MM-DD day is required.');

    const warnings = new Set();
    const dailyRead = read(storage, 'daily-page');
    const logRead = read(storage, 'tap-log');
    const tagsRead = read(storage, 'tap-tags');
    const blocked = dailyRead.state === 'blocked' || logRead.state === 'blocked' || tagsRead.state === 'blocked';

    if (dailyRead.state === 'malformed') warnings.add('daily');
    if (logRead.state === 'malformed') warnings.add('log');
    if (tagsRead.state === 'malformed') warnings.add('tags');

    let notes = '';
    let tasks = [];
    let hasPage = false;
    if (dailyRead.state === 'ok') {
      if (!isObject(dailyRead.value)) warnings.add('daily');
      else if (!isObject(dailyRead.value.days)) {
        if (dailyRead.value.days !== undefined) warnings.add('daily');
      } else if (Object.hasOwn(dailyRead.value.days, key)) {
        hasPage = true;
        const page = dailyRead.value.days[key];
        if (!isObject(page)) warnings.add('daily');
        else {
          if (typeof page.notes === 'string') notes = page.notes;
          else if (page.notes !== undefined) warnings.add('daily');
          if (Array.isArray(page.tasks)) tasks = page.tasks.map(task => normalizeTask(task, warnings)).filter(Boolean);
          else if (page.tasks !== undefined) warnings.add('daily');
        }
      }
    }

    let tagValues = {};
    if (tagsRead.state === 'ok') {
      if (!isObject(tagsRead.value)) warnings.add('tags');
      else tagValues = tagsRead.value;
    }

    const taps = [];
    if (logRead.state === 'ok') {
      if (!Array.isArray(logRead.value)) warnings.add('log');
      else {
        for (const entry of logRead.value) {
          if (!isObject(entry) || typeof entry.t !== 'string' || !entry.t.trim() || !Number.isFinite(entry.ts)) {
            warnings.add('log');
            continue;
          }
          const date = new Date(entry.ts);
          if (!Number.isFinite(date.getTime())) {
            warnings.add('log');
            continue;
          }
          if (dayKey(date) !== key) continue;
          taps.push({ slug: entry.t.trim(), ts: entry.ts });
        }
      }
    }

    taps.sort((a, b) => a.ts - b.ts || compareText(a.slug, b.slug));
    const grouped = new Map();
    for (const tap of taps) {
      if (!grouped.has(tap.slug)) {
        const rawTag = Object.hasOwn(tagValues, tap.slug) ? tagValues[tap.slug] : null;
        const name = isObject(rawTag) && typeof rawTag.n === 'string' && rawTag.n.trim() ? rawTag.n.trim() : 'Removed sticker';
        const emoji = isObject(rawTag) && typeof rawTag.e === 'string' && rawTag.e.trim() ? rawTag.e.trim().slice(0, 16) : '●';
        grouped.set(tap.slug, { slug: tap.slug, name, emoji, taps: [] });
      }
      grouped.get(tap.slug).taps.push(tap.ts);
    }
    const groups = [...grouped.values()].sort((a, b) => compareText(a.name, b.name) || compareText(a.slug, b.slug));

    return {
      key,
      date: selected,
      notes,
      tasks,
      taps: taps.map(tap => ({ ...tap })),
      groups,
      counts: {
        tasks: tasks.length,
        done: tasks.filter(task => task.done).length,
        open: tasks.filter(task => !task.done).length,
        taps: taps.length,
        habits: groups.length,
      },
      daily: { state: dailyRead.state, hasPage },
      tapLog: { state: logRead.state, hasTapData: taps.length > 0 },
      tags: { state: tagsRead.state },
      storageBlocked: blocked,
      warnings: [...warnings].sort(compareText),
      hasContent: !!notes.trim() || tasks.length > 0 || taps.length > 0,
    };
  }

  return { buildDay, dayKey, dayOfYear, parseDayKey, shiftDay };
});
