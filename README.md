# ds-scout

A zero-dependency Node.js 22+ CLI for researching real website design systems and motion sites from a local, synced catalog of [Refero Styles](https://styles.refero.design), [designdotmd.directory](https://designdotmd.directory), [getdesign.md](https://getdesign.md), and [motionsites.ai](https://motionsites.ai). Agents use it to search, inspect, compare, download reference media, and export a style's `DESIGN.md` before building UI.

Requires Node.js 22 or newer. No runtime dependencies and no build step.

## Setup

The package is `private` and is not published to npm. Install it locally with `npm link` to expose `ds-scout` on PATH, or run `node bin/ds-scout.js <command>` from this repo without linking.

```sh
npm link                          # exposes `ds-scout` on PATH
ds-scout --version                # prints the CLI version
ds-scout status                   # empty catalog is fine; shows data home
ds-scout sync                     # initial live sync of all sources (network)
ds-scout sync --source getdesign  # sync one source: refero-styles, designdotmd, getdesign, motionsites
```

Data lives in `~/.ds-scout` by default. Set `DS_SCOUT_HOME` to use another directory. Never commit the catalog or downloaded media.

Install the agent skill by linking, junctioning, or copying `skills/ds-scout` into your agent's skills directory (for example `~/.agents/skills`):

```sh
# macOS / Linux
ln -s "$(pwd)/skills/ds-scout" ~/.agents/skills/ds-scout
# or copy
cp -r skills/ds-scout ~/.agents/skills/

# Windows PowerShell — junction (no admin needed; stays in sync with the repo)
New-Item -ItemType Junction -Path "$HOME\.agents\skills\ds-scout" -Target "$PWD\skills\ds-scout"

# Windows PowerShell — copy (no admin needed, but the copy drifts from the repo when the skill changes)
Copy-Item -Recurse skills\ds-scout "$HOME\.agents\skills\ds-scout"

# Windows PowerShell — symlink (requires Developer Mode or admin)
New-Item -ItemType SymbolicLink -Path "$HOME\.agents\skills\ds-scout" -Target "$PWD\skills\ds-scout"
```

## Commands

IDs accept a full ID, a unique prefix of at least 4 characters, or a source URL:
`https://styles.refero.design/style/<uuid>`, `https://designdotmd.directory/d/<slug>`,
`https://getdesign.md/design-md/<slug>`, or `https://motionsites.ai/design/<slug>`.
Source IDs are `ddm-<slug>` (designdotmd), `gdm-<slug>` (getdesign), `ms-<slug>` (motionsites), and UUIDs for Refero Styles.

```sh
ds-scout status
ds-scout sync [--source <id>] [--refresh] [--limit N] [--concurrency N]
ds-scout search [query] [--source <id>] [--theme light|dark] [--industry <value>] [--video] [--limit N]
ds-scout show <id> [--sections <csv>]
ds-scout compare <id> <id> [<id>...]
ds-scout design-md <id> [--out <file>]
ds-scout media <id> [--download <dir>]
ds-scout help <command>
ds-scout --version
```

Data commands print one JSON document to stdout. Errors print JSON to stderr (`error.code`, `error.message`, optional `error.hint`) with exit code 1 for data/runtime errors and 2 for usage errors. `design-md` without `--out` writes markdown to stdout. `sync` progress goes to stderr only.

## Examples

```sh
ds-scout search "dark fintech dashboard" --limit 5
ds-scout search --theme dark --video
ds-scout show 5fd3b3b4 --sections "colors,typography"
ds-scout compare 5fd3b3b4 d9a19632
ds-scout design-md 5fd3b3b4 --out ./refs/figma-design.md
ds-scout media <motion-id>
ds-scout media <motion-id> --download ./refs/motion
```

Notes on sync:

- Without `--source`, `sync` runs every source in order. A source that fails keeps its prior data and is reported in `{sources:[...]}`.
- Unchanged styles are skipped using sitemap `lastmod`; pass `--refresh` to refetch everything.
- `--limit N` processes the first N discovered entries per source, useful for a quick check.
- Failed pages are reported without discarding prior good data. Progress and failure details are in the final JSON report.
- robots.txt is honoured. Request pacing is per source (Refero, designdotmd 100 ms, getdesign 150 ms, motionsites 120 ms) with a descriptive User-Agent.
- `search` covers all sources by default; `--theme` and `--industry` exclude entries that lack the field (for example motionsites entries have no theme), and `--video` requires a preview video URL.
- Entry types: `style` (refero-styles), `design-md` (designdotmd, getdesign), `motion` (motionsites). Only Refero Styles and designdotmd publish `DESIGN.md`: `design-md` on a getdesign entry returns `no_design_md` (raw markdown is paywalled and not bypassed); motionsites prompts and code are not public, so those records hold metadata and preview media only.

## Development

```sh
npm test        # offline tests with fixtures; no network needed
```

The default test run uses the real Refero Figma style page fixture and a synthetic multi-style catalog. Live sync verification is separate.
