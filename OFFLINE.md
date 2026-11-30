# Offline lab

- `fonts/` holds the self-hosted typefaces (SIL Open Font License); no page requests Google Fonts.
- `sw.js` precaches every HTML page, stylesheet, script, font, thumbnail and manifest. It is cache-first for same-origin GETs, stores no user data, and falls back to `index.html` for offline navigations.
- After adding, renaming or changing assets, run `bun tools/build-sw.mjs` to regenerate the cache version and file list.
- Service workers require HTTP(S); on `file://` the pages still work, just without offline caching.

Verified in Chrome: after one online visit, the gallery and Dither Booth load and render from cache with the browser set to Offline.
