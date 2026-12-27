import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { designdotmdAdapter, parseDesignUrl, splitDesignMarkdown } from "../src/extract/designdotmd.js";
import { ExtractionError } from "../src/extract/errors.js";
import { rebuildCatalog } from "../src/catalog.js";
import { readRecord, writeMarkdown, writeRecord } from "../src/store.js";
import { syncSource } from "../src/sync.js";
import { makeTempHome, runCli } from "./helpers.js";

const SOURCE = "designdotmd";
const API_URL = "https://designdotmd.directory/api/designs";

function fakeResponse(text, { status = 200 } = {}) {
  const body = String(text);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Not Found",
    headers: { get: () => null },
    text: async () => body,
  };
}

async function fixtures() {
  const list = JSON.parse(
    await readFile(join(import.meta.dirname, "fixtures", "designdotmd-designs.json"), "utf8"),
  );
  const heritage = await readFile(
    join(import.meta.dirname, "fixtures", "designdotmd-heritage.md"),
    "utf8",
  );
  return { list, heritage };
}

async function extractHeritage() {
  const { list, heritage } = await fixtures();
  const item = list.find((entry) => entry.id === "heritage");
  const target = {
    id: "ddm-heritage",
    slug: "heritage",
    url: `${API_URL}/heritage.md`,
    pageUrl: "https://designdotmd.directory/d/heritage",
    lastmod: null,
    meta: { name: item.name, author: item.author, tags: item.tags, tagline: item.tagline },
  };
  const fetchImpl = async () => fakeResponse(heritage);
  return designdotmdAdapter.extract(target, {
    fetchImpl,
    requestOptions: {},
    fetchedAt: "2026-12-25T00:00:00.000Z",
  });
}

test("extracts the real Heritage DESIGN.md fixture into a design-md record", async () => {
  const { record, markdown } = await extractHeritage();
  assert.equal(record.id, "ddm-heritage");
  assert.equal(record.shortId, null);
  assert.equal(record.type, "design-md");
  assert.equal(record.name, "Heritage");
  assert.equal(record.author, "Rofi");
  assert.deepEqual(record.tags, ["Editorial", "Serif", "Warm"]);
  assert.equal(record.website, "https://designdotmd.directory/d/heritage");
  assert.equal(record.source.catalog, SOURCE);
  assert.equal(record.source.styleId, "heritage");
  assert.equal(record.source.pageUrl, "https://designdotmd.directory/d/heritage");
  assert.equal(record.source.lastmod, null);
  assert.deepEqual(record.source.keywords, ["Editorial", "Serif", "Warm"]);
  assert.deepEqual(record.overview, {
    theme: "light",
    industry: "",
    northStar: "Architectural minimalism meets journalistic gravitas.",
    description:
      "A warm, high-contrast palette rooted in broadsheet newspapers and matte galleries. Deep ink on warm limestone, one single accent for action.",
  });

  assert.equal(record.colors.length, 6);
  assert.deepEqual(record.colors[0], {
    hex: "#1a1c1e",
    name: "primary",
    role: "primary",
    group: "other",
  });
  assert.equal(record.colors[3].hex, "#f7f5f2");

  assert.equal(record.typography.length, 4);
  assert.deepEqual(record.typography[0], {
    family: "Fraunces",
    weights: "500",
    sizes: "4rem",
    lineHeight: null,
    tracking: "-0.02em",
    substitute: null,
    role: "display",
    features: null,
  });
  assert.deepEqual(record.typography[2], {
    family: "Public Sans",
    weights: null,
    sizes: "1rem",
    lineHeight: "1.6",
    tracking: null,
    substitute: null,
    role: "body",
    features: null,
  });

  assert.deepEqual(record.typeScale, [
    { role: "display", size: 64, lineHeight: null, letterSpacing: "-0.02em" },
    { role: "h1", size: 40, lineHeight: null, letterSpacing: null },
    { role: "body", size: 16, lineHeight: 1.6, letterSpacing: null },
    { role: "label", size: 12, lineHeight: null, letterSpacing: "0.08em" },
  ]);

  assert.deepEqual(record.spacing, {
    radius: { sm: "2px", md: "4px", lg: "8px" },
    elementGap: null,
    sectionGap: null,
    cardPadding: null,
    pageMaxWidth: null,
    scale: { sm: "8px", md: "16px", lg: "32px" },
  });

  assert.equal(record.components.length, 2);
  assert.deepEqual(record.components[0], {
    name: "button-primary",
    role: "",
    description:
      "backgroundColor: {colors.tertiary}; textColor: {colors.on-primary}; rounded: {rounded.md}; padding: 12px 20px",
  });
  assert.deepEqual(record.dos, [
    "Do use Tertiary for exactly one action per screen.",
    "Do let Neutral carry the composition — negative space is a feature.",
  ]);
  assert.deepEqual(record.donts, [
    "Don't introduce gradients. This system is flat on purpose.",
    "Don't mix Tertiary with alternate accents; the single-accent rule is load-bearing.",
  ]);
  assert.deepEqual(record.media, {
    screenshot: null,
    thumbnail: null,
    previewVideo: null,
    previewVideoPoster: null,
    detailPreviewVideo: null,
    detailPreviewVideoPoster: null,
    icon: null,
  });
  assert.deepEqual(record.analysis.sections.map((section) => section.heading), [
    "Overview",
    "Colors",
    "Typography",
    "Do's and Don'ts",
  ]);
  assert.equal(record.analysis.captureNote, null);
  assert.equal(markdown, (await fixtures()).heritage);
});

