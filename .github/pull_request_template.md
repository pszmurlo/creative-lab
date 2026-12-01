<!-- Read .github/QUALITY.md first. PRs that don't clear the bar are closed or moved to draft with the `rework` label. -->

## What it is

<!-- One piece or one concern. If this does two things, split it. -->

## Bar test (new pieces / new modes)

- **Engine:** <!-- what it computes -->
- **Form:** <!-- what you print, cut, plot, keep or see in an unusual way -->
- **Nobody else:** <!-- why no existing piece already does this -->

## Weakest spot

<!-- Honest check against .github/QUALITY.md: which axis or edge case is weakest, or what trade-off did you accept? -->

## Checklist

- [ ] One piece or one concern
- [ ] `lab.css` + Anton / Space Mono; tokens and primitives, dark mode, 44px targets *(UI)*
- [ ] No generated imagery; no new `shared/` code without a second consumer
- [ ] Cross-piece storage keys handle missing, old and corrupt data *(if applicable)*
- [ ] Printed to PDF: page count, true size, dark mode prints as ink on paper *(if printable)*
- [ ] `thumbs/<slug>.webp` at 256×160, result state *(new pieces)*
- [ ] No console errors; keyboard path works *(UI)*

## Evidence

<!-- UI / new pieces: screenshots (desktop + phone, light + dark) and PDF/photo if printable. All PRs: edge cases checked, and what you couldn't test (iOS Safari, printer/plotter, screen reader). -->
