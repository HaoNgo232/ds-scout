import { parseArgs } from "node:util";
import { CliError, errorPayload, usageError } from "./errors.js";
import { resolveHome } from "./store.js";
import { SOURCES, getSourceInfo } from "./sources.js";
import {
  SECTION_NAMES,
  VERSION,
  compareCommand,
  exportDesignMarkdown,
  loadDesignMarkdown,
  mediaCommand,
  parseSections,
  searchCommand,
  showCommand,
  statusCommand,
} from "./commands.js";
import { syncSources, DEFAULT_CONCURRENCY, MAX_CONCURRENCY } from "./sync.js";
import { VALID_INDUSTRIES } from "./search.js";

const SOURCE_LIST = SOURCES.map((source) => source.id).join(", ");

const TOP_HELP = `ds-scout — research real website design systems from a local catalog

Usage:
  ds-scout search [query] [--source <id>] [--theme light|dark] [--industry <value>] [--video] [--limit N]
  ds-scout show <id> [--sections <csv>]
  ds-scout compare <id> <id> [<id>...]
  ds-scout design-md <id> [--out <file>]
  ds-scout media <id> [--download <dir>]
  ds-scout sync [--source <id>] [--refresh] [--limit N] [--concurrency N]
  ds-scout status
  ds-scout help [command]

Commands:
  search      Rank entries across all sources for a natural-language brief; omit query to browse.
  show        Return one entry's full record, or named sections with --sections.
  compare     Compare 2-4 entries side by side (compact rows).
  design-md   Print an entry's DESIGN.md, or write it to a file with --out.
  media       Show media URLs, or download screenshots/videos with --download.
  sync        Refresh the local catalog from all sources, or one with --source (network).
  status      Show catalog location, sync metadata, and per-source counts.

Sources: ${SOURCE_LIST}
Entry types: style (refero-styles), design-md (designdotmd, getdesign), motion (motionsites).
IDs accept a full ID, a unique prefix of at least 4 characters, or a source URL.

Output: JSON to stdout (except design-md without --out, which is markdown).
Errors: JSON on stderr with error.code, error.message, and optional error.hint.
Exit codes: 0 success, 1 data/runtime error, 2 usage error.

Run \`ds-scout help <command>\` or \`ds-scout <command> --help\` for details.`;

