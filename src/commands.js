import { readFileSync } from "node:fs";
import { resolve as resolvePathNative } from "node:path";
import { CliError } from "./errors.js";
import { searchCatalog } from "./search.js";
import {
  readCatalog,
  readIndex,
  readManifest,
  readMarkdown,
  readRecord,
  listMarkdownIds,
  listRecordIds,
  resolveHome,
  SCHEMA_VERSION,
} from "./store.js";
import { DEFAULT_SOURCE, SOURCES } from "./sources.js";
import { resolveStyle } from "./resolve.js";
import { mediaResponse, downloadMedia } from "./media.js";
import { atomicWrite, uniqueStrings } from "./util.js";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
export const VERSION = packageJson.version;

export const SECTION_FIELDS = {
  overview: ["overview"],
  colors: ["colors"],
  surfaces: ["surfaces"],
  typography: ["typography", "typeScale", "typeScaleMeta"],
  spacing: ["spacing", "layout"],
  elevation: ["elevation", "elevationPhilosophy"],
  gradients: ["gradients"],
  components: ["components"],
  guidelines: ["dos", "donts"],
  imagery: ["imagery"],
  similar: ["similar"],
  media: ["media"],
  source: ["source"],
};
export const SECTION_NAMES = Object.keys(SECTION_FIELDS);

const RECORD_FIELD_ORDER = [
  "overview",
  "colors",
  "surfaces",
  "typography",
  "typeScale",
  "typeScaleMeta",
  "spacing",
  "layout",
  "elevation",
  "elevationPhilosophy",
  "gradients",
  "components",
  "dos",
  "donts",
  "imagery",
  "similar",
  "media",
  "source",
];

export function parseSections(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim();
  if (!raw) {
    throw new CliError("usage_error", "--sections requires a comma-separated list of section names.", {
      exitCode: 2,
      hint: `Valid sections: ${SECTION_NAMES.join(", ")}.`,
    });
  }
  const tokens = raw.split(",").map((token) => token.trim().toLowerCase());
  if (tokens.some((token) => token.length === 0)) {
    throw new CliError("usage_error", "Empty section name in --sections.", {
      exitCode: 2,
      hint: `Valid sections: ${SECTION_NAMES.join(", ")}.`,
    });
  }
  const selected = [];
  for (const token of tokens) {
    if (!(token in SECTION_FIELDS)) {
      throw new CliError("usage_error", `Unknown section "${token}".`, {
        exitCode: 2,
        hint: `Valid sections: ${SECTION_NAMES.join(", ")}.`,
      });
    }
    if (!selected.includes(token)) selected.push(token);
  }
  return selected;
}

async function loadRecordOrThrow(home, source, style) {
  const record = await readRecord(home, source, style.id);
  if (!record) {
    throw new CliError("record_missing", `Record for style ${style.id} is missing from local storage.`, {
      exitCode: 1,
      hint: "Run `ds-scout sync` to rebuild the catalog.",
    });
  }
  if (!record.shortId) record.shortId = style.shortId ?? style.id.replace(/-/g, "").slice(0, 8);
  return record;
}

export async function searchCommand(
  { home = resolveHome(), source = DEFAULT_SOURCE, ...options } = {},
) {
  const catalog = await readCatalog(home, source);
  const entries = catalog?.entries ?? [];
  return searchCatalog(entries, options);
}

export async function showCommand(
  idInput,
  { home = resolveHome(), source = DEFAULT_SOURCE, sections = null } = {},
) {
  const style = await resolveStyle(home, source, idInput);
  const record = await loadRecordOrThrow(home, source, style);
  if (!sections) return record;

  const selectedFields = new Set();
  for (const section of sections) {
    for (const field of SECTION_FIELDS[section]) selectedFields.add(field);
  }
  const payload = {
    id: record.id,
    shortId: record.shortId,
    name: record.name,
    website: record.website,
  };
  for (const field of RECORD_FIELD_ORDER) {
    if (selectedFields.has(field) && record[field] !== undefined) {
      payload[field] = record[field];
    }
  }
  return payload;
}

function compareRow(record) {
  const typography = record.typography ?? [];
  const media = record.media ?? {};
  const spacing = record.spacing ?? {};
  const row = {
    id: record.id,
    shortId: record.shortId,
    name: record.name,
    website: record.website,
    overview: {
      theme: record.overview?.theme ?? null,
      industry: record.overview?.industry ?? "",
      northStar: record.overview?.northStar ?? "",
    },
    colors: uniqueStrings((record.colors ?? []).map((color) => color.hex)),
    fonts: uniqueStrings(typography.map((font) => font.family)),
    radius: spacing.radius ?? {},
    spacing: {
      elementGap: spacing.elementGap ?? null,
      sectionGap: spacing.sectionGap ?? null,
      cardPadding: spacing.cardPadding ?? null,
      pageMaxWidth: spacing.pageMaxWidth ?? null,
    },
    typeBase: record.typeScaleMeta?.base ?? null,
    typeRatio: record.typeScaleMeta?.ratio ?? null,
    motion: {
      video: Boolean(media.previewVideo || media.detailPreviewVideo),
      previewVideo: media.previewVideo ?? null,
      detailPreviewVideo: media.detailPreviewVideo ?? null,
    },
    similar: uniqueStrings((record.similar ?? []).map((item) => item.business)).slice(0, 3),
  };
  return row;
}

