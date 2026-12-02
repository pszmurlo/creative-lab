# Track 3: technical upgrades

Reviewed on 2 December 2026. Nothing is built yet. Recommended order:

1. **Shared GIF encoder.** Extract `encodeGif` from ASCII Mirror into a worker. It unlocks GIF export for Diorama turntables, Brick Block timelapses and Dither strips. Split ASCII Mirror's WebGL bloom into its own PR.
2. **Offline shell, kept small.** Persist map tiles (Diorama's tile cache is in memory only), serve HTML network-first, version the caches and cap tile storage. Check OpenFreeMap's caching terms first. Leave `share_target` for later. Self-hosted fonts (#191) come first. The unmerged `wip/morphogenesis` branch has a draft service worker and manifest that overlaps with this item.
3. **Copy PNG and iOS share.** One-click Copy PNG across the lab, and `navigator.share` with files. On Safari the clipboard write must start directly from the click.
4. **Later.** A cross-piece IndexedDB shelf, once two pieces need it. Compressed `#z=` share links that keep old links working.
5. **Deferred.** Thermal printers and plotter streaming, which can't be tested without the hardware. Phomemo printers over Bluetooth mostly don't use plain ESC/POS, and EBB and GRBL plotters use separate protocols.

Any shared code from this track must have at least two real consumers ([`.github/QUALITY.md`](../../.github/QUALITY.md)).
