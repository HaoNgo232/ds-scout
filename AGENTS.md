# ds-scout

Agent-first CLI for researching real website design systems from a local, synced catalog.

## Commands

- `npm test` — offline unit and CLI tests (`node --test`)
- `node bin/ds-scout.js <command>` — run the CLI from the repo
- `npm link` — expose `ds-scout` on PATH
- `ds-scout sync` — refresh the local catalog (network; not needed for tests)
- `ds-scout status` — show catalog state

## Boundaries

- Node.js 22+, ESM, zero runtime dependencies, no build step.
- stdout is reserved for the command's single output: JSON for data commands, markdown for `ds-scout design-md` without `--out`, or help. Diagnostics and sync progress go to stderr.
- Keep source-specific extraction isolated in one module. Search, storage, show, compare, media, and the skill must not depend on Refero HTML details.
- The default data home is `~/.ds-scout`; respect `DS_SCOUT_HOME`. Never commit synced catalog data or downloaded media.
- Read `docs/specs/v0.md` before changing external contracts. Record durable, hard-to-reverse decisions in `docs/adr/`. Use `GLOSSARY.md` terms consistently.
- Add behaviour tests as each behaviour lands. No network in the default test run; use fixtures.
