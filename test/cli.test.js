import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  FIGMA_ID,
  SOURCE,
  figmaExtraction,
  makeRecord,
  makeTempHome,
  runCli,
  seedHome,
} from "./helpers.js";

const NUXT_ID = "d9a19632-e9ee-4c9c-849b-ed48b1c43ee7";
const EDITORIAL_ID = "22222222-2222-4222-8222-222222222222";

async function seededHome(t) {
  const home = await makeTempHome(t);
  const { record: figma, markdown } = await figmaExtraction();
  const nuxt = makeRecord({
    id: NUXT_ID,
    name: "Nuxt",
    website: "https://nuxt.com",
    theme: "dark",
    industry: "framework",
    northStar: "dark terminal glow",
    description: "Dark developer framework site with terminal glow and green accents.",
    colors: ["#00dc82", "#020420"],
    fonts: ["Nuxt Sans"],
    typeScaleMeta: { base: 16, ratio: 1.333, name: "Perfect Fourth" },
    spacing: {
      radius: { cards: "12px", buttons: "8px" },
      elementGap: "16px",
      sectionGap: "96px",
      cardPadding: "20px",
      pageMaxWidth: "1400px",
    },
    similar: [
      { business: "Vue", why: "Same ecosystem" },
      { business: "Vite", why: "Same tooling family" },
      { business: "Astro", why: "Modern docs energy" },
      { business: "Svelte", why: "Fourth should be dropped" },
    ],
    media: {
      screenshot: "https://images.refero.design/nuxt-shot.jpg",
      thumbnail: "https://images.refero.design/nuxt-thumb.jpg",
      previewVideo: "https://images.refero.design/nuxt-preview.mp4",
      previewVideoPoster: "https://images.refero.design/nuxt-poster.jpg",
      detailPreviewVideo: "https://images.refero.design/nuxt-detail.mp4",
      detailPreviewVideoPoster: "https://images.refero.design/nuxt-detail-poster.jpg",
    },
  });
  const editorial = makeRecord({
    id: EDITORIAL_ID,
    name: "Editorial Light",
    website: "https://editorial.example",
    theme: "light",
    industry: "media",
    description: "Warm editorial magazine with serif headlines on cream paper.",
    colors: ["#fff8e7"],
    fonts: ["Editorial Serif"],
  });
  await seedHome(home, [figma, nuxt, editorial], { [FIGMA_ID]: markdown });
  const { markdown: figmaMarkdown } = await figmaExtraction();
  return { home, figma, figmaMarkdown };
}

function expectError(result, { exitCode, code }) {
  assert.equal(result.status, exitCode);
  assert.equal(result.stdout, "");
  assert.ok(result.errorJson, `stderr should be JSON: ${result.stderr}`);
  assert.equal(result.errorJson.error.code, code);
  assert.equal(typeof result.errorJson.error.message, "string");
  assert.ok(result.errorJson.error.message.length > 0);
  return result.errorJson.error;
}

test("help and version output go to stdout with exit 0", () => {
  for (const args of [["--help"], ["-h"], ["help"], [], ["help", "show"], ["show", "--help"], ["search", "-h"]]) {
    const result = runCli(args);
    assert.equal(result.status, 0, args.join(" "));
    assert.equal(result.stderr, "", args.join(" "));
    assert.match(result.stdout, /ds-scout/);
    assert.match(result.stdout, /--help/);
    assert.equal(result.json, null);
  }
  const top = runCli(["help"]);
  assert.match(top.stdout, /ds-scout search/);
  const showHelp = runCli(["help", "show"]);
  assert.match(showHelp.stdout, /ds-scout show <id>/);
  assert.match(showHelp.stdout, /--sections/);
  const syncHelp = runCli(["sync", "--help"]);
  assert.match(syncHelp.stdout, /--concurrency/);
  assert.match(syncHelp.stdout, /--refresh/);
  assert.match(syncHelp.stdout, /failures:\[\{id, url, code, message\}\]/);
  const searchHelp = runCli(["search", "--help"]);
  assert.match(searchHelp.stdout, /Valid: agency, ai, crypto, design, devtools, ecommerce, fintech, media, other, productivity, saas/);

  const version = runCli(["--version"]);
  assert.equal(version.status, 0);
  assert.equal(version.stderr, "");
  assert.equal(version.stdout, "0.1.0\n");
});

