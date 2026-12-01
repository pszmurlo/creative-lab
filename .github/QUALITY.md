# The Creative Lab bar

Every piece in the gallery has to earn its row. The reference pieces are **Paper Sundial, Shadow Plotter, Scanimation Studio, Punch-Card Box and Brick Block**. Each one has a real engine and a distinct artifact or view nobody else makes. A PR is measured against them, not against the average piece.

## The bar test (new pieces)

A new piece passes only if you can answer all three with a yes:

1. **Engine.** Does it compute something non-trivial (geometry, physics, signal, optics, layout), rather than fetch data and dress it up? "API → card" is not an engine.
2. **Form.** Does it produce something you'd want to keep, print, cut, fold, plot or look closely at — a physical artifact at true scale, or an unusual visual way of seeing something? A generic dashboard or feed fails.
3. **Nobody else.** Is the outcome distinct from every piece already in the gallery? A third way to print your day, or a second dither booth, fails.

A change to an existing piece passes if it deepens that piece's engine or form. A new mode on top of a strong piece is welcome. A feature bolted on beside it isn't.

## Scored before merge

Reviewers score each axis from 1 to 5. New pieces and new modes need **at least 4 on Innovation and Taste**, and **no score below 3**. Maintenance PRs (bug fixes, accessibility, `lab.css`, gallery, docs) skip the bar test and Innovation gate, and still need **3+ on Technical, Access, Craft and Taste** where applicable.

| | 3 is | 5 is |
|---|---|---|
| **Value** | useful once | something you come back to or give away |
| **Innovation** | a known idea done cleanly | an idea the lab, or the web, hasn't seen |
| **Taste** | on-brand, nothing jars | looks like it was always part of the lab |
| **Technical** | correct on the main path | correct at the edges: offline, bad input, DST, poles, huge or empty data |
| **Access** | keyboard path works, 44px targets | screen reader gets the result, not just the controls |
| **Craft** | no stray debug or dead code | every caveat said once, every pixel placed |

## Rules (each one comes from a PR that failed it)

1. **One piece or one concern per PR.** Bundles get split before review.
2. **No shared code without two real consumers.** Self-contained pages are the lab's strength. A `shared/` module that nothing loads won't be merged.
3. **Use the lab skin.** Link `lab.css` and the Anton / Space Mono font link. Use the tokens and primitives (`.stage-first`, `.seg`, `.frame`, `.status`, `.errbox`, `.credit`). Support dark mode, with paper previews as `var(--paper)` inside a `.frame`. Keep 44px touch targets. Override only what the piece needs.
4. **No generated imagery.** Imagery in the lab is computed, drawn or photographed by the visitor. No AI-generated photos, people or rooms, credited or not.
5. **Ports keep their types.** Copying a working engine from another piece is fine. Keep its types (a dither error buffer is signed) and its edge cases.
6. **Cross-piece storage is a contract.** If you read or write another piece's `localStorage` key, handle missing, old and corrupt data. Never drop fields you don't know.
7. **Print is a feature, not a fallback.** Print to PDF and check page count, true size and scale. Dark mode must print as ink on paper. Nothing important may sit inside a print-hidden container.
8. **Thumbnails** are `thumbs/<slug>.webp`, 256×160, showing the result state.
9. **Say each caveat once.** No legal-style disclaimers repeated on every panel.
10. **Repo files are published.** Pages deploys everything outside `.github/`, so keep scratch files, reports and patches out of commits.

## Evidence the PR must carry

- For UI changes and new pieces: screenshots of the result (desktop and phone, light and dark).
- A PDF or photo of the printed or plotted output, if the piece has one.
- What you checked at the edges, and what you couldn't check (iOS Safari, a real printer or plotter, a screen reader).

PRs that don't clear the bar are closed with the reason, or moved to draft with the `rework` label and a note on what would make them pass.