test("dark canvas roles infer dark theme and missing canvas leaves theme null", async () => {
  const { record } = await extractHeritage();
  const dark = await designdotmdAdapter.extract(
    {
      id: "ddm-night",
      slug: "night",
      url: `${API_URL}/night.md`,
      meta: { name: "Night", tags: [] },
    },
    {
      fetchImpl: async () =>
        fakeResponse(
          "---\nname: Night\ncolors:\n  neutral: \"#0B0B0F\"\n  accent: \"#FF5C5C\"\ntypography:\n  body:\n    fontFamily: Inter\n---\n## Overview\n\nDark.\n",
        ),
      requestOptions: {},
      fetchedAt: "2026-12-25T00:00:00.000Z",
    },
  );
  assert.equal(dark.record.overview.theme, "dark");

  const unknown = await designdotmdAdapter.extract(
    {
      id: "ddm-brand-only",
      slug: "brand-only",
      url: `${API_URL}/brand-only.md`,
      meta: { name: "Brand Only", tags: [] },
    },
    {
      fetchImpl: async () =>
        fakeResponse(
          "---\nname: Brand Only\ncolors:\n  accent: \"#FF5C5C\"\ntypography:\n  body:\n    fontFamily: Inter\n---\n## Overview\n\nAccent.\n",
        ),
      requestOptions: {},
      fetchedAt: "2026-12-25T00:00:00.000Z",
    },
  );
  assert.equal(unknown.record.overview.theme, null);
  assert.equal(record.overview.theme, "light");
});

test("splitDesignMarkdown and error cases reject unusable DESIGN.md", async () => {
  assert.deepEqual(splitDesignMarkdown("no frontmatter"), { data: null, body: "no frontmatter" });
  assert.deepEqual(splitDesignMarkdown("---\nname: X\n---\nBody"), {
    data: { name: "X" },
    body: "Body",
  });

  const base = { id: "ddm-x", slug: "x", url: "https://example.test/x.md", meta: { name: "X" } };
  const extract = (markdown) =>
    designdotmdAdapter.extract(base, {
      fetchImpl: async () => fakeResponse(markdown),
      requestOptions: {},
      fetchedAt: "2026-12-25T00:00:00.000Z",
    });
  await assert.rejects(() => extract(""), ExtractionError);
  await assert.rejects(() => extract("---\nname: X\n---\nBody"), /colors or typography/);
  await assert.rejects(
    () =>
      designdotmdAdapter.extract(
        { ...base, meta: { name: "" } },
        {
          fetchImpl: async () => fakeResponse("---\nname: X\ncolors:\n  primary: \"#111111\"\n---\n"),
          requestOptions: {},
          fetchedAt: "2026-12-25T00:00:00.000Z",
        },
      ),
    /name/,
  );
});

test("parseDesignUrl accepts designdotmd.directory design pages only", () => {
  assert.equal(parseDesignUrl("https://designdotmd.directory/d/heritage"), "ddm-heritage");
  assert.equal(parseDesignUrl("https://designdotmd.directory/d/Brutalist-Office/"), "ddm-brutalist-office");
  assert.equal(parseDesignUrl("https://designdotmd.directory/d/"), null);
  assert.equal(parseDesignUrl("https://designdotmd.directory/p/private-token"), null);
  assert.equal(parseDesignUrl("https://designdotmd.directory/api/designs/heritage"), null);
  assert.equal(parseDesignUrl("https://example.com/d/heritage"), null);
  assert.equal(parseDesignUrl("not a url"), null);
});

