(function () {
  'use strict';
  /* One small, dependency-free description of the personal data the lab keeps in this browser.
     Pages keep reading their own keys; this module only inventories, moves and removes them. */
  var VERSION = 1;
  var day = function (ts) {
    var d = new Date(ts);
    if (isNaN(d)) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  var STORES = [
    { key: 'daily-page', label: 'Daily Page', kind: 'object', about: 'One note and task list per local day.',
      summarize: function (v) { var n = Object.keys((v && v.days) || {}).length; return n + (n === 1 ? ' day' : ' days'); },
      latest: function (v) { var ks = Object.keys((v && v.days) || {}).sort(); return ks.length ? ks[ks.length - 1] : ''; } },
    { key: 'tap-log', label: 'Tap Log', kind: 'array', about: 'Timestamped NFC sticker taps.',
      summarize: function (v) { return (v ? v.length : 0) + (v && v.length === 1 ? ' tap' : ' taps'); },
      latest: function (v) { var t = v && v.length ? +v[v.length - 1].ts : 0; return t ? day(t) : ''; } },
    { key: 'tap-tags', label: 'Tap stickers', kind: 'object', about: 'Sticker names, notes, links and playlists.',
      summarize: function (v) { var n = Object.keys(v || {}).length; return n + (n === 1 ? ' sticker' : ' stickers'); },
      latest: function () { return ''; } },
    { key: 'shared-hour', label: 'Shared Hour', kind: 'array', about: 'People and waking hours used to find a shared time.',
      summarize: function (v) { return (v ? v.length : 0) + (v && v.length === 1 ? ' person' : ' people'); },
      latest: function () { return ''; } },
    { key: 'morning-slip', label: 'Morning Slip', kind: 'object', about: 'Receipt paper width, place and section choices.',
      summarize: function (v) { return v && v.paper ? v.paper + ' mm paper' : 'settings'; },
      latest: function () { return ''; } }
  ];
  function read(key) {
    try { var raw = localStorage.getItem(key); return raw === null ? null : JSON.parse(raw); }
    catch (e) { return null; }
  }
  function rawValue(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
  function matches(v, kind) {
    if (kind === 'array') return Array.isArray(v);
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function inventory() {
    return STORES.map(function (s) {
      var raw = rawValue(s.key), v = raw === null ? null : read(s.key), info = {
        key: s.key, label: s.label, about: s.about, present: raw !== null,
        records: '—', latest: '', bytes: raw ? new Blob([raw]).size : 0, broken: false
      };
      if (raw !== null && !matches(v, s.kind)) { info.broken = true; info.records = 'unreadable'; return info; }
      if (v !== null) { info.records = s.summarize(v); info.latest = s.latest(v); }
      return info;
    });
  }
  function exportAll() {
    var data = {};
    STORES.forEach(function (s) { var v = read(s.key); if (v !== null) data[s.key] = v; });
    return { format: 'lab-passport', version: VERSION, exportedAt: new Date().toISOString(), data: data };
  }
  function validate(doc) {
    if (!doc || typeof doc !== 'object' || doc.format !== 'lab-passport') return 'Not a Lab Passport export.';
    if (doc.version !== VERSION) return 'Unsupported version: ' + doc.version + '. This page reads version ' + VERSION + '.';
    if (!doc.data || typeof doc.data !== 'object' || Array.isArray(doc.data)) return 'Missing export data.';
    var keys = Object.keys(doc.data);
    for (var i = 0; i < keys.length; i++) {
      var s = STORES.filter(function (x) { return x.key === keys[i]; })[0];
      if (!s) return 'Unknown store in export: ' + keys[i] + '.';
      if (!matches(doc.data[keys[i]], s.kind)) return 'Wrong data shape for ' + s.label + '.';
    }
    return '';
  }
  function merge(a, b) {
    if (Array.isArray(a) && Array.isArray(b)) {
      var seen = Object.create(null), out = [];
      a.concat(b).forEach(function (item) {
        var k = JSON.stringify(item);
        if (!seen[k]) { seen[k] = true; out.push(item); }
      });
      return out;
    }
    var o = {};
    Object.keys(a || {}).forEach(function (k) { o[k] = a[k]; });
    Object.keys(b || {}).forEach(function (k) { o[k] = b[k]; });
    return o;
  }
  function importAll(doc, mode) {
    var error = validate(doc);
    if (error) return { ok: false, error: error };
    var keys = Object.keys(doc.data), prepared = {}, originals = {};
    keys.forEach(function (k) {
      var old = rawValue(k);
      if (old !== null) originals[k] = old;
      var current = old === null ? null : read(k);
      prepared[k] = mode === 'merge' && current !== null ? merge(current, doc.data[k]) : doc.data[k];
    });
    var written = [];
    try {
      keys.forEach(function (k) {
        localStorage.setItem(k, JSON.stringify(prepared[k]));
        written.push(k);
      });
    } catch (e) {
      written.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(originals, k)) localStorage.setItem(k, originals[k]);
        else localStorage.removeItem(k);
      });
      return { ok: false, error: 'Browser storage refused the import; nothing was changed.' };
    }
    return { ok: true, keys: keys };
  }
  function wipe() {
    var removed = [];
    STORES.forEach(function (s) {
      if (rawValue(s.key) !== null) { removed.push(s.label); try { localStorage.removeItem(s.key); } catch (e) {} }
    });
    return removed;
  }
  window.LabData = { VERSION: VERSION, STORES: STORES, read: read, inventory: inventory,
                     exportAll: exportAll, validate: validate, importAll: importAll, wipe: wipe };
})();