export async function compareCommand(
  idInputs,
  { home = resolveHome(), source = DEFAULT_SOURCE } = {},
) {
  if (!Array.isArray(idInputs) || idInputs.length < 2 || idInputs.length > 4) {
    const count = Array.isArray(idInputs) ? idInputs.length : 0;
    throw new CliError("usage_error", `compare requires 2 to 4 style IDs (got ${count}).`, {
      exitCode: 2,
      hint: "Usage: ds-scout compare <id> <id> [<id>...]",
    });
  }
  const styles = [];
  for (const idInput of idInputs) {
    const style = await resolveStyle(home, source, idInput);
    const record = await loadRecordOrThrow(home, source, style);
    styles.push(compareRow(record));
  }
  return { count: styles.length, styles };
}

function markdownHeadings(markdown) {
  const headings = [];
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match) headings.push({ level: match[1].length, text: match[2] });
  }
  return headings;
}

function countLines(markdown) {
  if (!markdown) return 0;
  return markdown.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length;
}

export async function loadDesignMarkdown(
  idInput,
  { home = resolveHome(), source = DEFAULT_SOURCE } = {},
) {
  const style = await resolveStyle(home, source, idInput);
  const record = await loadRecordOrThrow(home, source, style);
  const markdown = await readMarkdown(home, source, record.id);
  if (markdown === null) {
    throw new CliError("no_design_md", `No DESIGN.md is stored for ${record.shortId} (${record.name}).`, {
      exitCode: 1,
      hint: "The source page had no markdown at sync time. Run `ds-scout sync --refresh` and try again.",
    });
  }
  return { record, markdown };
}

export async function exportDesignMarkdown(
  idInput,
  outPath,
  { home = resolveHome(), source = DEFAULT_SOURCE } = {},
) {
  const { record, markdown } = await loadDesignMarkdown(idInput, { home, source });
  if (typeof outPath !== "string" || !outPath.trim()) {
    throw new CliError("usage_error", "--out requires a file path.", { exitCode: 2 });
  }
  const absolutePath = resolvePathNative(outPath);
  await atomicWrite(absolutePath, markdown);
  return {
    id: record.id,
    shortId: record.shortId,
    name: record.name,
    path: absolutePath,
    bytes: Buffer.byteLength(markdown, "utf8"),
    lines: countLines(markdown),
    headings: markdownHeadings(markdown),
  };
}

export async function mediaCommand(
  idInput,
  { home = resolveHome(), source = DEFAULT_SOURCE, download = null } = {},
) {
  const style = await resolveStyle(home, source, idInput);
  const record = await loadRecordOrThrow(home, source, style);
  if (!download) return mediaResponse(record);
  return downloadMedia(record, resolvePathNative(download));
}

export async function statusCommand({ home = resolveHome() } = {}) {
  const sources = [];
  let totalCatalog = 0;
  for (const sourceInfo of SOURCES) {
    const manifest = await readManifest(home, sourceInfo.id);
    const index = await readIndex(home, sourceInfo.id);
    let catalogCount = index?.count;
    if (catalogCount === undefined) {
      const catalog = await readCatalog(home, sourceInfo.id);
      catalogCount = catalog?.count ?? catalog?.entries?.length ?? 0;
    }
    const recordIds = await listRecordIds(home, sourceInfo.id);
    const markdownIds = await listMarkdownIds(home, sourceInfo.id);
    totalCatalog += catalogCount;
    sources.push({
      source: sourceInfo.id,
      sourceUrl: manifest?.sourceUrl ?? sourceInfo.sourceUrl,
      schemaVersion: manifest?.schemaVersion ?? SCHEMA_VERSION,
      syncedAt: manifest?.syncedAt ?? null,
      discovered: manifest?.discovered ?? 0,
      catalogCount,
      recordCount: recordIds.length,
      markdownCount: markdownIds.length,
      lastSync: manifest?.counts ?? null,
      failures: manifest?.failures ?? [],
    });
  }
  const catalogEmpty = totalCatalog === 0;
  const result = {
    version: VERSION,
    dataHome: home,
    catalogCount: totalCatalog,
    catalogEmpty,
    sources,
  };
  if (catalogEmpty) {
    result.hint = "Catalog is empty. Run `ds-scout sync` to populate it.";
  }
  return result;
}