const COMMAND_HELP = {
  search: `ds-scout search [query] [options]

Rank entries in the local catalog for a natural-language brief. Without a query,
browse all entries (after filters). Searches every source by default.

Options:
  --source <id>         Only search this source. Sources: ${SOURCE_LIST}.
  --theme light|dark    Only entries with this theme (entries without a theme are excluded).
  --industry <value>    Only entries in this industry (entries without one are excluded).
                        Valid: ${VALID_INDUSTRIES.join(", ")} (Refero list; other sources may add their own).
  --video               Only entries with a motion preview.
  --limit N             Return at most N results (1-25, default 6).
  --help, -h            Show this help.

Output: {query, total, returned, results:[{id, name, source, type, website,
theme, industry, summary, colors, fonts, video}], hint?}. hint is present only
when total is 0.`,
  show: `ds-scout show <id> [options]

Return the full normalised record for one entry (DESIGN.md is never embedded).
With --sections, return only the requested groups plus identity fields.

Options:
  --sections <csv>      Comma-separated groups: ${SECTION_NAMES.join(", ")}.
  --help, -h            Show this help.

Output: {schemaVersion, id, shortId, type, name, website, source, overview, colors,
surfaces, typography, typeScale, typeScaleMeta?, spacing, layout, elevation,
elevationPhilosophy, gradients, components, dos, donts, imagery, similar, media,
template?, analysis?}.
With --sections: {id, shortId, name, website, type} plus the fields of each
requested group; fields not present on the record are omitted.`,
  compare: `ds-scout compare <id> <id> [<id>...]

Compare 2-4 entries side by side with compact rows. Entries may come from any
source, including mixed sources.

Each row: id, shortId, name, website, source, type, overview, palette hexes,
font families, radius summary, spacing summary, type base/ratio (when present),
motion availability, and top similar brands. Fields a source does not provide
are null or empty.`,
  "design-md": `ds-scout design-md <id> [--out <file>]

Without --out, write the entry's DESIGN.md markdown verbatim to stdout.
With --out, write the file atomically and return JSON metadata.
Only sources with public DESIGN.md markdown (currently designdotmd) store it;
other entries return error code no_design_md.

Options:
  --out <file>          Write DESIGN.md to this file.
  --help, -h            Show this help.

--out result: {id, shortId, name, path, bytes, lines, headings:[{level,text}]}.`,
  media: `ds-scout media <id> [--download <dir>]

Without --download, return the entry's media URLs and source page.
With --download, fetch every available media asset into <dir> with stable
names (for example <shortId>-screenshot.jpg) and report per-asset results.

Options:
  --download <dir>      Download media files into this directory.
  --help, -h            Show this help.

Output without --download: {id, shortId, name, sourcePage, media:{screenshot,
thumbnail, previewVideo, previewVideoPoster, detailPreviewVideo,
detailPreviewVideoPoster, icon}}.
Output with --download: {id, shortId, name, dir, downloaded, failed, assets:[{kind,
url, path?, bytes, ok, error?}]}. Failed assets have ok:false and error:{code, message}.`,
  sync: `ds-scout sync [options]

Refresh the local catalog. Without --source, syncs every source in order; a
source that fails leaves its prior data untouched and is reported in the
combined output. Network access is required.

Options:
  --source <id>            Sync only this source. Sources: ${SOURCE_LIST}.
  --refresh                Refetch entries even when lastmod/state is unchanged.
  --limit N                Process only the first N discovered entries.
  --concurrency N          Parallel requests, 1-${MAX_CONCURRENCY} (default ${DEFAULT_CONCURRENCY}).
  --help, -h               Show this help.

Progress goes to stderr. Report on stdout:
single source: {source, discovered, considered, fetched, skipped, failed,
catalogSize, durationMs, syncedAt, failures:[{id, url, code, message}]}.
all sources: {sources:[report | {source, error:{code, message, hint?}}]}.`,
  status: `ds-scout status

Show CLI version, data home, and per-source sync metadata and counts.
Works with an empty catalog and includes a sync hint when empty.

Output: {version, dataHome, catalogCount, catalogEmpty, sources:[{source,
sourceUrl, schemaVersion, syncedAt, discovered, catalogCount, recordCount,
markdownCount, lastSync, failures}], hint?}. hint is present when catalogEmpty is true.`,
};

function writeJson(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

function parseCommandArgs(command, args, options) {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    throw usageError(`Invalid arguments for ${command}: ${error.message}`, `Run \`ds-scout help ${command}\` for usage.`);
  }
}

function parseLimit(value, { max, defaultValue = null, flag = "--limit" } = {}) {
  if (value === undefined) return defaultValue;
  const text = String(value);
  if (!/^\d+$/.test(text)) {
    throw usageError(`${flag} must be a positive integer${max ? ` between 1 and ${max}` : ""}.`, `Got "${text}".`);
  }
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1 || (max && number > max)) {
    throw usageError(`${flag} must be a positive integer${max ? ` between 1 and ${max}` : ""}.`, `Got "${text}".`);
  }
  return number;
}

function requirePositionals(command, positionals, { min, max }) {
  if (positionals.length < min || positionals.length > max) {
    const expected = min === max ? `${min}` : `${min}-${max}`;
    throw usageError(`${command} expects ${expected} positional argument(s), got ${positionals.length}.`, `Run \`ds-scout help ${command}\` for usage.`);
  }
}

function requireNoPositionals(command, positionals) {
  if (positionals.length > 0) {
    throw usageError(`${command} does not accept positional arguments.`, `Run \`ds-scout help ${command}\` for usage.`);
  }
}

