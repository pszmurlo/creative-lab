# Plan: align the Creative Lab on visual excellence and novelty

> **Status, 2 December 2026:** Phases 1 (retire and merge) and 2 (`lab.css` foundation) are done. Phases 3–5 are not started. Where this plan assumes "engine to paper or object", rewrite it against [`.github/QUALITY.md`](../../.github/QUALITY.md), which is the current bar.

## Context
The PR critique ([`pr-review-2026-11-30.md`](pr-review-2026-11-30.md)) found two lab-wide problems.
- **Visual drift.** Every page re-styles the same chrome a little differently. There are 23 different h1 clamps and 9 hand-rolled stage-first grids, and the labels, selects, chips, frames, status lines and credits each come in 3–6 variants. The paper colour `#fbfaf6` is hard-coded on 5 pages, and print/dark handling is uneven.
- **Uneven novelty.** The novelty audit averages about 3.1/5. The real "engine → paper or object" pieces score 5 (Paper Sundial, Shadow Plotter, Scanimation, Punch-Card, Brick Block). Daily Page and Loader a Day score 1. Desk, Shared Hour, Moodboard, Poster Machine, ASCII Mirror and Life Almanac score 2.

Your decision: **retire the weakest, merge the duplicates, and sharpen the rest** so each surviving piece makes a meaningful contribution. You didn't answer the primitives or sequencing questions, so the plan uses my recommended defaults: opt-in primitives in lab.css, and foundation work first.

Rules carried over from the critique:
- One piece or one concern per PR.
- No shared code without two real consumers.
- No AI-generated imagery.
- Say each caveat once.
- Use lab tokens.
- Thumbnails are `thumbs/<slug>.webp` at 256×160.

## Phase 0: Baseline (prerequisite)
1. You merge the 11 fixed PRs in the review's order. Everything below builds on that main.
2. **Rendered audit.** The source-only pass couldn't render, so do it properly:
   - Contact sheets of every piece and the gallery: desktop and phone, light and dark, first viewport and full page, plus a montage of all `thumbs/*.webp`.
   - Use `playwright-cli` against a local `python3 -m http.server`, with `magick montage`.
   - Output goes to `docs/`-free scratch, nothing committed.
   - This becomes the "before" set for every later screenshot diff.

## Phase 1: Retire and merge (one PR each)
**Retire from the gallery** (1/5):
- Daily Page and Loader a Day.
- Remove their rows from `index.html`, and keep their numbers unused: gallery numbers are permanent, like museum accession numbers.
- The pages stay reachable by URL. Life Almanac, Morning Slip and #80's Desk task list still read and write the `daily-page` store, so Daily must keep working. Add one line on each page: "Retired from the gallery; still works."
- Its `.thumb` files stay unused. Drop #79's loader customizer from future investment.

**Merge duplicates.** In each merge, the absorbing piece gains a mode and the old URL becomes a stub. The stub carries `<meta http-equiv="refresh">` plus a link, keeps the `#hash` through a 3-line script, and has `noindex`.
- **Brick Room → Brick Block "Rooms" mode.** `brick-block/index.html` already loads `brick-room/models.js` and `render.js` (`brick-block/index.html:242-243`). Move the room models and the booklet entry under a mode switch.
- **Parking Calendar → Perfect Parking "Calendar" mode.** Same `parking/plot.js` and same subject. The calendar UI becomes a second view in `parking/index.html`, and #82's stroke-font export moves with it.
- **Desk Display → Morning Slip "Screen" view.** One daily brief, two outputs: a printed slip, or a kiosk/e-ink screen. Reuse Desk's e-ink and burn-in shift code (`desk/index.html:231,241`). Restyle it onto lab tokens: Desk is the last page without lab.css.

The gallery drops from 24 rows to 19. ASCII Mirror becomes a candidate later in Phase 4, if sharpening doesn't lift it.

