import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  buildCatalog,
  buildCatalogEntry,
  computeShortIds,
  rebuildCatalog,
} from "../src/catalog.js";
import { CliError } from "../src/errors.js";
import { resolveStyle } from "../src/resolve.js";
import { loadStyleIndex, sourcePaths } from "../src/store.js";
import {
  FIGMA_ID,
  SOURCE,
  figmaExtraction,
  makeRecord,
  makeTempHome,
  runCli,
  seedHome,
} from "./helpers.js";

test("computeShortIds uses 8 characters and extends only collisions", () => {
  const ids = [
    "abcd1234-1111-4111-8111-111111111111",
    "abcd1234-2222-4222-8222-222222222222",
    "5fd3b3b4-02ab-456a-87aa-e4395636b671",
  ];
  const shortIds = computeShortIds(ids);
  assert.equal(shortIds.get(ids[0]), "abcd12341");
  assert.equal(shortIds.get(ids[1]), "abcd12342");
  assert.equal(shortIds.get(ids[2]), "5fd3b3b4");
});

test("buildCatalogEntry summarises Figma and searchable terms", async () => {
  const { record } = await figmaExtraction();
  const entry = buildCatalogEntry(record, "5fd3b3b4");
  assert.equal(entry.id, FIGMA_ID);
  assert.equal(entry.shortId, "5fd3b3b4");
  assert.equal(entry.name, "Figma");
  assert.equal(entry.website, "https://www.figma.com");
  assert.equal(entry.overview.theme, "light");
  assert.equal(entry.overview.industry, "design");
  assert.equal(entry.overview.northStar, "white gallery wall with a single indigo spotlight.");
  assert.equal(entry.colors.length, 6);
  assert.equal(entry.colors[0], "#000000");
  assert.ok(entry.colors.includes("#4d49fc"));
  assert.deepEqual(entry.fonts, ["figmaSans", "figmaMono"]);
  assert.equal(entry.video, false);
  assert.ok(entry.summary.length <= 200);
  assert.ok(entry.summary.startsWith("Figma operates as a pure white canvas"));
  assert.ok(entry.summary.endsWith("…"));
  const terms = Object.keys(entry.search.terms);
  assert.ok(terms.includes("figma"));
  assert.ok(terms.includes("indigo"));
  assert.ok(terms.includes("gallery"));
  assert.equal(entry.search.namePhrase, "figma");
  assert.equal(entry.search.hostLabel, "figma");
});

