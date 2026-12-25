import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extractStylePage } from "../src/extract/refero-styles.js";
import { rebuildCatalog } from "../src/catalog.js";
import { writeMarkdown, writeRecord } from "../src/store.js";

export const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
export const binPath = join(repoRoot, "bin", "ds-scout.js");
export const fixturesDir = join(repoRoot, "test", "fixtures");
export const FIGMA_ID = "5fd3b3b4-02ab-456a-87aa-e4395636b671";
export const FIGMA_LASTMOD = "2026-09-24T18:02:28.074Z";
export const SOURCE = "refero-styles";

let figmaCache = null;

export function figmaHtmlPath() {
  return join(fixturesDir, "refero-figma.html");
}

export async function figmaFixtureHtml() {
  return readFile(figmaHtmlPath(), "utf8");
}

export async function figmaExtraction() {
  if (!figmaCache) {
    const html = await figmaFixtureHtml();
    figmaCache = extractStylePage(html, {
      id: FIGMA_ID,
      pageUrl: `https://styles.refero.design/style/${FIGMA_ID}`,
      lastmod: FIGMA_LASTMOD,
      fetchedAt: "2026-12-25T00:00:00.000Z",
    });
  }
  return { record: structuredClone(figmaCache.record), markdown: figmaCache.markdown };
}

export async function makeTempHome(t, prefix = "ds-scout-test-") {
  const home = await mkdtemp(join(tmpdir(), prefix));
  t.after(() => rm(home, { recursive: true, force: true }));
  return home;
}

export async function seedHome(home, records, markdownById = {}) {
  for (const record of records) {
    await writeRecord(home, SOURCE, record);
  }
  for (const [id, markdown] of Object.entries(markdownById)) {
    if (markdown !== null) await writeMarkdown(home, SOURCE, id, markdown);
  }
  const { catalog, index } = await rebuildCatalog(home, SOURCE, {
    generatedAt: "2026-12-25T00:00:00.000Z",
  });
  return { catalog, index };
}

export function makeRecord(overrides = {}) {
  const id = overrides.id;
  const colors = (overrides.colors ?? ["#111111"]).map((color, index) =>
    typeof color === "string"
      ? { hex: color, name: `Tone ${index + 1}`, role: "general use", group: "neutral" }
      : color,
  );
  const typography =
    overrides.typography ??
    (overrides.fonts ?? ["Example Sans"]).map((family) => ({
      family,
      weights: "400, 700",
      sizes: "16, 24",
      lineHeight: "1.5",
      tracking: "0",
      substitute: null,
      role: `${family} for interface text`,
      features: null,
    }));
  const record = {
    schemaVersion: 1,
    id,
    shortId: overrides.shortId ?? id.replace(/-/g, "").slice(0, 8),
    name: overrides.name ?? "Example",
    website: overrides.website ?? "https://example.com",
    source: {
      catalog: SOURCE,
      styleId: id,
      pageUrl: `https://styles.refero.design/style/${id}`,
      fetchedAt: overrides.fetchedAt ?? "2026-12-25T00:00:00.000Z",
      lastmod: overrides.lastmod ?? FIGMA_LASTMOD,
      keywords: overrides.keywords ?? [],
    },
    overview: {
      theme: overrides.theme ?? "light",
      industry: overrides.industry ?? "design",
      northStar: overrides.northStar ?? "calm example interface",
      description: overrides.description ?? "An example design system for tests.",
    },
    colors,
    surfaces: overrides.surfaces ?? [],
    typography,
    typeScale: overrides.typeScale ?? [{ role: "body", size: 16, lineHeight: 1.5, letterSpacing: 0 }],
    ...(overrides.typeScaleMeta ? { typeScaleMeta: overrides.typeScaleMeta } : {}),
    spacing: overrides.spacing ?? {
      radius: { cards: "16px", buttons: "8px" },
      elementGap: "12-16px",
      sectionGap: "80px",
      cardPadding: "24px",
      pageMaxWidth: "1200px",
    },
    layout: overrides.layout ?? "Centered page layout.",
    elevation: overrides.elevation ?? [],
    elevationPhilosophy: overrides.elevationPhilosophy ?? null,
    gradients: overrides.gradients ?? [],
    components: overrides.components ?? [],
    dos: overrides.dos ?? [],
    donts: overrides.donts ?? [],
    imagery: overrides.imagery ?? "",
    similar: overrides.similar ?? [],
    media: {
      screenshot: "https://images.example/screenshot.jpg",
      thumbnail: "https://images.example/thumbnail.jpg",
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
      ...(overrides.media ?? {}),
    },
  };
  return record;
}

export function runCli(args, { home, cwd } = {}) {
  const env = { ...process.env };
  if (home) env.DS_SCOUT_HOME = home;
  else delete env.DS_SCOUT_HOME;
  const result = spawnSync(process.execPath, [binPath, ...args], {
    cwd: cwd ?? repoRoot,
    env,
    encoding: "utf8",
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  let errorJson = null;
  try {
    errorJson = JSON.parse(result.stderr);
  } catch {
    errorJson = null;
  }
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    json,
    errorJson,
  };
}
