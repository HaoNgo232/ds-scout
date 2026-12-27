import { truncate, uniqueStrings } from "./util.js";
import { buildSearchIndex } from "./search.js";
import {
  SCHEMA_VERSION,
  listRecordIds,
  readRecord,
  writeCatalog,
  writeIndex,
  writeRecord,
} from "./store.js";

export function compactId(id) {
  return String(id).toLowerCase().replace(/-/g, "");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function computeShortIds(ids) {
  const unique = [...new Set(ids.map((id) => String(id).toLowerCase()))];
  // UUID ids shorten to 8+ chars and extend on collision; slug ids are
  // already source-prefixed and stay as-is.
  const lengths = new Map(unique.map((id) => [id, UUID_RE.test(id) ? 8 : null]));
  const maxLength = Math.max(
    ...unique.map((id) => (UUID_RE.test(id) ? compactId(id).length : 0)),
    8,
  );
  const shortIdOf = (id) => {
    const length = lengths.get(id);
    return length === null ? id : compactId(id).slice(0, length);
  };

  let collided = true;
  while (collided) {
    collided = false;
    const groups = new Map();
    for (const id of unique) {
      const prefix = shortIdOf(id);
      if (!groups.has(prefix)) groups.set(prefix, []);
      groups.get(prefix).push(id);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      let extended = false;
      for (const id of group) {
        const length = lengths.get(id);
        if (length !== null && length < maxLength) {
          lengths.set(id, length + 1);
          extended = true;
        }
      }
      if (extended) collided = true;
    }
  }

  return new Map(unique.map((id) => [id, shortIdOf(id)]));
}

export function buildCatalogEntry(record, shortId = record.shortId, source = record.source?.catalog ?? null) {
  const overview = record.overview ?? {};
  const media = record.media ?? {};
  const video = Boolean(media.previewVideo || media.detailPreviewVideo);
  return {
    id: record.id,
    shortId,
    name: record.name ?? "",
    source,
    type: record.type ?? "style",
    website: record.website ?? "",
    summary: truncate(overview.description || overview.northStar || "", 200),
    overview: {
      theme: overview.theme ?? null,
      industry: overview.industry ?? "",
      northStar: overview.northStar ?? "",
    },
    colors: uniqueStrings(
      (record.colors ?? []).slice(0, 6).map((color) => color.hex ?? ""),
    ),
    fonts: uniqueStrings((record.typography ?? []).map((font) => font.family)),
    video,
    search: buildSearchIndex(record),
  };
}

export function buildCatalog(records, { source, generatedAt }) {
  const shortIds = computeShortIds(records.map((record) => record.id));
  const entries = records
    .map((record) =>
      buildCatalogEntry(record, shortIds.get(String(record.id).toLowerCase()), source),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  const index = {
    schemaVersion: SCHEMA_VERSION,
    source,
    generatedAt,
    count: records.length,
    styles: records
      .map((record) => ({
        id: record.id,
        shortId: shortIds.get(String(record.id).toLowerCase()),
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
  return { entries, index, shortIds };
}

export async function rebuildCatalog(home, source, { generatedAt = new Date().toISOString() } = {}) {
  const ids = await listRecordIds(home, source);
  const records = [];
  for (const id of ids) {
    const record = await readRecord(home, source, id);
    if (record) records.push(record);
  }

  const { entries, index, shortIds } = buildCatalog(records, { source, generatedAt });
  for (const record of records) {
    const shortId = shortIds.get(String(record.id).toLowerCase());
    if (record.shortId !== shortId) {
      record.shortId = shortId;
      await writeRecord(home, source, record);
    }
  }

  const catalog = {
    schemaVersion: SCHEMA_VERSION,
    source,
    generatedAt,
    count: entries.length,
    entries,
  };
  await writeCatalog(home, source, catalog);
  await writeIndex(home, source, index);
  return { catalog, index };
}
