# Glossary

- **Style** — one entry in the catalog: a real website's documented design system, design markdown entry, or motion site (for example, Figma). Refero entries are identified by a full UUID; other sources use `<source-prefix>-<slug>` IDs.
- **Source** — a catalog provider that `ds-scout` can sync from. Current sources: `refero-styles`, `designdotmd`, `getdesign`, `motionsites`.
- **Entry type** — the kind of record a source provides: `style` (Refero Styles), `design-md` (designdotmd, getdesign), `motion` (motionsites).
- **Short ID** — the canonical unique prefix shown in search results. Commands accept it anywhere a style ID is accepted.
- **Catalog** — the local, synced collection of style summaries and search data for a source.
- **Record** — the full normalised design-system data for one style, stored apart from its `DESIGN.md`.
- **Sync** — the resumable crawl that refreshes catalog, records, and markdown from a source (all sources by default, or one with `--source`).
- **Section** — a named slice of a record that `show --sections` can return on its own.
- **Media** — screenshots, thumbnails, preview videos, and posters exposed by a style.
- **DESIGN.md** — the source's AI-readable markdown description of a style, including guidance and example prompts. Only sources that publish it publicly (Refero Styles, designdotmd) store it.