test("search CLI returns JSON envelopes and applies filters and limits", async (t) => {
  const { home } = await seededHome(t);

  const browse = runCli(["search", "--limit", "5"], { home });
  assert.equal(browse.status, 0);
  assert.equal(browse.stderr, "");
  assert.equal(browse.json.query, "");
  assert.equal(browse.json.total, 3);
  assert.equal(browse.json.returned, 3);
  assert.deepEqual(browse.json.results.map((item) => item.name), ["Editorial Light", "Figma", "Nuxt"]);

  const ranked = runCli(["search", "dark terminal"], { home });
  assert.equal(ranked.status, 0);
  assert.equal(ranked.json.query, "dark terminal");
  assert.equal(ranked.json.results[0].name, "Nuxt");
  assert.equal(ranked.json.results[0].id, "d9a19632");
  assert.equal(ranked.json.results[0].video, true);
  assert.deepEqual(ranked.json.results[0].colors, ["#00dc82", "#020420"]);

  const dark = runCli(["search", "--theme", "dark"], { home });
  assert.equal(dark.json.total, 1);
  assert.deepEqual(dark.json.results.map((item) => item.name), ["Nuxt"]);

  const light = runCli(["search", "--theme", "LIGHT", "--limit", "1"], { home });
  assert.equal(light.json.total, 2);
  assert.equal(light.json.returned, 1);
  assert.equal(light.json.results[0].name, "Editorial Light");

  const video = runCli(["search", "--video"], { home });
  assert.equal(video.json.total, 1);
  assert.equal(video.json.results[0].name, "Nuxt");

  const industry = runCli(["search", "--industry", "FRAMEWORK"], { home });
  assert.equal(industry.json.total, 1);
  assert.equal(industry.json.results[0].name, "Nuxt");

  const none = runCli(["search", "quantum zebra"], { home });
  assert.equal(none.status, 0);
  assert.equal(none.stderr, "");
  assert.equal(none.json.total, 0);
  assert.equal(none.json.returned, 0);
  assert.deepEqual(none.json.results, []);
  assert.match(none.json.hint, /broader or different terms/);

  const bogusIndustry = runCli(["search", "--industry", "bogus"], { home });
  assert.equal(bogusIndustry.status, 0);
  assert.equal(bogusIndustry.stderr, "");
  assert.equal(bogusIndustry.json.total, 0);
  assert.match(bogusIndustry.json.hint, /Valid industries: agency, ai, crypto/);
});

