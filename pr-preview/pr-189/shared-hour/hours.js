// Shared-hour maths for pages that read Shared Hour's saved people (localStorage 'shared-hour').
// Used by Morning Slip (slip and Screen views) and Life Almanac; Shared Hour itself has a fuller version for its dial.
(() => {
  // Minutes a zone is ahead of UTC right now
  function offset(zone, at = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(at).map(x => [x.type, x.value]));
    return Math.round((Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(at.getTime() / 60000) * 60000) / 60000);
  }
  const awake = (p, m) => { const h = ((m % 1440) + 1440) % 1440 / 60; return p.s > p.w ? h >= p.w && h < p.s : h >= p.w || h < p.s; };

  // { names, windows: [[startMin, endMin], ...] in your local day (end may pass 1440), windowNames, awakeAt, nowMin, current, left, next, wait, bestCount, total, partial } or null
  // windows hold the most people awake at once, split wherever the set of people awake changes, so the same
  // people are up for the whole of each window; when that is fewer than everyone, partial is true.
  // windowNames[i] lists who is awake in windows[i] (awakeAt(min) answers for any local minute)
  window.sharedHours = function (people) {
    if (!people) { try { people = JSON.parse(localStorage.getItem('shared-hour')) || []; } catch { people = []; } }
    if (!Array.isArray(people)) return null;
    people = people.filter(p => p && typeof p.n === 'string' && typeof p.z === 'string' && Number.isFinite(+p.w) && Number.isFinite(+p.s));
    if (people.length < 2) return null;
    const total = people.length;
    const me = offset(Intl.DateTimeFormat().resolvedOptions().timeZone);
    const rel = people.map(p => { try { return offset(p.z) - me; } catch { return 0; } });
    // Who is awake each minute, as a key of person indices ("0,2"), and how many
    const keys = new Array(1440), counts = new Uint16Array(1440);
    for (let m = 0; m < 1440; m++) {
      const up = [];
      for (let i = 0; i < total; i++) if (awake(people[i], m + rel[i])) up.push(i);
      keys[m] = up.join(); counts[m] = up.length;
    }
    let bestCount = 0;
    for (let m = 0; m < 1440; m++) if (counts[m] > bestCount) bestCount = counts[m];
    const hasOverlap = bestCount >= 2;
    const partial = hasOverlap && bestCount < total;
    const windows = [];
    if (hasOverlap) {
      // A window ends when the count drops or when someone else takes over (same count, different people)
      let s = -1;
      for (let m = 0; m <= 1440; m++) {
        const on = m < 1440 && counts[m] === bestCount;
        if (s >= 0 && (!on || keys[m] !== keys[s])) { windows.push([s, m]); s = -1; }
        if (on && s < 0) s = m;
      }
      // Join across midnight only when the same people are awake on both sides
      if (windows.length > 1 && windows[0][0] === 0 && windows.at(-1)[1] === 1440 && keys[0] === keys[1439]) {
        const f = windows.shift();
        windows.at(-1)[1] = 1440 + f[1];
      }
    }
    const awakeAt = min => people.filter((p, i) => awake(p, min + rel[i])).map(p => p.n);
    const windowNames = windows.map(w => awakeAt(w[0]));
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    const inside = w => (nowMin >= w[0] && nowMin < w[1]) || (nowMin + 1440 >= w[0] && nowMin + 1440 < w[1]);
    const current = windows.find(inside) || null;
    let next = null, wait = Infinity;
    for (const w of windows) { const d = (w[0] - nowMin + 1440) % 1440; if (!inside(w) && d < wait) { wait = d; next = w; } }
    return {
      names: people.map(p => p.n),
      windows,
      windowNames,
      awakeAt,
      nowMin,
      current,
      left: current ? (current[1] - nowMin + 1440) % 1440 || 1440 : 0,
      next,
      wait: next ? wait : 0,
      bestCount,
      total,
      partial,
    };
  };
})();