## Phase 2: Design foundation in `lab.css` (opt-in, one PR)
Add without changing any page yet.
- **Type tokens:** `--fs-2xs 10px`, `--fs-xs 11px`, `--fs-sm 12px`, `--fs-md 14px`, `--fs-lg 16px`, `--fs-xl 26px`, `--fs-display 44px`, plus `--h1` families. Pick these after the Phase 0 sheets; don't force one clamp, since the big Tap Log and gallery h1s are deliberate.
- **Spacing tokens:** 4, 6, 8, 12, 16, 24, 32.
- **Colour tokens:** `--paper: #fbfaf6` (the print-preview paper used by 5 pages), and `--err` / `--ok` with dark values (Morning Slip and Life Almanac already define these locally).
- **Primitives** (opt-in classes), copied from the most common existing implementation:
  - `.stage-first`: from Shadow Plotter and Paper Sundial. Five pages already carry a "proposed for lab.css" comment.
  - `.lbl`, `.seg`, `.frame` (3px line), `.status` and `.errbox` (from Shadow Plotter's `.msg[data-state=error]`), `.note`, `.credit`.
  - Base `select` and text input.
- **Reduced motion:** a `prefers-reduced-motion` guard for lab.css's own button transition.

## Phase 3: Visual alignment pass (one PR per 3–4 pieces, grouped by family)
For each surviving piece, adopt the primitives, then fix what the contact sheets show:
- **Drift fixes from the CSS audit:**
  - duplicate button bases in daily, dither, morning-slip, shared-hour, tap, zine and poster-machine;
  - Poster Machine's `--field` drift;
  - Zine's `ul.pick` collides with lab's `.pick`, so rename it;
  - Moodboard's tray `.pick` override;
  - City Score's Play `aria-pressed`, whose label never changes;
  - hard-coded chrome colours mapped to tokens. Artwork palettes stay.
- **One primary per view:** Brick Block, Tap and Punch-Card each have 2–3.
- **Result-first on phone:** the artwork sits above the fold.
- **Dark mode:** paper previews use `var(--paper)` inside a `.frame`, so they read as a sheet, not a white slab.
- **Status, empty and offline states:** use the shared `.status` / `.errbox`.
- **Credits:** one `.credit` footer per piece.
- **Thumbnails:** reshoot all of them with one recipe: the result state, 1280×800, cropped to the artwork, 256×160 webp. Check them as one montage.

Families:
1. maps: Diorama, City Score, Shadow Plotter, Brick Block;
2. paper: Paper Sundial, Scanimation, Punch-Card, Perfect Parking;
3. camera and print: Dither, ASCII Mirror, Light Brush, Paintings;
4. daily data: Morning Slip, Shared Hour, Tap, Life Almanac;
5. feed: Poster Machine, Zine, Moodboard.

## Phase 4: Sharpen, one push-further PR per piece (each 1–3 days, reusing an existing engine)
Ranked by novelty gain. Do the 2/5 pieces first.

| Piece | Sharpening (engine, file) |
|---|---|
| Poster Machine | **Ink plates**: separate each poster into one 1-bit plate per ink for riso or screen printing (`dither()` in `dither/index.html`, `poster-machine/posters.js`) |
| Shared Hour | **Paper dial**: two concentric cut discs showing everyone's awake hours (`shared-hour/hours.js` `sharedHours`) |
| Moodboard | **Paint-chip card**: a printed swatch card with Lab values and mixing notes (`hexToLab`/`labToHex`, `moodboard/index.html:124-130`) |
| Diorama | **Layer-cut kit**: building footprints sliced per floor into stacked SVG cut layers (`clipPoly`, `diorama/osm.js:73`; `parking/plot.js`) |
| Morning Slip (+Screen) | **Solar curve**: today's sun-altitude curve on the slip (`solarPos`, `paper-sundial/index.html:158`) |
| City Score | **Plotted score**: the playhead sweep as a pen line over the block (`along`, `city-score/index.html:144`; `parking/plot.js`) |
| Life Almanac | **Fold-out**: make the zine the week's physical artefact, adding the Shared Hour paper dial as its centre spread. Otherwise it stays a print view, not a new idea |
| ASCII Mirror | **Thermal strip**: the glyph frame as a 1-bit receipt strip (`dither/index.html` receipt path). If it still reads as a toy, retire it |
| Dither | **Scanimated strip**: four 1-bit frames behind a barrier stripe (`scanimation/index.html:304-361`) |
| Light Brush | **Companion plot**: the same arcs as a pen plot (it already loads `parking/plot.js`) |
| Paintings | Land #60 Visual DNA, then rework #74 as a mode on top of it |
| Zine | **Scanimated cover**: six bookmarks as six barrier frames (`scanimation/index.html:304-361`) |
| Perfect Parking | **1:1 stencil**: the car outline at true scale (`parking/plot.js:14`) |
| Tap | Printable sticker sheet, landing as #84's Tap split (its inline QR) |
| 5/5 pieces | Small polish only: Scanimation calibration sheet, Punch-Card sprocket calibration, Paper Sundial date scale, Shadow Plotter acetate overlay, Brick Block 1:1 footprint baseplate. Each is optional and goes last |

**Solar maths:** extract it once, now that it has three consumers (Paper Sundial, Shadow Plotter, Morning Slip). Put it in a plain `solar.js` next to the pieces. No framework.

## Phase 5: Reworked PRs and new pieces land on the aligned base
- The 14 REWORK PRs get the Phase 2 primitives as their target look. Their briefs from the review carry over: #62 needs computed room art, #178 needs a print and dither fix, and so on.
- New-piece slots are numbered after #27. Ink Plates and Layer-Cut were absorbed above, so new directions must pass the bar test: a real engine with a physical outcome nobody else makes.

## Critical files
- `index.html` (gallery)
- `lab.css`
- the stubs `brick-room/`, `parking-calendar/`, `desk/`
- `brick-block/index.html`, `parking/index.html`, `morning-slip/index.html`
- each piece's `index.html` in Phases 3–4
- `thumbs/*.webp`
- a new `solar.js` (Phase 4)

## Verification (every PR)
- **Before and after contact sheets** of the touched pieces: desktop and phone, light and dark. Diff against the Phase 0 baseline and look at them.
- **Print:** print to PDF for any piece with a print output. Page count, size and true scale must match. Dark mode must print as ink on paper.
- **Merged pieces:**
  - The old URLs redirect and keep their hash.
  - Old shared links still open the right mode.
  - Life Almanac, Morning Slip and Desk data still flow, including from a retired Daily.
- **Touch and access:** 44px targets under coarse-pointer emulation, keyboard path, no console errors.
- **Tests:** run any shipped tests with `node --test`.
- **Publishing:** keep `review-fixes/` and scratch outputs uncommitted, because Pages publishes the repo.