test("search works on an empty catalog", async (t) => {
  const home = await makeTempHome(t);
  const result = runCli(["search", "fintech"], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.deepEqual(result.json, {
    query: "fintech",
    total: 0,
    returned: 0,
    results: [],
    hint: "Catalog is empty. Run `ds-scout sync` to populate it.",
  });
});

test("show returns full records, selected sections, and resolves prefixes and URLs", async (t) => {
  const { home } = await seededHome(t);

  const full = runCli(["show", "5fd3b3b4"], { home });
  assert.equal(full.status, 0);
  assert.equal(full.stderr, "");
  assert.equal(full.json.id, FIGMA_ID);
  assert.equal(full.json.shortId, "5fd3b3b4");
  assert.equal(full.json.name, "Figma");
  assert.equal(full.json.overview.theme, "light");
  assert.equal(full.json.colors.length, 14);
  assert.equal(full.json.media.previewVideo, null);
  assert.equal(full.json.source.styleId, FIGMA_ID);
  assert.equal("markdown" in full.json, false);
  assert.equal(JSON.stringify(full.json).includes("## Agent Prompt Guide"), false);

  const sections = runCli(["show", "5fd3b3b4", "--sections", "colors,typography"], { home });
  assert.equal(sections.status, 0);
  assert.equal(sections.stderr, "");
  assert.deepEqual(Object.keys(sections.json), [
    "id",
    "shortId",
    "name",
    "website",
    "type",
    "colors",
    "typography",
    "typeScale",
    "typeScaleMeta",
  ]);
  assert.equal(sections.json.colors.length, 14);
  assert.equal(sections.json.typography[0].family, "figmaSans");
  assert.equal(sections.json.typeScale.length, 6);
  assert.deepEqual(sections.json.typeScaleMeta, { base: 16, ratio: 1.2, name: "Minor Third" });
  assert.equal("overview" in sections.json, false);
  assert.equal("spacing" in sections.json, false);

  const single = runCli(["show", "5fd3b3b4", "--sections", "guidelines"], { home });
  assert.deepEqual(Object.keys(single.json), ["id", "shortId", "name", "website", "type", "dos", "donts"]);
  assert.equal(single.json.dos.length, 7);

  const mediaOnly = runCli(["show", "5fd3", "--sections", "media"], { home });
  assert.equal(mediaOnly.json.shortId, "5fd3b3b4");
  assert.equal(mediaOnly.json.media.screenshot.startsWith("https://images.refero.design/"), true);

  const upper = runCli(["show", "5FD3B3B4"], { home });
  assert.equal(upper.json.id, FIGMA_ID);

  const fromUrl = runCli(["show", `https://styles.refero.design/style/${FIGMA_ID}`], { home });
  assert.equal(fromUrl.json.id, FIGMA_ID);

  const unknownSection = runCli(["show", "5fd3b3b4", "--sections", "colors,bogus"], { home });
  const error = expectError(unknownSection, { exitCode: 2, code: "usage_error" });
  assert.match(error.hint, /colors, surfaces, typography/);

  const emptySections = runCli(["show", "5fd3b3b4", "--sections", ","], { home });
  expectError(emptySections, { exitCode: 2, code: "usage_error" });

  const noId = runCli(["show"], { home });
  expectError(noId, { exitCode: 2, code: "usage_error" });

  const short = runCli(["show", "5fd"], { home });
  expectError(short, { exitCode: 2, code: "invalid_id" });

  const missing = runCli(["show", "ffffffff"], { home });
  const missingError = expectError(missing, { exitCode: 1, code: "style_not_found" });
  assert.match(missingError.hint, /search/);

  const badUrl = runCli(["show", "https://example.com/style/5fd3b3b4"], { home });
  expectError(badUrl, { exitCode: 2, code: "invalid_id" });
});

test("show on an empty catalog points at sync", async (t) => {
  const home = await makeTempHome(t);
  const result = runCli(["show", "5fd3b3b4"], { home });
  const error = expectError(result, { exitCode: 1, code: "style_not_found" });
  assert.match(error.hint, /ds-scout sync/);
});

test("compare requires 2-4 styles and returns compact comparable rows", async (t) => {
  const { home } = await seededHome(t);

  const result = runCli(["compare", "5fd3b3b4", "d9a19632"], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.json.count, 2);
  assert.equal(result.json.styles.length, 2);
  const [figma, nuxt] = result.json.styles;
  assert.deepEqual(Object.keys(figma), [
    "id",
    "shortId",
    "name",
    "website",
    "source",
    "type",
    "overview",
    "colors",
    "fonts",
    "radius",
    "spacing",
    "typeBase",
    "typeRatio",
    "motion",
    "similar",
  ]);
  assert.equal(figma.name, "Figma");
  assert.equal(figma.overview.theme, "light");
  assert.equal(figma.overview.industry, "design");
  assert.deepEqual(figma.fonts, ["figmaSans", "figmaMono"]);
  assert.equal(figma.radius.buttons, "50px");
  assert.equal(figma.radius.cards, "16px");
  assert.equal(figma.spacing.cardPadding, "16-24px");
  assert.equal(figma.spacing.pageMaxWidth, "1200px");
  assert.equal(figma.typeBase, 16);
  assert.equal(figma.typeRatio, 1.2);
  assert.deepEqual(figma.motion, { video: false, previewVideo: null, detailPreviewVideo: null });
  assert.equal(figma.similar.length, 3);
  assert.equal(figma.similar[0], "Linear");
  assert.ok(figma.colors.length > 6);
  assert.ok(figma.colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)));

  assert.equal(nuxt.name, "Nuxt");
  assert.equal(nuxt.typeRatio, 1.333);
  assert.equal(nuxt.radius.buttons, "8px");
  assert.deepEqual(nuxt.motion, {
    video: true,
    previewVideo: "https://images.refero.design/nuxt-preview.mp4",
    detailPreviewVideo: "https://images.refero.design/nuxt-detail.mp4",
  });
  assert.deepEqual(nuxt.similar, ["Vue", "Vite", "Astro"]);

  const third = runCli(["compare", "5fd3b3b4", "d9a19632", "22222222"], { home });
  assert.equal(third.status, 0);
  assert.equal(third.json.count, 3);
  assert.equal(third.json.styles[2].name, "Editorial Light");
  assert.equal(third.json.styles[2].typeBase, null);
  assert.equal(third.json.styles[2].typeRatio, null);

  expectError(runCli(["compare", "5fd3b3b4"], { home }), { exitCode: 2, code: "usage_error" });
  expectError(runCli(["compare"], { home }), { exitCode: 2, code: "usage_error" });
  expectError(
    runCli(["compare", "5fd3b3b4", "d9a19632", "22222222", "11111111", "33333333"], { home }),
    { exitCode: 2, code: "usage_error" },
  );
  const missing = runCli(["compare", "5fd3b3b4", "ffffffff"], { home });
  expectError(missing, { exitCode: 1, code: "style_not_found" });
  const badFirst = runCli(["compare", "abc", "d9a19632"], { home });
  expectError(badFirst, { exitCode: 2, code: "invalid_id" });
});

