import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { atomicWrite, readJsonIfExists } from "./util.js";

export const SCHEMA_VERSION = 1;

export function resolveHome(env = process.env) {
  const configured = env.DS_SCOUT_HOME;
  if (typeof configured === "string" && configured.trim()) {
    return resolve(configured.trim());
  }
  return join(homedir(), ".ds-scout");
}

export function sourcePaths(home, source) {
  const dir = join(home, "sources", source);
  return {
    dir,
    manifest: join(dir, "manifest.json"),
    catalog: join(dir, "catalog.json"),
    index: join(dir, "index.json"),
    recordsDir: join(dir, "records"),
    markdownDir: join(dir, "markdown"),
    record: (id) => join(dir, "records", `${id}.json`),
    markdown: (id) => join(dir, "markdown", `${id}.md`),
  };
}

export async function writeJson(file, value, { pretty = true } = {}) {
  const text = `${JSON.stringify(value, null, pretty ? 2 : 0)}\n`;
  await atomicWrite(file, text);
}

export async function writeText(file, text) {
  await atomicWrite(file, text);
}

export async function readManifest(home, source) {
  return readJsonIfExists(sourcePaths(home, source).manifest);
}

export async function writeManifest(home, source, manifest) {
  return writeJson(sourcePaths(home, source).manifest, manifest);
}

export async function readCatalog(home, source) {
  return readJsonIfExists(sourcePaths(home, source).catalog);
}

export async function writeCatalog(home, source, catalog) {
  return writeJson(sourcePaths(home, source).catalog, catalog, { pretty: false });
}

export async function readIndex(home, source) {
  return readJsonIfExists(sourcePaths(home, source).index);
}

export async function writeIndex(home, source, index) {
  return writeJson(sourcePaths(home, source).index, index, { pretty: false });
}

export async function listRecordIds(home, source) {
  const dir = sourcePaths(home, source).recordsDir;
  let names;
  try {
    names = await readdir(dir);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  return names
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.slice(0, -".json".length))
    .sort();
}

export async function listMarkdownIds(home, source) {
  const dir = sourcePaths(home, source).markdownDir;
  let names;
  try {
    names = await readdir(dir);
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  return names
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length))
    .sort();
}

export async function readRecord(home, source, id) {
  return readJsonIfExists(sourcePaths(home, source).record(id));
}

export async function writeRecord(home, source, record) {
  await mkdir(dirname(sourcePaths(home, source).record(record.id)), { recursive: true });
  return writeJson(sourcePaths(home, source).record(record.id), record);
}

export async function readMarkdown(home, source, id) {
  try {
    return await readFile(sourcePaths(home, source).markdown(id), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export async function writeMarkdown(home, source, id, markdown) {
  return writeText(sourcePaths(home, source).markdown(id), markdown);
}

export async function hasRecord(home, source, id) {
  try {
    await readFile(sourcePaths(home, source).record(id), "utf8");
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export async function hasMarkdown(home, source, id) {
  try {
    await readFile(sourcePaths(home, source).markdown(id), "utf8");
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export async function loadStyleIndex(home, source) {
  const index = await readIndex(home, source);
  if (index && Array.isArray(index.styles)) {
    return index.styles.map((style) => ({ id: style.id, shortId: style.shortId }));
  }
  const catalog = await readCatalog(home, source);
  if (catalog && Array.isArray(catalog.entries)) {
    return catalog.entries.map((entry) => ({ id: entry.id, shortId: entry.shortId }));
  }
  return [];
}
