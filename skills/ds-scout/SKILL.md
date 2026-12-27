---
name: ds-scout
description: Research real website design systems and motion sites from a local multi-source catalog (Refero Styles, designdotmd.directory, getdesign.md, motionsites.ai). Use when a design brief needs reference sites, design tokens, color/typography direction, motion previews, or a DESIGN.md spec before building UI.
---

# ds-scout

Use `ds-scout` to find real website design systems and turn one into an implementation-ready specification.

## Workflow

1. Check the catalog before searching. Run `ds-scout status`. If it reports an empty catalog, run `ds-scout sync` (network, slow; syncs all sources), or `ds-scout sync --source <id>` for one source. If it is already populated, do not sync unless the user asks for fresh data.
2. Search from several angles. Use natural briefs and different vocabulary, then narrow with filters. Run at least two or three searches before settling on candidates; for example `ds-scout search "dark fintech dashboard" --limit 5`, then try terms like `fintech analytics dark`, or `--theme dark --video`. Search covers all sources by default; use `--source <id>` to focus one.
3. Read `source` and `type` in results: `style` (refero-styles, full design system), `design-md` (designdotmd has real DESIGN.md; getdesign has tokens only), `motion` (motionsites: metadata and preview video only, no color/typography tokens). `--theme` and `--industry` exclude entries that lack the field, so motionsites entries only appear when those filters are off; `--video` matches entries with a preview video.
4. Inspect and compare the shortlist. Use `ds-scout show <id> --sections "colors,typography,spacing,components,guidelines"` for targeted detail, `ds-scout show <id>` for the full record, and `ds-scout compare <id> <id>` for 2-4 finalists (same or mixed sources). Let the data decide; cite concrete tokens and patterns to the user.
5. Download media only when visual or motion fit matters. Check URLs with `ds-scout media <id>`, and download with `ds-scout media <id> --download <dir>` when you need to actually look at screenshots or preview videos. Do not download media by default.
6. Before building, export the spec with `ds-scout design-md <id> --out <file>`. Read the written file; never print a long DESIGN.md into the conversation. Follow its tokens, components, and Do/Don't guidance, and do not invent motion tokens the source does not provide. If `design-md` returns `no_design_md` (getdesign keeps markdown behind a paywall; motionsites has no DESIGN.md), build from `show <id>` tokens instead.

IDs accept a full ID, a unique prefix of at least 4 characters, or a source URL (refero style URL, designdotmd `/d/<slug>`, getdesign `/design-md/<slug>`, motionsites `/design/<slug>`).

If `ds-scout` is not on PATH, run `node bin/ds-scout.js <command>` from the ds-scout repo (or run `npm link` once; the package is private and not published to npm). `ds-scout --version` (or `-v`) prints the installed version.

## Cheat sheet

```sh
ds-scout status
ds-scout sync [--source <id>] [--refresh] [--limit N] [--concurrency N]
ds-scout search [query] [--source <id>] [--theme light|dark] [--industry <value>] [--video] [--limit N]
ds-scout show <id> [--sections "colors,typography,..."]
ds-scout compare <id> <id> [<id>...]
ds-scout media <id> [--download <dir>]
ds-scout design-md <id> [--out <file>]
ds-scout --version
```

Sources: `refero-styles`, `designdotmd`, `getdesign`, `motionsites`.

Data commands print one JSON document to stdout (except `design-md` without `--out`, which prints markdown). Errors print one JSON object to stderr in the form `{"error":{"code":"...","message":"...","hint":"..."}}` (`hint` is optional); exit code is 0 on success, 1 on data/runtime errors, and 2 on usage errors. `search` with zero matches still exits 0 and includes a `hint` field. For flags, section names, limits, and output shapes, read `ds-scout help <command>` or `ds-scout <command> --help` instead of guessing.