test("buildCatalog sorts deterministically and marks video styles", async () => {
  const { record } = await figmaExtraction();
  const motion = makeRecord({
    id: "d9a19632-e9ee-4c9c-849b-ed48b1c43ee7",
    name: "Nuxt",
    media: { previewVideo: "https://images.example/nuxt.mp4" },
  });
  const { entries, index, shortIds } = buildCatalog([record, motion], {
    source: SOURCE,
    generatedAt: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(entries.length, 2);
  assert.equal(index.count, 2);
  assert.equal(shortIds.get(FIGMA_ID), "5fd3b3b4");
  assert.deepEqual(index.styles.map((style) => style.shortId), ["5fd3b3b4", "d9a19632"]);
  const nuxt = entries.find((entry) => entry.id === motion.id);
  assert.equal(nuxt.video, true);
  assert.equal(entries.find((entry) => entry.id === FIGMA_ID).video, false);
});

test("rebuildCatalog writes catalog, index, and normalised records", async (t) => {
  const home = await makeTempHome(t);
  const { record, markdown } = await figmaExtraction();
  await seedHome(home, [record], { [FIGMA_ID]: markdown });
  const paths = sourcePaths(home, SOURCE);
  const catalog = JSON.parse(await readFile(paths.catalog, "utf8"));
  const index = JSON.parse(await readFile(paths.index, "utf8"));
  const stored = JSON.parse(await readFile(paths.record(FIGMA_ID), "utf8"));
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.source, SOURCE);
  assert.equal(catalog.count, 1);
  assert.equal(catalog.entries[0].shortId, "5fd3b3b4");
  assert.deepEqual(index, {
    schemaVersion: 1,
    source: SOURCE,
    generatedAt: "2026-12-25T00:00:00.000Z",
    count: 1,
    styles: [{ id: FIGMA_ID, shortId: "5fd3b3b4" }],
  });
  assert.equal(stored.shortId, "5fd3b3b4");
  assert.equal(stored.source.styleId, FIGMA_ID);
  const files = await readdir(paths.recordsDir);
  assert.deepEqual(files, [`${FIGMA_ID}.json`]);
  assert.equal(await readFile(paths.markdown(FIGMA_ID), "utf8"), markdown);

  const again = await rebuildCatalog(home, SOURCE, { generatedAt: "2026-12-26T00:00:00.000Z" });
  assert.equal(again.catalog.count, 1);
  assert.equal(again.index.generatedAt, "2026-12-26T00:00:00.000Z");
});

test("resolveStyle accepts full UUID, unique prefixes, and Refero style URLs", async (t) => {
  const home = await makeTempHome(t);
  const { record } = await figmaExtraction();
  await seedHome(home, [record]);

  const cases = [
    FIGMA_ID,
    FIGMA_ID.toUpperCase(),
    "5fd3b3b4",
    "5fd3b3b4-02ab-456a-87aa-e4395636b671",
    "5fd3",
    "5FD3",
    "5fd3b3b4-02ab",
    `https://styles.refero.design/style/${FIGMA_ID}`,
    `https://styles.refero.design/style/${FIGMA_ID}/`,
    `https://styles.refero.design/style/${FIGMA_ID}?ref=x`,
    "https://STYLES.REFERO.DESIGN/style/5fd3b3b4",
    "http://styles.refero.design/style/5fd3b3b4",
  ];
  for (const input of cases) {
    const style = await resolveStyle(home, SOURCE, input);
    assert.equal(style.id, FIGMA_ID, input);
    assert.equal(style.shortId, "5fd3b3b4", input);
  }
});

test("resolveStyle rejects short, unknown, ambiguous, and invalid URLs", async (t) => {
  const home = await makeTempHome(t);
  const records = [
    makeRecord({ id: "abcd1234-1111-4111-8111-111111111111", name: "One" }),
    makeRecord({ id: "abcd1234-2222-4222-8222-222222222222", name: "Two" }),
    makeRecord({ id: "5fd3b3b4-02ab-456a-87aa-e4395636b671", name: "Figma" }),
  ];
  await seedHome(home, records);

  const expectError = async (input, code, exitCode, pattern) => {
    await assert.rejects(
      () => resolveStyle(home, SOURCE, input),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, code);
        assert.equal(error.exitCode, exitCode);
        if (pattern) assert.match(error.message, pattern);
        return true;
      },
    );
  };

  await expectError("5fd", "invalid_id", 2, /too short/);
  await expectError("ffffffff", "style_not_found", 1, /No style matches/);
  await expectError("abcd", "ambiguous_id", 1, /matches 2 styles/);
  await expectError("abcd1234", "ambiguous_id", 1, /matches 2 styles/);
  await expectError("https://example.com/style/5fd3b3b4", "invalid_id", 2, /Not a supported source URL/);
  await expectError("https://styles.refero.design/style/", "invalid_id", 2);
  await expectError("https://styles.refero.design/collections/x", "invalid_id", 2);
  await expectError("ftp://styles.refero.design/style/5fd3b3b4", "invalid_id", 2);
  await expectError("", "usage_error", 2);
  await expectError("https://styles.refero.design/style/ffffffff", "style_not_found", 1);

  await assert.rejects(
    () => resolveStyle(home, SOURCE, "abcd1234"),
    (error) => {
      assert.match(error.hint, /abcd12341, abcd12342/);
      return true;
    },
  );

  const one = await resolveStyle(home, SOURCE, "abcd12341");
  assert.equal(one.id, records[0].id);
  const two = await resolveStyle(home, SOURCE, "abcd1234-2");
  assert.equal(two.id, records[1].id);
});

test("resolveStyle explains an empty catalog", async (t) => {
  const home = await makeTempHome(t);
  await assert.rejects(
    () => resolveStyle(home, SOURCE, "5fd3b3b4"),
    (error) => {
      assert.equal(error.code, "style_not_found");
      assert.match(error.hint, /ds-scout sync/);
      return true;
    },
  );
  const index = await loadStyleIndex(home, SOURCE);
  assert.deepEqual(index, []);
});

test("status reports an empty home without creating a catalog", async (t) => {
  const home = await makeTempHome(t);
  const result = runCli(["status"], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.json.catalogEmpty, true);
  assert.equal(result.json.catalogCount, 0);
  assert.equal(result.json.sources[0].source, SOURCE);
  assert.equal(result.json.sources[0].catalogCount, 0);
  assert.equal(result.json.sources[0].recordCount, 0);
  assert.equal(result.json.sources[0].markdownCount, 0);
  assert.match(result.json.hint, /ds-scout sync/);
  assert.equal(result.json.dataHome.toLowerCase(), home.toLowerCase());
});

test("status reports populated counts and catalog metadata", async (t) => {
  const home = await makeTempHome(t);
  const { record, markdown } = await figmaExtraction();
  await seedHome(home, [record], { [FIGMA_ID]: markdown });
  const result = runCli(["status"], { home });
  assert.equal(result.status, 0);
  assert.equal(result.json.catalogEmpty, false);
  assert.equal(result.json.catalogCount, 1);
  assert.equal(result.json.sources[0].catalogCount, 1);
  assert.equal(result.json.sources[0].recordCount, 1);
  assert.equal(result.json.sources[0].markdownCount, 1);
  assert.equal(result.json.sources[0].syncedAt, null);
  assert.equal(result.json.sources[0].lastSync, null);
  assert.deepEqual(result.json.sources[0].failures, []);
  assert.equal("hint" in result.json, false);
  assert.equal(result.json.version, "0.1.0");
});
