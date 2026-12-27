# ADR 0003: Multi-source catalog

- Status: Accepted
- Date: 2026-12-27

## Context

v0 implemented only Refero Styles. We added three more public design/motion catalogs: designdotmd.directory, getdesign.md, and motionsites.ai. They differ in what they expose: Refero and designdotmd publish full design systems and markdown, getdesign publishes structured design tokens but keeps `DESIGN.md` behind a paywall, and motionsites publishes motion-site metadata and preview media with no public prompt or code. Query commands and storage must work across all of them without site-specific HTML leaking into search, show, compare, media, or design-md.

## Decision

- **Adapter boundary.** Each source lives in `src/extract/<source>.js` and exports an adapter `{id, name, siteUrl, sourceUrl, robotsUrl, rateLimitMs, indexLabel, itemNoun, urlHint, discover, extract, parseUrl}` registered in `src/adapters.js`. Generic `syncSource`/`syncSources` in `src/sync.js` handles discovery, robots.txt checks, lastmod-based skip, retries, rate limiting, atomic writes, and catalog rebuild. Shared helpers live in `src/extract/` (`tsr-stream.js`, `color.js`).
- **Storage.** Per-source directories under `home/sources/<source>/` with the same manifest/catalog/index/records/markdown layout as v0. Existing Refero catalogs stay readable without migration.
- **IDs.** Source-specific prefixes keep IDs globally unique: `ddm-<slug>` (designdotmd), `gdm-<slug>` (getdesign), `ms-<slug>` (motionsites); Refero keeps UUIDs. Non-UUID IDs use the full ID as `shortId`. URL parsing for IDs is delegated to each adapter's `parseUrl`.
- **Record types.** Every record, catalog entry, and search result carries `source` and `type`: `style` (refero-styles), `design-md` (designdotmd, getdesign), `motion` (motionsites). Records fill the common schema; fields a source does not provide are `null`, `[]`, or `{}`, never invented. Motion records have no colour or typography tokens.
- **Sync.** `sync --source <id>` syncs one source; `sync` without `--source` syncs all sources in order, and a failing source keeps its prior data and is reported in `{sources:[...]}`. `--limit` applies per source. Per-request pacing is `rateLimitMs` per adapter (designdotmd 100 ms, getdesign 150 ms, motionsites 120 ms) with the same honest User-Agent and retry policy as Refero.
- **Search.** Defaults to all sources; `--source <id>` restricts to one. `--theme` and `--industry` match only entries that have the field, so entries with `theme: null` or `industry: ""` are excluded when those filters are used. `--video` matches only entries with a preview video URL. Source keywords (`source.keywords`, e.g. motionsites kind/category/tags) participate in ranking.
- **Honest gaps.** getdesign raw `DESIGN.md` is paywalled (MCP/Pass) and is not fetched or bypassed; `design-md` returns `no_design_md` for those records. motionsites prompts and code are not public; only metadata, preview video, and poster are stored. designdotmd private `/p/<token>` pages are skipped.
- **designdotmd discovery/extraction.** Discovery uses the JSON API `/api/designs`; records are built from `/api/designs/<slug>.md` (YAML frontmatter + markdown sections). Theme is inferred from surface/neutral colours via `src/extract/color.js` when a parseable palette exists, otherwise `null`.
- **TSR pages.** getdesign and motionsites detail pages embed TanStack Start TSR loader data; `src/extract/tsr-stream.js` extracts the router payload and each extractor normalises its `l` object. getdesign discovery pages the registry at `/design-md?page=N` until no next link or the page yields no slugs.

## Consequences

- New sources require one extractor module, one adapter registration, fixtures, and tests; query commands stay unchanged.
- Search results widen across types; agents must check `type` before assuming colour/typography/markdown exist.
- Some sources cannot supply `DESIGN.md` or design tokens; the CLI reports honest errors and partial records instead of fabricating data.
- Old `~/.ds-scout` Refero data continues to work because the per-source path matches v0.
