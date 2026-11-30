# Shared print primitives

`shared/print.js` provides dependency-free print helpers for Creative Lab experiments.

## Includes
- Unit conversion: mm/inch/px/pt helpers, paper constants.
- Receipt helpers: `receiptDots(widthMm, dpi)`.
- SVG crop/registration marks: `cropMarksSvg(...)`.
- 1-bit raster conversion: `toMonoRaster(imageData, {threshold, invert})`.
- ESC/POS raster command builder: `escposRaster(imageData, opts)` and `chunkBytes`.

## Notes
- ESC/POS output targets common raster-capable receipt printers; always test with real hardware.
- Web Serial/WebUSB transport and permission flow should remain in the experiment, behind capability checks.
- Keep output deterministic for the same input.
