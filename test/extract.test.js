import test from "node:test";
import assert from "node:assert/strict";
import {
  ExtractionError,
  extractMarkdown,
  extractStylePage,
  normalizeStyleRecord,
  parseStyleSitemap,
  validateRecord,
} from "../src/extract/refero-styles.js";
import { decodeHtmlEntities } from "../src/util.js";
import { FIGMA_ID, FIGMA_LASTMOD, figmaExtraction, figmaFixtureHtml } from "./helpers.js";

test("decodeHtmlEntities decodes named and numeric entities exactly once", () => {
  assert.equal(
    decodeHtmlEntities("<b>&amp; &lt;x&gt; &#39; &#x27; &quot; &nbsp;</b>"),
    "<b>& <x> ' ' \" \u00a0</b>",
  );
  assert.equal(decodeHtmlEntities("&amp;lt;"), "&lt;");
  assert.equal(decodeHtmlEntities("&unknown;"), "&unknown;");
});

test("extracts the real Figma style fixture into a normalised record", async () => {
  const { record, markdown } = await figmaExtraction();
  assert.equal(record.id, FIGMA_ID);
  assert.equal(record.shortId, null);
  assert.equal(record.name, "Figma");
  assert.equal(record.website, "https://www.figma.com");
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.source.catalog, "refero-styles");
  assert.equal(record.source.styleId, FIGMA_ID);
  assert.equal(record.source.pageUrl, `https://styles.refero.design/style/${FIGMA_ID}`);
  assert.equal(record.source.lastmod, FIGMA_LASTMOD);
  assert.ok(record.source.keywords.includes("Figma design system"));
  assert.ok(record.source.keywords.includes("DESIGN.md"));

  assert.deepEqual(record.overview, {
    theme: "light",
    industry: "design",
    northStar: "white gallery wall with a single indigo spotlight.",
    description: record.overview.description,
  });
  assert.match(record.overview.description, /^Figma operates as a pure white canvas/);

  assert.equal(record.colors.length, 14);
  const indigo = record.colors.find((color) => color.name === "Electric Indigo");
  assert.deepEqual(indigo, {
    hex: "#4d49fc",
    name: "Electric Indigo",
    role: indigo.role,
    group: "brand",
  });
  assert.match(indigo.role, /Primary CTA buttons/);
  assert.ok(record.colors.some((color) => color.hex === "#000000" && color.group === "neutral"));

  assert.equal(record.surfaces.length, 3);
  assert.deepEqual(record.surfaces[0], {
    hex: "#ffffff",
    name: "Canvas",
    level: 1,
    purpose: "Page background — the dominant surface, almost gallery-white",
  });

  assert.equal(record.typography.length, 2);
  const sans = record.typography[0];
  assert.equal(sans.family, "figmaSans");
  assert.equal(sans.weights, "320, 330, 340, 400, 450, 480, 520, 700");
  assert.equal(sans.sizes, "16, 18, 24, 56, 72");
  assert.equal(sans.lineHeight, "1.00, 1.10, 1.30, 1.35, 1.40, 1.45");
  assert.equal(sans.substitute, "Inter");
  assert.match(sans.role, /^Primary typeface for all UI/);
  assert.equal(sans.features, '"kern"');
  assert.match(sans.tracking, /^-0\.02em at 72px/);

  assert.equal(record.typeScale.length, 6);
  assert.deepEqual(record.typeScale[0], {
    role: "caption",
    size: 12,
    lineHeight: 1.3,
    letterSpacing: 0.48,
  });
  assert.deepEqual(record.typeScaleMeta, { base: 16, ratio: 1.2, name: "Minor Third" });

  assert.deepEqual(record.spacing, {
    radius: { tags: "8px", cards: "16px", icons: "2px", small: "8px", buttons: "50px" },
    elementGap: "12-16px",
    sectionGap: "80-120px",
    cardPadding: "16-24px",
    pageMaxWidth: "1200px",
  });
  assert.match(record.layout, /^Max-width 1200px/);
  assert.match(record.imagery, /^Figma's imagery strategy/);

  assert.equal(record.elevation.length, 1);
  assert.equal(record.elevation[0].element, "Hero Floating Card");
  assert.match(record.elevation[0].style, /^rgba\(0, 0, 0, 0\.1\) 0px 24px 70px/);
  assert.match(record.elevationPhilosophy, /^Figma uses exactly one shadow/);

  assert.equal(record.gradients.length, 2);
  assert.equal(record.gradients[0].type, "conic");
  assert.match(record.gradients[0].value, /^conic-gradient\(/);
  assert.equal(record.gradients[0].colors.length, 2);
  assert.equal("frequency" in record.gradients[0], false);

  assert.equal(record.components.length, 11);
  assert.equal(record.components[0].name, "Hero Floating Card");
  assert.equal(record.dos.length, 7);
  assert.equal(record.donts.length, 7);
  assert.match(record.dos[0], /Electric Indigo/);

  assert.equal(record.similar.length, 5);
  assert.equal(record.similar[0].business, "Linear");
  assert.match(record.similar[0].why, /^Same ultra-light display weight/);

  assert.deepEqual(record.media, {
    screenshot:
      "https://images.refero.design/styles/refero.design/image/451c0fce-2d63-4cf2-a504-7438557a7f1d.jpg",
    thumbnail:
      "https://images.refero.design/styles/refero.design/image/f48bc139-b64e-4919-91a5-f5fc669709a3.jpg",
    previewVideo: null,
    previewVideoPoster: null,
    detailPreviewVideo: null,
    detailPreviewVideoPoster: null,
    icon: null,
  });

  assert.deepEqual(validateRecord(record), []);
  assert.equal(typeof markdown, "string");
});

test("extracts and decodes the real DESIGN.md markdown block", async () => {
  const { markdown } = await figmaExtraction();
  assert.ok(markdown.length > 20000);
  assert.ok(markdown.startsWith("# Figma — Style Reference\n"));
  assert.match(markdown, /\n> white gallery wall with a single indigo spotlight\.\n/);
  assert.ok(markdown.includes("## Agent Prompt Guide"));
  assert.ok(markdown.includes("## Quick Start"));
  assert.ok(markdown.includes("### CSS Custom Properties"));
  assert.ok(markdown.includes("### Tailwind v4"));
  assert.ok(markdown.includes("## Radius System"));
  assert.ok(markdown.includes("## Similar Brands"));
  assert.equal(markdown.includes("&gt;"), false);
  assert.equal(markdown.includes("&amp;"), false);
  assert.equal(markdown.includes("&#x27;"), false);
  assert.equal(markdown.includes("&quot;"), false);
  assert.ok(markdown.trimEnd().endsWith("```"));
});

test("fixture really contains encoded HTML entities in the markdown source", async () => {
  const raw = await figmaFixtureHtml();
  const match = raw.match(/<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/);
  assert.ok(match);
  assert.ok(match[1].includes("&gt;"));
  assert.ok(match[1].includes("&#x27;"));
  assert.equal(extractMarkdown(raw), decodeHtmlEntities(match[1]));
});

test("normalises source-shaped payloads and filters unusable values", () => {
  const record = normalizeStyleRecord({
    id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    props: {
      styleId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      screenshotUrl: "https://img.example/shot.png",
      previewVideoUrl: "https://img.example/preview.mp4",
      previewVideoPosterUrl: "https://img.example/poster.jpg",
      previewVideoDetailUrl: null,
      previewVideoDetailPosterUrl: null,
    },
    result: {
      meta: { url: "https://example.com", siteName: "Example" },
      raw: {
        colors: { tokens: [{ hex: "#000000", frequency: 999 }] },
        typography: {
          scale: { base: 16, ratio: 1.25, name: "Major Third", confidence: 1 },
          fonts: [{ family: "Example Sans", frequency: 50 }],
        },
        gradients: [
          {
            type: "linear",
            value: "linear-gradient(red, blue)",
            colors: ["red", "blue", "red"],
            frequency: 4,
          },
        ],
      },
      designSystem: {
        theme: "dark",
        industry: "fintech",
        northStar: "dark terminal",
        description: "A dark interface.",
        colors: [
          { hex: "#0A0A0A", name: "Ink", role: "Background", group: "neutral" },
          { hex: "not-a-color", name: "Broken", role: "", group: "" },
        ],
        surfaces: [
          { hex: "#111111", name: "Panel", level: 2, purpose: "Cards" },
          { hex: "nope", name: "Broken" },
        ],
        typography: [
          {
            family: "Example Sans",
            weight: ["400", "700"],
            sizes: ["16", "24"],
            lineHeight: "1.4",
            letterSpacing: "-0.01em",
            substitute: "Inter",
            role: "Body text",
            fontFeatureSettings: '"kern"',
          },
          { family: "", weight: "400" },
        ],
        typeScale: [
          { role: "body", size: "16", lineHeight: 1.5, letterSpacing: 0 },
          { role: "broken", size: "big" },
        ],
        spacing: {
          radius: {
            cards: "16px",
            pills: "16777200px",
            tags: "9999px",
            huge: "10001px",
            wide: "10000px",
          },
          elementGap: "12px",
          sectionGap: null,
          cardPadding: "24px",
          maxWidth: "1200px",
        },
        layout: "Single column.",
        elevation: [{ style: "0 2px 4px rgba(0,0,0,.2)", element: "Card" }, "none"],
        gradients: undefined,
        components: [
          { name: "Button", role: "CTA", description: "Pill button" },
          { name: "", role: "", description: "" },
        ],
        dos: ["Do one thing", ""],
        donts: ["Don't do another"],
        imagery: "Screenshots.",
        similar: [{ business: "Linear", why: "Dark and restrained" }, { business: "", why: "" }],
        customSections: [{ title: "Ignored", content: "$1e" }],
      },
      screenshot: {
        url: "https://img.example/shot.png",
        thumbnail: "https://img.example/thumb.png",
      },
    },
    summary: {
      siteName: "Example",
      description: "Header description",
      northStar: "Header north star",
      screenshotUrl: "https://img.example/shot.png",
      previewVideoUrl: null,
      url: "https://example.com",
      iconUrl: "https://img.example/icon.png",
    },
    keywords: ["Example design system", "Example colors"],
    fetchedAt: "2026-12-25T00:00:00.000Z",
    lastmod: "2026-01-01T00:00:00.000Z",
    pageUrl: "https://styles.refero.design/style/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  });

  assert.deepEqual(record.colors, [
    { hex: "#0a0a0a", name: "Ink", role: "Background", group: "neutral" },
  ]);
  assert.equal(record.surfaces.length, 1);
  assert.equal(record.typography.length, 1);
  assert.deepEqual(record.typography[0], {
    family: "Example Sans",
    weights: "400, 700",
    sizes: "16, 24",
    lineHeight: "1.4",
    tracking: "-0.01em",
    substitute: "Inter",
    role: "Body text",
    features: '"kern"',
  });
  assert.equal(record.typeScale.length, 1);
  assert.equal(record.typeScale[0].size, 16);
  assert.deepEqual(record.typeScaleMeta, { base: 16, ratio: 1.25, name: "Major Third" });
  assert.equal(record.spacing.pageMaxWidth, "1200px");
  assert.equal(record.spacing.sectionGap, null);
  assert.deepEqual(record.spacing.radius, { cards: "16px", tags: "9999px", wide: "10000px" });
  assert.equal(record.elevation.length, 2);
  assert.equal(record.gradients.length, 1);
  assert.deepEqual(record.gradients[0].colors, ["red", "blue"]);
  assert.equal(record.components.length, 1);
  assert.deepEqual(record.dos, ["Do one thing"]);
  assert.deepEqual(record.similar, [{ business: "Linear", why: "Dark and restrained" }]);
  assert.equal(record.elevationPhilosophy, null);
  assert.deepEqual(record.source.keywords, ["Example design system", "Example colors"]);
  assert.equal(record.source.lastmod, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(record.media, {
    screenshot: "https://img.example/shot.png",
    thumbnail: "https://img.example/thumb.png",
    previewVideo: "https://img.example/preview.mp4",
    previewVideoPoster: "https://img.example/poster.jpg",
    detailPreviewVideo: null,
    detailPreviewVideoPoster: null,
    icon: "https://img.example/icon.png",
  });
  assert.deepEqual(validateRecord(record), []);
});

function minimalPageHtml({ id, designSystem, summary = true }) {
  const props = {
    styleId: id,
    result: {
      meta: { url: "https://example.com", siteName: "Minimal" },
      raw: {},
      designSystem,
      screenshot: { url: "https://img.example/shot.jpg", thumbnail: "https://img.example/thumb.jpg" },
    },
  };
  const flight = JSON.stringify(props);
  const summaryChunk = summary
    ? `\n1f:${JSON.stringify([
        "$",
        "$L2f",
        null,
        {
          siteName: "Minimal",
          description: "Minimal description",
          northStar: "minimal north star",
          screenshotUrl: "https://img.example/shot.jpg",
          previewVideoUrl: null,
          previewVideoPosterUrl: null,
          previewVideoDetailUrl: null,
          previewVideoDetailPosterUrl: null,
          url: "https://example.com",
          iconUrl: null,
        },
      ])}\n`
    : "";
  return `<html><body><script>self.__next_f.push([1,${JSON.stringify(flight + summaryChunk)}])</script><pre><code># Minimal — Style Reference
</code></pre></body></html>`;
}

test("extractStylePage validates payload presence and required fields", () => {
  const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const good = minimalPageHtml({
    id,
    designSystem: {
      theme: "dark",
      colors: [{ hex: "#101010", name: "Ink", role: "bg", group: "neutral" }],
      typography: [{ family: "Mono", weight: "400", sizes: "14", lineHeight: "1.4" }],
    },
  });
  const { record, markdown } = extractStylePage(good, { id, pageUrl: `https://styles.refero.design/style/${id}` });
  assert.equal(record.name, "Minimal");
  assert.equal(record.overview.theme, "dark");
  assert.equal(record.overview.northStar, "minimal north star");
  assert.equal(record.colors.length, 1);
  assert.equal(markdown, "# Minimal — Style Reference\n");

  assert.throws(() => extractStylePage("<html></html>", { id }), ExtractionError);
  assert.throws(
    () =>
      extractStylePage(
        minimalPageHtml({
          id,
          designSystem: { theme: "neon", colors: [{ hex: "#101010" }], typography: [{ family: "Mono" }] },
        }),
        { id },
      ),
    /theme/,
  );
  assert.throws(
    () =>
      extractStylePage(
        minimalPageHtml({ id, designSystem: { theme: "light", colors: [], typography: [{ family: "Mono" }] } }),
        { id },
      ),
    /colors/,
  );
  assert.throws(
    () =>
      extractStylePage(
        minimalPageHtml({ id, designSystem: { theme: "light", colors: [{ hex: "#ffffff" }] } }),
        { id },
      ),
    /typography/,
  );
});

test("mixed or missing source theme is mapped from canvas luminance", () => {
  const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const base = {
    id,
    colors: [{ hex: "#5e51f8", name: "Violet", role: "Brand", group: "brand" }],
    typography: [{ family: "Inter", weight: "400", sizes: "16", lineHeight: "1.5" }],
  };
  const lightMixed = minimalPageHtml({
    id,
    designSystem: {
      ...base,
      theme: "mixed",
      surfaces: [
        { hex: "#f8fafc", name: "Page Background", level: 0, purpose: "Light canvas" },
        { hex: "#251544", name: "Dark Depth", level: 3, purpose: "Hero gradient base" },
      ],
    },
  });
  const lightRecord = extractStylePage(lightMixed, { id }).record;
  assert.equal(lightRecord.overview.theme, "light");
  assert.deepEqual(validateRecord(lightRecord), []);

  const darkMissing = minimalPageHtml({
    id,
    designSystem: {
      ...base,
      surfaces: [{ hex: "#0b0b12", name: "Canvas", level: "0", purpose: "Dark page" }],
    },
  });
  const darkRecord = extractStylePage(darkMissing, { id }).record;
  assert.equal(darkRecord.overview.theme, "dark");

  const fromColor = minimalPageHtml({
    id,
    designSystem: {
      ...base,
      theme: "mixed",
      colors: [
        { hex: "#101014", name: "Page Background", role: "Canvas background", group: "neutral" },
        { hex: "#ff5c5c", name: "Coral", role: "Action", group: "accent" },
      ],
    },
  });
  assert.equal(extractStylePage(fromColor, { id }).record.overview.theme, "dark");

  const unknownNoBackground = minimalPageHtml({
    id,
    designSystem: { ...base, theme: "mixed", colors: [{ hex: "#ff5c5c", name: "Coral", role: "Action" }] },
  });
  assert.throws(() => extractStylePage(unknownNoBackground, { id }), /theme/);
});

test("parseStyleSitemap keeps only valid style URLs and lastmod values", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>https://styles.refero.design/style/11111111-1111-4111-8111-111111111111</loc><lastmod>2026-09-24T18:02:28.074Z</lastmod></url>
<url><loc>https://styles.refero.design/style/22222222-2222-4222-8222-222222222222/</loc></url>
<url><loc>https://styles.refero.design/style/not-a-uuid</loc><lastmod>2026-01-01T00:00:00.000Z</lastmod></url>
<url><loc>https://styles.refero.design/collections/abc</loc><lastmod>2026-01-01T00:00:00.000Z</lastmod></url>
<url><loc>https://styles.refero.design/style/11111111-1111-4111-8111-111111111111</loc><lastmod>2026-09-24T18:02:28.074Z</lastmod></url>
</urlset>`;
  const entries = parseStyleSitemap(xml);
  assert.deepEqual(entries, [
    {
      id: "11111111-1111-4111-8111-111111111111",
      url: "https://styles.refero.design/style/11111111-1111-4111-8111-111111111111",
      lastmod: "2026-09-24T18:02:28.074Z",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      url: "https://styles.refero.design/style/22222222-2222-4222-8222-222222222222",
      lastmod: null,
    },
  ]);
  assert.throws(() => parseStyleSitemap("<urlset></urlset>"), ExtractionError);
  assert.throws(() => parseStyleSitemap(""), ExtractionError);
});