test("design-md writes markdown verbatim to stdout without --out", async (t) => {
  const { home, figmaMarkdown } = await seededHome(t);
  const result = runCli(["design-md", "5fd3b3b4"], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, figmaMarkdown);
  assert.equal(result.json, null);
  assert.ok(result.stdout.startsWith("# Figma — Style Reference\n"));

  const fromUrl = runCli(["design-md", `https://styles.refero.design/style/${FIGMA_ID}`], { home });
  assert.equal(fromUrl.stdout, figmaMarkdown);
});

test("design-md --out writes the file atomically and returns metadata JSON", async (t) => {
  const { home, figmaMarkdown } = await seededHome(t);
  const outDir = await makeTempHome(t, "ds-scout-out-");
  const outFile = join(outDir, "nested", "dir", "figma-design.md");
  const result = runCli(["design-md", "5fd3", "--out", outFile], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  const written = await readFile(outFile, "utf8");
  assert.equal(written, figmaMarkdown);
  assert.equal(result.json.id, FIGMA_ID);
  assert.equal(result.json.shortId, "5fd3b3b4");
  assert.equal(result.json.name, "Figma");
  assert.equal(result.json.path.toLowerCase(), resolve(outFile).toLowerCase());
  assert.equal(result.json.bytes, Buffer.byteLength(figmaMarkdown, "utf8"));
  assert.equal(
    result.json.lines,
    figmaMarkdown.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n").length,
  );
  assert.deepEqual(result.json.headings.slice(0, 3), [
    { level: 1, text: "Figma — Style Reference" },
    { level: 2, text: "Tokens — Colors" },
    { level: 2, text: "Tokens — Typography" },
  ]);
  assert.ok(result.json.headings.some((heading) => heading.level === 2 && heading.text === "Quick Start"));
  assert.equal(
    result.json.headings.some((heading) => heading.text.startsWith("--")),
    false,
  );

  const nestedRelative = runCli(["design-md", "5fd3b3b4", "--out", "out/relative-design.md"], {
    home,
    cwd: outDir,
  });
  assert.equal(nestedRelative.status, 0);
  assert.equal(
    nestedRelative.json.path.toLowerCase(),
    resolve(outDir, "out", "relative-design.md").toLowerCase(),
  );
  assert.equal(await readFile(join(outDir, "out", "relative-design.md"), "utf8"), figmaMarkdown);
});

test("design-md reports missing markdown, unknown styles, and bad usage", async (t) => {
  const { home } = await seededHome(t);

  const noMarkdown = runCli(["design-md", "d9a19632"], { home });
  const error = expectError(noMarkdown, { exitCode: 1, code: "no_design_md" });
  assert.match(error.message, /Nuxt/);
  assert.match(error.hint, /--refresh/);

  expectError(runCli(["design-md", "ffffffff"], { home }), { exitCode: 1, code: "style_not_found" });
  expectError(runCli(["design-md"], { home }), { exitCode: 2, code: "usage_error" });
  expectError(runCli(["design-md", "5fd3b3b4", "--out"], { home }), { exitCode: 2, code: "usage_error" });
  expectError(runCli(["design-md", "5fd3b3b4", "--out", ""], { home }), {
    exitCode: 2,
    code: "usage_error",
  });
});

test("media reports URLs and nulls without downloading", async (t) => {
  const { home } = await seededHome(t);

  const motion = runCli(["media", "d9a19632"], { home });
  assert.equal(motion.status, 0);
  assert.equal(motion.stderr, "");
  assert.equal(motion.json.id, NUXT_ID);
  assert.equal(motion.json.shortId, "d9a19632");
  assert.equal(motion.json.name, "Nuxt");
  assert.equal(motion.json.sourcePage, `https://styles.refero.design/style/${NUXT_ID}`);
  assert.equal(motion.json.media.previewVideo, "https://images.refero.design/nuxt-preview.mp4");
  assert.equal(motion.json.media.detailPreviewVideo, "https://images.refero.design/nuxt-detail.mp4");
  assert.equal(motion.json.media.screenshot, "https://images.refero.design/nuxt-shot.jpg");
  assert.equal(typeof motion.json.media.previewVideoPoster, "string");

  const figma = runCli(["media", "5fd3b3b4"], { home });
  assert.equal(figma.status, 0);
  assert.equal(figma.json.media.previewVideo, null);
  assert.match(figma.json.media.screenshot, /^https:\/\/images\.refero\.design\/styles\/refero\.design\/image\//);

  expectError(runCli(["media", "ffffffff"], { home }), { exitCode: 1, code: "style_not_found" });
  expectError(runCli(["media"], { home }), { exitCode: 2, code: "usage_error" });
  expectError(runCli(["media", "d9a19632", "--download"], { home }), {
    exitCode: 2,
    code: "usage_error",
  });
  expectError(runCli(["media", "d9a19632", "--download", ""], { home }), {
    exitCode: 2,
    code: "usage_error",
  });
});

test("usage errors are JSON on stderr with exit 2 and no stdout", async (t) => {
  const { home } = await seededHome(t);

  const cases = [
    ["wat"],
    ["help", "wat"],
    ["--bogus"],
    ["status", "--json"],
    ["status", "extra"],
    ["search", "--limit", "26", "dark"],
    ["search", "--limit", "0"],
    ["search", "--limit", "abc"],
    ["search", "--limit", "-1"],
    ["search", "--limit"],
    ["search", "--theme", "neon"],
    ["search", "--bogus"],
    ["show", "5fd3b3b4", "extra"],
    ["sync", "--source", "nope"],
    ["sync", "--concurrency", "9"],
    ["sync", "--concurrency", "0"],
    ["sync", "--concurrency", "abc"],
    ["sync", "--limit", "0"],
    ["sync", "--limit", "abc"],
    ["sync", "--refresh=yes"],
    ["sync", "extra"],
    ["compare", "5fd3b3b4"],
  ];
  for (const args of cases) {
    const result = runCli(args, { home });
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    assert.ok(result.errorJson, `${args.join(" ")} stderr was: ${result.stderr}`);
    assert.equal(result.errorJson.error.code, "usage_error", args.join(" "));
    assert.equal(typeof result.errorJson.error.message, "string");
    assert.ok(result.errorJson.error.hint, args.join(" "));
  }
});

test("sections list accepts every documented section", async (t) => {
  const { home } = await seededHome(t);
  const all = [
    "overview",
    "colors",
    "surfaces",
    "typography",
    "spacing",
    "elevation",
    "gradients",
    "components",
    "guidelines",
    "imagery",
    "similar",
    "media",
    "source",
  ];
  const result = runCli(["show", "5fd3b3b4", "--sections", all.join(",")], { home });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  for (const section of all) {
    assert.equal(
      result.json[section] !== undefined ||
        (section === "typography" && result.json.typeScale !== undefined) ||
        (section === "spacing" && result.json.layout !== undefined) ||
        (section === "elevation" && "elevationPhilosophy" in result.json) ||
        (section === "guidelines" && Array.isArray(result.json.dos)),
      true,
      section,
    );
  }
  assert.equal(result.json.overview.theme, "light");
  assert.equal(result.json.source.catalog, SOURCE);
});
