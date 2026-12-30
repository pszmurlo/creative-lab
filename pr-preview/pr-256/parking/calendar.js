/* Parking Calendar: the Calendar view of Perfect Parking (parking/index.html).
   Twelve month sheets, each drawn by plot.js and seeded by its date, with the month's dates under the plot.
   On screen and in print the type is Anton and Space Mono; the downloaded SVGs use single-stroke paths only.
   Scoped in one object so its names don't collide with the page's own script; needs plot.js loaded first. */
const ParkingCalendar = (() => {
  const LAYOUTS = ['rosette', 'grid', 'street'];
  const now = new Date();
  const DEFAULT_YEAR = now.getFullYear() + (now.getMonth() >= 9 ? 1 : 0);
  const YEARS = Array.from({ length: 6 }, (_, i) => now.getFullYear() - 1 + i);
  const LANGS = [['en-GB', 'English'], ['pl-PL', 'Polski'], ['de-DE', 'Deutsch'], ['fr-FR', 'Français'], ['es-ES', 'Español']];
  const DEFAULT_LANG = 'en-GB';
  const own = { year: DEFAULT_YEAR, lang: DEFAULT_LANG };
  let page = null; // { $, shared (paper, pens), plotHref(o) } from init()

  // Everything a month sheet depends on: the calendar's own year and language plus the page's paper and pens
  const settings = () => ({ year: own.year, lang: own.lang, paper: page.shared.paper, pens: page.shared.pens });

  // Month m (0-11): layout and car count rotate through the year; the seed is the date itself
  function monthPlot(year, m, paper, pens) {
    const [PW, PH] = PAPERS[paper], M = PW * .085;
    const layout = LAYOUTS[m % 3];
    const count = layout === 'rosette' ? 8 + (m % 5) * 2 : layout === 'grid' ? 4 + (m % 2) * 2 : 6;
    const o = { layout, paper, pens, ghosts: 12, count, seed: year * 100 + m + 1,
                area: { x: M, y: M, w: PW - 2 * M, h: PH * .6 - M } };
    return { o, r: build(o) };
  }

  // Screen and print: month name, weekday row, dates (Monday first) as <text> in Anton and Space Mono; Sundays go on pen 2
  function calendarTextLayer(year, m, paper, s) {
    // k scales type by the tighter side, so A4 and A3 (same ratio) are unchanged and the 30 cm square doesn't grow its type into the plot
    const [PW, PH] = PAPERS[paper], M = PW * .085, k = Math.min(PW / 210, PH / 297);
    const ink2 = s.pens === 1 ? '#111' : '#e8341c';
    const monthName = new Intl.DateTimeFormat(s.lang, { month: 'long' }).format(new Date(year, m, 1));
    const days = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(s.lang, { weekday: 'short' }).format(new Date(2024, 0, 1 + i))); // 1 Jan 2024 was a Monday
    const top = PH * .64, gridTop = top + 18 * k, cw = (PW - 2 * M) / 7, rows = 6, rh = (PH - M - gridTop) / rows;
    const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    let pen1 = '', pen2 = '';
    pen1 += `<text x="${M}" y="${top}" font-family="Anton, Impact, sans-serif" font-size="${17 * k}">${esc(monthName.toUpperCase())}</text>`;
    pen1 += `<text x="${PW - M}" y="${top}" text-anchor="end" font-family="Space Mono, monospace" font-weight="700" font-size="${6 * k}">${year}</text>`;
    pen1 += `<path d="M${M} ${top + 4 * k}H${PW - M}" fill="none" stroke="#111" stroke-width="${.5 * k}"/>`;
    days.forEach((dy, i) => {
      const t = `<text x="${M + i * cw}" y="${top + 14 * k}" font-family="Space Mono, monospace" font-size="${3.2 * k}">${esc(dy.replace('.', '').toUpperCase())}</text>`;
      if (i === 6) pen2 += t; else pen1 += t;
    });
    const first = (new Date(year, m, 1).getDay() + 6) % 7, n = new Date(year, m + 1, 0).getDate();
    for (let day = 1; day <= n; day++) {
      const idx = first + day - 1, col = idx % 7, row = Math.floor(idx / 7);
      const t = `<text x="${M + col * cw}" y="${gridTop + row * rh + 6 * k}" font-family="Space Mono, monospace" font-size="${6 * k}">${day}</text>`;
      if (col === 6) pen2 += t; else pen1 += t;
    }
    return `<g id="calendar" inkscape:groupmode="layer" inkscape:label="4 calendar" fill="#111">${pen1}</g>`
         + `<g id="calendar-sundays" inkscape:groupmode="layer" inkscape:label="5 calendar sundays" fill="${ink2}">${pen2}</g>`;
  }

  // Plotter SVG only: the same layout as single-stroke polylines (zero <text> elements)
  function calendarPaths(year, m, paper, lang) {
    const [PW, PH] = PAPERS[paper], M = PW * .085, k = Math.min(PW / 210, PH / 297);
    const monthName = new Intl.DateTimeFormat(lang, { month: 'long' }).format(new Date(year, m, 1)).toUpperCase();
    const days = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(new Date(2024, 0, 1 + i)).replace(/\./g, '').toUpperCase()); // 1 Jan 2024 was a Monday
    const top = PH * .64, gridTop = top + 18 * k, cw = (PW - 2 * M) / 7, rows = 6, rh = (PH - M - gridTop) / rows;

    const yearStr = String(year);
    const yearW = measureVectorText(yearStr, 6 * k);
    const maxTitleW = Math.max(20, PW - 2 * M - yearW - 6 * k);
    const title = vectorText(monthName, M, top, 17 * k, { scaleX: .86, maxWidth: maxTitleW });
    const yearStrokes = vectorText(yearStr, PW - M, top, 6 * k, { align: 'right' });
    const rule = [[[M, top + 4 * k], [PW - M, top + 4 * k]]];

    const bodyPen1 = [];
    const sunPen2 = [];
    days.forEach((dayLabel, i) => {
      const strokes = vectorText(dayLabel, M + i * cw, top + 14 * k, 3.2 * k, { maxWidth: cw - 2 * k });
      if (i === 6) sunPen2.push(...strokes); else bodyPen1.push(...strokes);
    });
    const first = (new Date(year, m, 1).getDay() + 6) % 7, n = new Date(year, m + 1, 0).getDate();
    for (let day = 1; day <= n; day++) {
      const idx = first + day - 1, col = idx % 7, row = Math.floor(idx / 7);
      const strokes = vectorText(String(day), M + col * cw, gridTop + row * rh + 6 * k, 6 * k);
      if (col === 6) sunPen2.push(...strokes); else bodyPen1.push(...strokes);
    }
    return { k, title, yearStrokes, rule, bodyPen1, sunPen2 };
  }

  // Plotter SVG only: 4 calendar (pen 1) and 5 calendar sundays (pen 2) as ordered single-stroke <path>s
  function calendarStrokeLayer(year, m, paper, s) {
    const { k, title, yearStrokes, rule, bodyPen1, sunPen2 } = calendarPaths(year, m, paper, s.lang);
    const ink2 = s.pens === 1 ? '#111' : '#e8341c';
    const swTitle = (.58 * k).toFixed(2);
    const swYear = (.42 * k).toFixed(2);
    const swRule = (.5 * k).toFixed(2);
    const swBody = (.35 * k).toFixed(2);

    const rawPen1 = [...title, ...yearStrokes, ...rule, ...bodyPen1];
    const rawBefore = penUpDistance(rawPen1) + penUpDistance(sunPen2);
    const titleP = optimizePaths(title);
    let cur = titleP.length ? titleP[titleP.length - 1].at(-1) : [0, 0];
    const yearP = optimizePaths(yearStrokes, cur);
    cur = yearP.length ? yearP[yearP.length - 1].at(-1) : cur;
    const ruleP = optimizePaths(rule, cur);
    cur = ruleP.length ? ruleP[ruleP.length - 1].at(-1) : cur;
    const bodyP = optimizePaths(bodyPen1, cur);
    const sunP = optimizePaths(sunPen2);
    const optAfter = penUpDistance([...titleP, ...yearP, ...ruleP, ...bodyP]) + penUpDistance(sunP);

    const pathsWithWidth = (lines, sw) => lines.map(l => `<path d="${d(l)}" stroke-width="${sw}"/>`).join('');
    const pathsDefault = lines => lines.map(l => `<path d="${d(l)}"/>`).join('');
    const pen1Markup = pathsWithWidth(titleP, swTitle) + pathsWithWidth(yearP, swYear) + pathsWithWidth(ruleP, swRule) + pathsDefault(bodyP);
    const pen2Markup = pathsDefault(sunP);

    const markup = `<g id="calendar" inkscape:groupmode="layer" inkscape:label="4 calendar" fill="none" stroke="#111" stroke-width="${swBody}" stroke-linecap="round" stroke-linejoin="round">${pen1Markup}</g>`
      + `<g id="calendar-sundays" inkscape:groupmode="layer" inkscape:label="5 calendar sundays" fill="none" stroke="${ink2}" stroke-width="${swBody}" stroke-linecap="round" stroke-linejoin="round">${pen2Markup}</g>`;

    return { markup, before: rawBefore, after: optAfter };
  }

  // plotter = false: the on-screen and printed sheet, with type in Anton and Space Mono.
  // plotter = true: the downloaded SVG, all single-stroke paths in nearest-neighbour order.
  // s: the settings to draw with (defaults to the live settings; the 12-sheet batch passes a snapshot).
  function buildMonthSvg(m, plotter = false, s = settings()) {
    const { o, r } = monthPlot(s.year, m, s.paper, s.pens);
    const fmt = new Intl.DateTimeFormat(s.lang, { month: 'long' });
    const label = fmt.format(new Date(s.year, m, 1));
    const named = markup => markup.replace('role="img" aria-label="Plot of', `role="img" aria-label="${label} ${s.year}: plot of`);
    if (!plotter) return { o, r, label, markup: named(svg(r, o, calendarTextLayer(s.year, m, s.paper, s))) };
    const cal = calendarStrokeLayer(s.year, m, s.paper, s);
    const rawLabels = labelPaths(r);
    const plotBefore = penUpDistance(r.pen1) + penUpDistance(r.pen2) + penUpDistance(rawLabels);
    const opt = optimizePlot(r);
    const markup = named(svg(r, o, cal.markup, { optimized: opt }));
    const before = plotBefore + cal.before;
    const after = opt.after + cal.after;
    const savedPct = before > 0 ? Math.max(0, (before - after) / before * 100) : 0;
    return { o, r, label, markup, before, after, savedPct };
  }

  /* ---------- Persistent 12-sheet DOM (never replaceChildren, preserves keyboard focus) ---------- */
  const cards = [];
  function initCards() {
    const container = page.$('cal-sheets');
    for (let m = 0; m < 12; m++) {
      const fig = document.createElement('figure');
      fig.className = 'sheet';
      const paperDiv = document.createElement('div');
      paperDiv.className = 'paper frame';
      const cap = document.createElement('figcaption');
      const titleSpan = document.createElement('span');
      const actions = document.createElement('span');
      actions.className = 'sheet-actions';
      const openLink = document.createElement('a');
      openLink.className = 'btn';
      openLink.textContent = 'Sheet';
      const dlBtn = document.createElement('button');
      dlBtn.type = 'button';
      dlBtn.textContent = 'SVG';
      dlBtn.onclick = () => download(m);
      actions.append(openLink, dlBtn);
      cap.append(titleSpan, actions);
      fig.append(paperDiv, cap);
      container.append(fig);
      cards.push({ fig, paperDiv, titleSpan, openLink, dlBtn });
    }
  }

  function render() {
    page.$('cal-year').value = own.year;
    page.$('cal-lang').value = own.lang;
    for (let m = 0; m < 12; m++) {
      const { o, label, markup } = buildMonthSvg(m);
      const card = cards[m];
      card.paperDiv.innerHTML = markup;
      card.titleSpan.textContent = `${label} · ${o.layout} · ${o.count} cars`;
      card.openLink.href = page.plotHref(o); // the single-sheet view, set to this month's drawing
      card.openLink.setAttribute('aria-label', `Open ${label} as a single sheet`);
      card.dlBtn.setAttribute('aria-label', `Download ${label} as SVG`);
    }
  }

  function download(m, s = settings()) {
    const res = buildMonthSvg(m, true, s);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([res.markup], { type: 'image/svg+xml' }));
    a.download = `parking-calendar-${s.year}-${String(m + 1).padStart(2, '0')}.svg`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    page.$('cal-status').innerHTML = `Exported <b>${res.label} ${s.year}</b> · pen-up travel <b>−${res.savedPct.toFixed(0)}%</b> (${(res.before / 1000).toFixed(1)}→${(res.after / 1000).toFixed(1)} m)`;
    return res;
  }

  async function downloadAll() {
    const snap = settings(); // changing the year or paper mid-batch must not mix two calendars
    let totBefore = 0, totAfter = 0;
    for (let m = 0; m < 12; m++) {
      const res = download(m, snap);
      totBefore += res.before; totAfter += res.after;
      await new Promise(r => setTimeout(r, 350));
    }
    const pct = totBefore > 0 ? Math.max(0, (totBefore - totAfter) / totBefore * 100) : 0;
    page.$('cal-status').innerHTML = `Exported <b>12 sheets (${snap.year})</b> · total pen-up travel <b>−${pct.toFixed(0)}%</b> (${(totBefore / 1000).toFixed(1)}→${(totAfter / 1000).toFixed(1)} m)`;
  }

  /* ---------- Hash keys: year and lang (paper and pens belong to the page) ---------- */
  function read(params) {
    const yr = Number(params.get('year'));
    own.year = YEARS.includes(yr) ? yr : DEFAULT_YEAR;
    const lang = params.get('lang');
    own.lang = LANGS.some(([v]) => v === lang) ? lang : DEFAULT_LANG;
  }
  const params = () => ({ year: own.year, lang: own.lang });
  const isDefault = () => own.year === DEFAULT_YEAR && own.lang === DEFAULT_LANG;

  // deps: { $, shared, plotHref(o), onChange() }; onChange re-renders the page and writes the hash
  function init(deps) {
    page = deps;
    for (const y of YEARS) page.$('cal-year').add(new Option(y, y));
    for (const [v, label] of LANGS) page.$('cal-lang').add(new Option(label, v));
    page.$('cal-year').onchange = e => { own.year = +e.target.value; page.onChange(); };
    page.$('cal-lang').onchange = e => { own.lang = e.target.value; page.onChange(); };
    page.$('cal-print').onclick = () => print();
    page.$('cal-all').onclick = downloadAll;
    initCards();
  }

  return { init, render, read, params, isDefault, monthPlot, download };
})();
