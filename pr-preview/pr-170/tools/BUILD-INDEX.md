# Gallery index and catalog

Each experiment folder has a small `manifest.json`: `number`, `dir`, `name`, `desc`, `tag`, `thumb` and an optional `recipe` object for print materials.

```sh
bun tools/build-index.mjs            # rebuild index.html and shared/catalog.js
bun tools/build-index.mjs --check    # validate manifests, thumbs and generated files
```

The generator keeps the gallery in numeric order (newest first), refuses duplicate numbers, missing folders, missing thumbs and malformed manifests, and writes `shared/catalog.js` for pages such as the Lab Museum. Adding a piece means adding a folder, a manifest and a thumbnail — no hand-editing of the index.

This file is separate from `README.md` (the bookmark ingest docs) so the two tools can land in independent pull requests.
