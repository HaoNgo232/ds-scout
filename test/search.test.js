import test from "node:test";
import assert from "node:assert/strict";
import { buildCatalog } from "../src/catalog.js";
import { searchCatalog } from "../src/search.js";
import { FIGMA_ID, SOURCE, figmaExtraction, makeRecord } from "./helpers.js";

async function fixtureEntries() {
  const { record: figma } = await figmaExtraction();
  const records = [
    figma,
    makeRecord({
      id: "11111111-1111-4111-8111-111111111111",
      name: "Seedbank",
      website: "https://seedbank.example",
      theme: "dark",
      industry: "fintech",
      northStar: "confident dark dashboard for modern banking",
      description:
        "A dark fintech dashboard with dense data tables, bold neon lime accents and crisp grotesk type. Built for operators who move money quickly.",
      colors: [
        { hex: "#0a0f0a", name: "Night Ledger", role: "canvas", group: "neutral" },
        { hex: "#c6ff4a", name: "Signal Lime", role: "primary action", group: "accent" },
      ],
      fonts: ["Seedbank Grotesk"],
      media: { previewVideo: "https://images.example/seedbank-preview.mp4" },
      components: [
        {
          name: "Balance Card",
          role: "dashboard metric",
          description: "dark surface with lime sparkline",
        },
      ],
      dos: ["Use Signal Lime for one metric per view"],
      layout: "Dense dashboard grid with a persistent balance rail.",
      imagery: "Product screenshots on charcoal.",
    }),
    makeRecord({
      id: "22222222-2222-4222-8222-222222222222",
      name: "Editorial Light",
      website: "https://editorial.example",
      theme: "light",
      industry: "media",
      description: "Warm editorial magazine with serif headlines on cream paper.",
      colors: ["#fff8e7"],
      fonts: ["Editorial Serif"],
      layout: "Long-form article column.",
      imagery: "Full-bleed photography.",
    }),
    makeRecord({
      id: "33333333-3333-4333-8333-333333333333",
      name: "Acme Studio",
      website: "https://acme.example",
      theme: "light",
      industry: "design",
      description:
        "A Figma-like white canvas with indigo highlights, figma style controls and gallery cards for figma teams.",
      colors: ["#4d49fc"],
      fonts: ["Acme Sans"],
    }),
    makeRecord({
      id: "44444444-4444-4444-8444-444444444444",
      name: "Linear",
      website: "https://linear.app",
      theme: "dark",
      industry: "productivity",
      description: "Dark product planning tool for software teams, with dense keyboard-first views.",
      colors: ["#5e6ad2"],
      fonts: ["Linear Sans"],
      media: { previewVideo: "https://images.example/linear-preview.mp4" },
    }),
    makeRecord({
      id: "55555555-5555-4555-8555-555555555555",
      name: "Studio Flow",
      website: "https://arc.company",
      theme: "light",
      industry: "productivity",
      description: "Calm workflow boards with pastel status pills.",
      colors: ["#f4f1ea"],
      fonts: ["Flow Sans"],
    }),
    makeRecord({
      id: "66666666-6666-4666-8666-666666666666",
      name: "Arc Notes",
      website: "https://notes.example",
      theme: "dark",
      industry: "productivity",
      description: "Note taking with linked pages.",
      colors: ["#222222"],
      fonts: ["Notes Sans"],
    }),
  ];
  const { entries } = buildCatalog(records, { source: SOURCE, generatedAt: "2026-12-25T00:00:00.000Z" });
  return entries;
}

test("search ranks exact name matches and exposes compact result fields", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "figma" });
  assert.equal(result.query, "figma");
  assert.equal(result.results[0].name, "Figma");
  assert.equal(result.results[0].id, "5fd3b3b4");
  assert.ok(result.total >= 2);
  assert.ok(result.results.some((item) => item.name === "Acme Studio"));
  assert.deepEqual(Object.keys(result.results[0]), [
    "id",
    "name",
    "source",
    "type",
    "website",
    "theme",
    "industry",
    "summary",
    "colors",
    "fonts",
    "video",
  ]);
  assert.equal(result.results[0].website, "https://www.figma.com");
  assert.equal(result.results[0].theme, "light");
  assert.equal(result.results[0].industry, "design");
  assert.deepEqual(result.results[0].fonts, ["figmaSans", "figmaMono"]);
  assert.equal(result.results[0].video, false);
  assert.equal(result.results[0].colors.length, 6);
  assert.ok(result.results[0].colors.every((color) => /^#[0-9a-f]{6}$/i.test(color)));

  const nameInQuery = searchCatalog(entries, { query: "figma look" });
  assert.equal(nameInQuery.results[0].name, "Figma");
});

