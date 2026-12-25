# ADR 0001: Agent-first CLI over a local synced catalog

- Status: Accepted
- Date: 2026-12-25

## Context

Agents need to research design systems cheaply and repeatedly. Querying the live gallery at question time adds latency, relies on fragile page interaction, and may expose different data on each run. Shipping the whole catalog inside the package makes updates awkward and bloats the repo.

## Decision

`ds-scout` is a CLI-only, read-only tool. A `sync` command copies normalised style records, `DESIGN.md`, and metadata from a source into a user-local cache (`DS_SCOUT_HOME` or `~/.ds-scout`). Search, show, compare, design-md, and media read that cache; only sync and media download touch the network. Commands emit compact JSON by default, with a single markdown exception for `design-md`.

Source-specific parsing is isolated behind one extractor module. The catalog layout is per-source so additional sources can be added without changing query commands.

## Consequences

- Queries are fast, deterministic, offline, and cheap in agent context.
- A first-time user must run `ds-scout sync`; the skill mentions this only when the catalog is empty.
- The cache can be deleted and rebuilt at any time.
- Source markup changes require updating the extractor and its fixture tests.