test("discover reads the designs API and extract fetches raw DESIGN.md", async () => {
  const { list, heritage } = await fixtures();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === API_URL) return fakeResponse(JSON.stringify(list));
    if (String(url).endsWith("/heritage.md")) return fakeResponse(heritage);
    return fakeResponse("missing", { status: 404 });
  };
  const targets = await designdotmdAdapter.discover({ fetchImpl, requestOptions: {} });
  const heritageTarget = targets.find((target) => target.id === "ddm-heritage");
  assert.deepEqual(heritageTarget, {
    id: "ddm-heritage",
    slug: "heritage",
    url: `${API_URL}/heritage.md`,
    pageUrl: "https://designdotmd.directory/d/heritage",
    lastmod: null,
    meta: {
      name: "Heritage",
      author: "Rofi",
      tags: ["Editorial", "Serif", "Warm"],
      tagline: "Architectural minimalism meets journalistic gravitas.",
    },
  });
  assert.deepEqual(calls, [API_URL]);

  const result = await designdotmdAdapter.extract(heritageTarget, {
    fetchImpl,
    requestOptions: {},
    fetchedAt: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(result.record.id, "ddm-heritage");
  assert.deepEqual(calls, [API_URL, `${API_URL}/heritage.md`]);

  await assert.rejects(
    () => designdotmdAdapter.discover({ fetchImpl: async () => fakeResponse("<html>"), requestOptions: {} }),
    /did not return JSON/,
  );
  await assert.rejects(
    () => designdotmdAdapter.discover({ fetchImpl: async () => fakeResponse("[]"), requestOptions: {} }),
    /no designs/,
  );
});

test("sync writes designdotmd records, catalog, and raw markdown", async (t) => {
  const home = await makeTempHome(t);
  const { list, heritage } = await fixtures();
  const fetchImpl = async (url) => {
    if (String(url) === API_URL) return fakeResponse(JSON.stringify(list.slice(0, 1)));
    if (String(url).endsWith("/heritage.md")) return fakeResponse(heritage);
    return fakeResponse("missing", { status: 404 });
  };
  const report = await syncSource({
    home,
    source: SOURCE,
    fetchImpl,
    sleepImpl: async () => {},
    rateLimitMs: 0,
    now: () => new Date("2026-12-25T00:00:00.000Z"),
  });
  assert.equal(report.source, SOURCE);
  assert.equal(report.discovered, 1);
  assert.deepEqual(report.failures, []);
  assert.equal(report.fetched, 1);
  assert.equal(report.catalogSize, 1);
  const record = await readRecord(home, SOURCE, "ddm-heritage");
  assert.equal(record.type, "design-md");
  assert.equal(record.shortId, "ddm-heritage");
});

test("CLI smoke: show, design-md, search --source, compare across sources, unknown id", async (t) => {
  const home = await makeTempHome(t);
  const { record, markdown } = await extractHeritage();
  await writeRecord(home, SOURCE, record);
  await writeMarkdown(home, SOURCE, record.id, markdown);
  await rebuildCatalog(home, SOURCE, { generatedAt: "2026-12-25T00:00:00.000Z" });

  const show = runCli(["show", "ddm-heritage"], { home });
  assert.equal(show.status, 0, show.stderr);
  assert.equal(show.json.id, "ddm-heritage");
  assert.equal(show.json.source.catalog, SOURCE);
  assert.equal(show.json.type, "design-md");
  assert.equal(show.json.overview.theme, "light");

  const designMd = runCli(["design-md", "ddm-heritage"], { home });
  assert.equal(designMd.status, 0, designMd.stderr);
  assert.equal(designMd.stdout, markdown);

  const search = runCli(["search", "--source", SOURCE, "heritage"], { home });
  assert.equal(search.status, 0, search.stderr);
  assert.equal(search.json.results.length, 1);
  assert.equal(search.json.results[0].id, "ddm-heritage");
  assert.equal(search.json.results[0].source, SOURCE);
  assert.equal(search.json.results[0].type, "design-md");

  const searchTheme = runCli(["search", "--source", SOURCE, "--theme", "dark", "heritage"], { home });
  assert.equal(searchTheme.status, 0, searchTheme.stderr);
  assert.equal(searchTheme.json.results.length, 0);

  const compareSame = runCli(["compare", "ddm-heritage", "ddm-heritage"], { home });
  assert.equal(compareSame.status, 0, compareSame.stderr);

  const missing = runCli(["show", "ddm-missing"], { home });
  assert.equal(missing.status, 1);
  assert.equal(missing.errorJson.error.code, "style_not_found");

  const status = runCli(["status"], { home });
  assert.equal(status.status, 0, status.stderr);
  assert.ok(status.json.sources.some((item) => item.source === SOURCE));
});
