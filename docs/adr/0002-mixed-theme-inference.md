# ADR 0002: Derive light/dark when the source reports a mixed theme

- Status: Accepted
- Date: 2026-12-25

## Context

Refero Styles sometimes labels a style's theme `mixed` or leaves it empty, while `ds-scout`'s `show` and `search --theme` contract exposes only `light` and `dark`. Rejecting such pages would drop 133 of 1,341 real styles from the catalog.

## Decision

During extraction, normalise `light` and `dark` unchanged. For `mixed` or missing themes, derive `light` or `dark` from the luminance of the style's primary canvas surface: the lowest-level surface with a parseable hex colour; failing that, the first surface whose name or purpose mentions page/canvas/background/body, then any named surface, then a canvas-coloured palette entry. A record that still cannot be classified fails validation rather than being guessed.

## Consequences

- The whole public catalog is usable with simple light/dark filters.
- A "mixed" style is represented by the brightness of its main canvas, not by every section; sections that invert the canvas are still visible in its surfaces and `DESIGN.md`.
- The original `theme` label is not exposed. Extractors can add richer theme metadata later without changing the CLI contract.