test("search favours an exact host label over a name token", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "arc" });
  assert.equal(result.results[0].name, "Studio Flow");
  assert.ok(result.results.some((item) => item.name === "Arc Notes"));
  assert.ok(
    result.results.findIndex((item) => item.name === "Studio Flow") <
      result.results.findIndex((item) => item.name === "Arc Notes"),
  );
});

test("search ranks multi-term coverage above partial matches", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "dark fintech dashboard", limit: 5 });
  assert.equal(result.results[0].name, "Seedbank");
  assert.equal(result.query, "dark fintech dashboard");
  assert.equal(result.returned, result.results.length);
  assert.ok(result.returned <= 5);
  assert.ok(result.total >= 2);
  assert.ok(result.results.some((item) => item.name === "Linear"));
  assert.equal(result.results.some((item) => item.name === "Editorial Light"), false);
  assert.equal(result.results[0].video, true);
});

test("search handles simple plural stemming and punctuation", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "DASHBOARDS!" });
  assert.equal(result.results[0].name, "Seedbank");
  const hyphen = searchCatalog(entries, { query: "keyboard-first" });
  assert.equal(hyphen.results[0].name, "Linear");
});

test("search filters by theme, industry, and video", async () => {
  const entries = await fixtureEntries();

  const dark = searchCatalog(entries, { query: "dark", theme: "dark", limit: 10 });
  assert.deepEqual(dark.results.map((item) => item.name).sort(), ["Arc Notes", "Linear", "Seedbank"]);
  assert.ok(dark.results.every((item) => item.theme === "dark"));

  const fintech = searchCatalog(entries, { query: "dark", industry: "fintech" });
  assert.deepEqual(fintech.results.map((item) => item.name), ["Seedbank"]);

  const caseInsensitiveIndustry = searchCatalog(entries, { query: "dark", industry: "FINTECH" });
  assert.deepEqual(caseInsensitiveIndustry.results.map((item) => item.name), ["Seedbank"]);

  const videos = searchCatalog(entries, { video: true });
  assert.deepEqual(videos.results.map((item) => item.name).sort(), ["Linear", "Seedbank"]);
  assert.ok(videos.results.every((item) => item.video === true));

  const combined = searchCatalog(entries, { query: "dashboard", theme: "dark", video: true, limit: 5 });
  assert.deepEqual(combined.results.map((item) => item.name), ["Seedbank"]);

  const noFilterMatch = searchCatalog(entries, { theme: "light", industry: "fintech" });
  assert.equal(noFilterMatch.total, 0);
  assert.deepEqual(noFilterMatch.results, []);
});

test("search returns zero matches cleanly", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "quantum zebra" });
  assert.deepEqual(result, {
    query: "quantum zebra",
    total: 0,
    returned: 0,
    results: [],
    hint: "No styles matched the query. Try broader or different terms.",
  });
  assert.equal(searchCatalog(entries, { query: "dark", theme: "neon" }).total, 0);

  const bogusIndustry = searchCatalog(entries, { industry: "bogus" });
  assert.equal(bogusIndustry.total, 0);
  assert.match(bogusIndustry.hint, /Valid industries: agency, ai, crypto/);
  assert.equal("hint" in searchCatalog(entries, { industry: "productivity" }), false);

  const relaxed = searchCatalog(entries, { theme: "light", industry: "fintech" });
  assert.match(relaxed.hint, /relaxing the filters/);

  const emptyCatalog = searchCatalog([], { query: "fintech" });
  assert.match(emptyCatalog.hint, /ds-scout sync/);
});

test("browse mode sorts by name, counts before limiting, and respects filters", async () => {
  const entries = await fixtureEntries();
  const all = searchCatalog(entries, { limit: 6 });
  assert.equal(all.query, "");
  assert.equal(all.total, 7);
  assert.equal(all.returned, 6);
  assert.deepEqual(
    all.results.map((item) => item.name),
    ["Acme Studio", "Arc Notes", "Editorial Light", "Figma", "Linear", "Seedbank"],
  );

  const light = searchCatalog(entries, { theme: "light", limit: 10 });
  assert.equal(light.total, 4);
  assert.deepEqual(light.results.map((item) => item.name), [
    "Acme Studio",
    "Editorial Light",
    "Figma",
    "Studio Flow",
  ]);

  const industry = searchCatalog(entries, { industry: "productivity", limit: 1 });
  assert.equal(industry.total, 3);
  assert.equal(industry.returned, 1);
  assert.equal(industry.results[0].name, "Arc Notes");

  const notFoundTheme = searchCatalog(entries, { theme: "sepia" });
  assert.equal(notFoundTheme.total, 0);
  assert.equal(notFoundTheme.returned, 0);
});

test("query limit truncates results while total counts all matches", async () => {
  const entries = await fixtureEntries();
  const result = searchCatalog(entries, { query: "dark", limit: 1 });
  assert.equal(result.returned, 1);
  assert.ok(result.total >= 2);
  assert.equal(result.results.length, 1);
});