async function run(argv) {
  if (argv.length === 0) {
    process.stdout.write(`${TOP_HELP}\n`);
    return;
  }

  const first = argv[0];
  if (first === "--help" || first === "-h") {
    process.stdout.write(`${TOP_HELP}\n`);
    return;
  }
  if (first === "--version" || first === "-v") {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  if (first === "help") {
    const topic = argv[1];
    if (!topic) {
      process.stdout.write(`${TOP_HELP}\n`);
      return;
    }
    if (topic in COMMAND_HELP) {
      process.stdout.write(`${COMMAND_HELP[topic]}\n`);
      return;
    }
    throw usageError(`Unknown help topic "${topic}".`, `Available commands: ${Object.keys(COMMAND_HELP).join(", ")}.`);
  }

  if (!(first in COMMAND_HELP)) {
    throw usageError(`Unknown command "${first}".`, "Run `ds-scout --help` to see available commands.");
  }

  const command = first;
  const args = argv.slice(1);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(`${COMMAND_HELP[command]}\n`);
    return;
  }

  const home = resolveHome();

  if (command === "search") {
    const { values, positionals } = parseCommandArgs("search", args, {
      source: { type: "string" },
      theme: { type: "string" },
      industry: { type: "string" },
      video: { type: "boolean" },
      limit: { type: "string" },
    });
    const query = positionals.join(" ");
    if (values.source !== undefined && !getSourceInfo(values.source)) {
      throw usageError(`Unsupported source "${values.source}".`, `Sources: ${SOURCE_LIST}.`);
    }
    let theme;
    if (values.theme !== undefined) {
      theme = values.theme.toLowerCase();
      if (theme !== "light" && theme !== "dark") {
        throw usageError('--theme must be "light" or "dark".', `Got "${values.theme}".`);
      }
    }
    const limit = parseLimit(values.limit, { max: 25, defaultValue: 6 });
    const result = await searchCommand({
      home,
      source: values.source ?? null,
      query,
      theme,
      industry: values.industry,
      video: Boolean(values.video),
      limit,
    });
    writeJson(result);
    return;
  }

  if (command === "show") {
    const { values, positionals } = parseCommandArgs("show", args, {
      sections: { type: "string" },
    });
    requirePositionals("show", positionals, { min: 1, max: 1 });
    const sections = parseSections(values.sections);
    const result = await showCommand(positionals[0], { home, sections });
    writeJson(result);
    return;
  }

  if (command === "compare") {
    const { positionals } = parseCommandArgs("compare", args, {});
    requirePositionals("compare", positionals, { min: 2, max: 4 });
    const result = await compareCommand(positionals, { home });
    writeJson(result);
    return;
  }

  if (command === "design-md") {
    const { values, positionals } = parseCommandArgs("design-md", args, {
      out: { type: "string" },
    });
    requirePositionals("design-md", positionals, { min: 1, max: 1 });
    if (values.out === undefined) {
      const { markdown } = await loadDesignMarkdown(positionals[0], { home });
      process.stdout.write(markdown);
    } else {
      if (!values.out.trim()) throw usageError("--out requires a file path.");
      const result = await exportDesignMarkdown(positionals[0], values.out, { home });
      writeJson(result);
    }
    return;
  }

  if (command === "media") {
    const { values, positionals } = parseCommandArgs("media", args, {
      download: { type: "string" },
    });
    requirePositionals("media", positionals, { min: 1, max: 1 });
    if (values.download !== undefined && !values.download.trim()) {
      throw usageError("--download requires a directory path.");
    }
    const result = await mediaCommand(positionals[0], {
      home,
      download: values.download,
    });
    writeJson(result);
    return;
  }

  if (command === "sync") {
    const { values, positionals } = parseCommandArgs("sync", args, {
      source: { type: "string" },
      refresh: { type: "boolean" },
      limit: { type: "string" },
      concurrency: { type: "string" },
    });
    requireNoPositionals("sync", positionals);
    const source = values.source ?? null;
    if (source !== null && !getSourceInfo(source)) {
      throw usageError(`Unsupported source "${source}".`, `Sources: ${SOURCE_LIST}.`);
    }
    const limit = parseLimit(values.limit, { max: null, defaultValue: null });
    const concurrency = parseLimit(values.concurrency, {
      max: MAX_CONCURRENCY,
      defaultValue: DEFAULT_CONCURRENCY,
      flag: "--concurrency",
    });
    const result = await syncSources({
      home,
      source,
      refresh: Boolean(values.refresh),
      limit,
      concurrency,
      onProgress: (message) => process.stderr.write(`${message}\n`),
    });
    writeJson(result);
    if (Array.isArray(result?.sources) && result.sources.some((item) => item.error)) {
      process.exitCode = 1;
    }
    return;
  }

  if (command === "status") {
    const { positionals } = parseCommandArgs("status", args, {});
    requireNoPositionals("status", positionals);
    const result = await statusCommand({ home });
    writeJson(result);
    return;
  }
}

export async function main(argv) {
  try {
    await run(argv);
  } catch (error) {
    const payload = errorPayload(error);
    process.stderr.write(`${JSON.stringify(payload)}\n`);
    process.exitCode = error instanceof CliError ? error.exitCode : 1;
  }
}
