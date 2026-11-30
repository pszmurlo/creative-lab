# Browser Fossils

A Browser Fossil is a small, local JSON artifact that records the versioned state needed to reconstruct a Creative Lab output. It contains data, never executable code, fetched assets, screenshots, or rendered SVG/audio bytes.

## Version 1 envelope

```json
{
  "format": "creative-lab/fossil",
  "version": 1,
  "app": {
    "id": "perfect-parking",
    "version": 1
  },
  "metadata": {
    "title": "Perfect Parking · grid · A3 · seed 1",
    "createdAt": "2026-11-30T12:34:56.000Z"
  },
  "state": {
    "layout": "grid",
    "paper": "A3",
    "pens": 2,
    "ghosts": 14,
    "count": 12,
    "seed": 1
  }
}
```

The envelope version governs the container. The app version identifies the state contract and rendering semantics for that experiment. Every object uses a closed schema: unknown, missing, mistyped, out-of-range, or cross-app fields are rejected. Values are copied into a new canonical object before changing the page.

## Share formats

- JSON files end in `.fossil.json` and use the envelope above.
- A fossil URL uses `#fossil=<payload>`.
- `u1.<base64url>` is UTF-8 JSON.
- `g1.<base64url>` is gzip-compressed UTF-8 JSON and is used when it is smaller. Raw URLs work in browsers without CompressionStream.

The existing Perfect Parking direct URLs (`#layout=…&paper=…&pens=…&ghosts=…&count=…&seed=…`) remain supported.

## Limits and compatibility

Version 1 readers accept exactly envelope version 1 and known app versions. Older unsupported and newer future versions fail with a clear error rather than being guessed or migrated. Legacy direct URLs are normalized using their existing defaults, ranges, and enum fallback behavior.

Input is processed entirely in the browser. Limits are enforced before JSON parsing or state mutation: 16 KiB files, 8 KiB JSON payloads, 3 KiB encoded payloads, 4,096-character fragments, and 128 UTF-8-byte titles. Compressed input is consumed incrementally and cancelled if expansion exceeds 8 KiB.

Fossils are not signed, encrypted, private, or proof of authenticity. A URL visibly contains its state and should not be used for secrets. Copying or downloading is explicit, and no backend, analytics, storage upload, imported markup, or dynamic code is used.

## Tests

Run the deterministic codec and Perfect Parking rendering checks with:

```sh
node --test tests/browser-fossils.test.cjs
```
