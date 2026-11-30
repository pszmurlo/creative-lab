const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildDay, dayKey, dayOfYear, parseDayKey, shiftDay } = require('./model.js');

function storage(values) {
  return { getItem(key) { return Object.hasOwn(values, key) ? values[key] : null; } };
}

test('dates use strict local calendar keys and survive month and year changes', () => {
  assert.equal(parseDayKey('2024-02-29')?.getDate(), 29);
  assert.equal(parseDayKey('2023-02-29'), null);
  assert.equal(parseDayKey('2026-13-01'), null);
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2026-03-08', 1), '2026-03-09');
  assert.equal(dayOfYear('2024-12-31'), 366);
});

test('normalizes Daily Page and selected-day taps into stable groups', () => {
  const noon = new Date(2026, 10, 30, 12, 0).getTime();
  const early = new Date(2026, 10, 30, 7, 15).getTime();
  const otherDay = new Date(2026, 10, 29, 23, 59).getTime();
  const model = buildDay(storage({
    'daily-page': JSON.stringify({
      days: {
        '2026-11-30': {
          notes: 'A <b>plain</b> note.',
          tasks: [
            { id: 'a', text: 'Open task', done: false },
            { id: 'b', text: 'Finished task', done: true, from: '2026-11-28' },
          ],
        },
      },
    }),
    'tap-log': JSON.stringify([
      { t: 'walk', ts: noon },
      { t: 'water', ts: early },
      { t: 'walk', ts: otherDay },
    ]),
    'tap-tags': JSON.stringify({
      walk: { n: 'Walk', e: '🚶', go: 'https://example.invalid' },
      water: { n: 'Water plants', e: '🌿' },
    }),
  }), '2026-11-30');

  assert.equal(dayKey(model.date), '2026-11-30');
  assert.equal(model.notes, 'A <b>plain</b> note.');
  assert.deepEqual(model.counts, { tasks: 2, done: 1, open: 1, taps: 2, habits: 2 });
  assert.deepEqual(model.groups.map(group => group.name), ['Walk', 'Water plants']);
  assert.deepEqual(model.taps.map(tap => tap.ts), [early, noon]);
  assert.deepEqual(model.warnings, []);
});

test('handles empty, malformed, and blocked storage without throwing or inventing data', () => {
  const empty = buildDay(storage({}), '2026-11-30');
  assert.equal(empty.hasContent, false);
  assert.equal(empty.storageBlocked, false);
  assert.deepEqual(empty.warnings, []);

  const malformed = buildDay(storage({
    'daily-page': '{bad json',
    'tap-log': JSON.stringify([null, { t: 'x', ts: 'later' }, { t: 'x', ts: 0 }]),
    'tap-tags': JSON.stringify([]),
  }), '2026-11-30');
  assert.equal(malformed.hasContent, false);
  assert.equal(malformed.groups.length, 0);
  assert.deepEqual(malformed.warnings, ['daily', 'log', 'tags']);

  const blocked = buildDay({ getItem() { throw new Error('blocked'); } }, '2026-11-30');
  assert.equal(blocked.storageBlocked, true);
  assert.equal(blocked.hasContent, false);
});

test('keeps long records and unknown taps while skipping unsafe-shaped entries', () => {
  const long = 'A'.repeat(12000);
  const when = new Date(2026, 10, 30, 9).getTime();
  const model = buildDay(storage({
    'daily-page': JSON.stringify({
      days: {
        '2026-11-30': {
          notes: long,
          tasks: [
            { text: long, done: false },
            { text: '', done: false },
            null,
          ],
        },
      },
    }),
    'tap-log': JSON.stringify([{ t: 'gone', ts: when }]),
    'tap-tags': JSON.stringify({}),
  }), '2026-11-30');

  assert.equal(model.notes.length, 12000);
  assert.equal(model.tasks[0].text.length, 12000);
  assert.equal(model.groups[0].name, 'Removed sticker');
  assert.deepEqual(model.warnings, ['daily']);
});

test('page stays read-only, uses text nodes, and links the local experiments', () => {
  const page = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const daily = fs.readFileSync(path.join(__dirname, '..', 'daily', 'index.html'), 'utf8');
  const slip = fs.readFileSync(path.join(__dirname, '..', 'morning-slip', 'index.html'), 'utf8');

  assert.doesNotMatch(page, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|localStorage\s*\.setItem/);
  assert.doesNotMatch(page, /innerHTML/);
  assert.match(page, /@page/);
  assert.match(page, /Print \/ PDF/);
  assert.match(page, /Other ports, protocols, and hosts have separate storage/);
  assert.match(daily, /day-reissued/);
  assert.match(slip, /day-reissued/);
});
