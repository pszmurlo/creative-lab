# The Creative Lab bar

A piece earns its row by doing **one thing exceptionally well**. It can be visually stunning, take an unconventional approach, provoke a question that stays with the visitor, or demonstrate a remarkable technical feat. Any one is enough.

## The creative review

> Show me the moment, image, interaction, or result that earns this piece its place.

In Scanimation Studio, slide the striped sheet and a still print moves. In City Score, press Play to hear a building ring as the playhead crosses it. A still image can make its whole case in one frame. For other examples you can print or build, try Paper Sundial, Shadow Plotter, Punch-Card Box and Brick Block in the [gallery](https://pszmurlo.github.io/creative-lab/).

Before building a **new piece**, check the gallery: if an existing piece already does this, make it a mode of that piece.

For a **new mode**, show what someone can now do in the existing piece and why it belongs there. **Maintenance PRs** (bug fixes, accessibility, shared styles, gallery upkeep and docs) skip the creative prompt. Describe the problem and how you verified the change.

## Ready to ship

Check the main path and the edge cases the change introduces, such as an empty result or a denied camera permission. Controls must work from the keyboard. Give meaningful images and results a text equivalent that a screen reader can reach.

1. **One piece or one concern per PR.** Bundles get split before review.
2. **No shared code without two real consumers.** Self-contained pages are the lab's strength. A `shared/` module that nothing loads won't be merged.
3. **Use the lab skin for the interface.** Link `lab.css` and the Anton / Space Mono fonts. Use the tokens and primitives (`.stage-first`, `.seg`, `.frame`, `.status`, `.errbox`, `.credit`) for navigation, controls and status where they fit. Support dark mode, with paper previews as `var(--paper)` inside a `.frame`. Keep 44px touch targets. Choose the artwork’s type, palette and composition to serve its idea.
4. **Give graphics a purpose.** Drawn, photographed, computed, sourced and AI-generated imagery is welcome when its symbolism, subject or composition contributes to the piece. A tide mark across a family portrait can show what a flood level meant to one household. If a generic placeholder would say just as much, cut the graphic. Credit sourced images according to their licence.
5. **Ports keep their types.** Copying a working engine from another piece is fine. Keep its types (a dither error buffer is signed) and its edge cases.
6. **Cross-piece storage is a contract.** If you read or write another piece's `localStorage` key, handle missing, old and corrupt data. Never drop fields you don't know.
7. **Verify printable output.** When adding or changing it, print to PDF and check page count, true size and scale. Dark mode must print as ink on paper. Keep essential output clear of print-hidden containers.
8. **Thumbnails** are `thumbs/<slug>.webp`, 256×160, showing the result state.
9. **Say each caveat once.** No legal-style disclaimers repeated on every panel.
10. **Repo files are published.** Pages deploys everything outside `.github/`, so keep scratch files, reports and patches out of commits.

## Evidence the PR must carry

- Use a still, a short clip, an audio sample, a print, or a few steps in the PR preview to show what earns a piece or mode its place.
- For UI changes, include screenshots of the result on desktop and phone in light and dark.
- For new or changed print or plot output, include a PDF or photo.
- Record the edge cases you tried and what you couldn’t check, such as iOS Safari, a physical plotter or a screen reader.

PRs that don't clear the bar are closed with the reason, or moved to draft with the `rework` label and a note on what would make them pass.
