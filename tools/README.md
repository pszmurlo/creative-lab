# Bookmark ingest

`poster-machine/bookmarks.js` is the single feed for Poster Machine, Bookmark Zine, Life Almanac, Bookmark Oracle and Idea Dice. This script regenerates it from an export instead of asking an agent to rewrite the file by hand.

## Usage

```sh
bun tools/ingest-bookmarks.mjs --in path/to/x-export.json --dry-run
bun tools/ingest-bookmarks.mjs --in path/to/x-export.json
```

Accepted inputs:

- **JSON** — an array of posts, or an object with `bookmarks`, `tweets`, `likes`, `items` or `data` as an array.
- **NDJSON / JSONL** — one JSON object per line.
- **CSV** — a header row with any of `text`, `handle`/`author`/`username`, `date`/`created_at`, `url`/`id`.

Keys accepted for each field:

| Field | Keys (first match wins) |
|---|---|
| Text | `text`, `full_text`, `note`, `content` |
| Handle | `handle`, `username`, `author`, `screen_name`, `name`, `user` |
| Name | `name`, `display_name`, `authorName` |
| Date | `date`, `created_at`, `createdAt`, `timestamp`, `time` |
| URL | `url`, `tweet_url`, `link`, `status_url`, or `id` plus handle |

The script is offline, takes no credentials, never invents a missing field, and reports every row it skips. Rows without text, a usable date or a status URL/id are skipped; duplicates are dropped by status URL. Output is sorted newest first and written in the existing `window.BOOKMARKS_CAPTURED` / `window.BOOKMARKS` shape.

`tools/sample-bookmarks.json` is an explicitly invented sample for testing the format:

```sh
bun tools/ingest-bookmarks.mjs --in tools/sample-bookmarks.json --dry-run
```

Use `--out` to write somewhere other than `poster-machine/bookmarks.js`. Nothing is written on a dry run or when zero rows survive.
