# Glossary

- **Style** — one real website's documented design system in the catalog (for example, Figma). Identified by a full UUID.
- **Short ID** — the canonical unique prefix shown in search results. Commands accept it anywhere a style ID is accepted.
- **Source** — a catalog provider that `ds-scout` can sync from. v0 has one: Refero Styles.
- **Catalog** — the local, synced collection of style summaries and search data for a source.
- **Record** — the full normalised design-system data for one style, stored apart from its `DESIGN.md`.
- **Sync** — the resumable crawl that refreshes catalog, records, and markdown from a source.
- **Section** — a named slice of a record that `show --sections` can return on its own.
- **Media** — screenshots, thumbnails, preview videos, and posters exposed by a style.
- **DESIGN.md** — the source's AI-readable markdown description of a style, including guidance and example prompts.
