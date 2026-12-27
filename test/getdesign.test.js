import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  extractDesignPage,
  getdesignAdapter,
  parseDesignUrl,
  parseIndexPage,
} from "../src/extract/getdesign.js";
import { ExtractionError } from "../src/extract/errors.js";
import { readRecord } from "../src/store.js";
import { syncSource } from "../src/sync.js";
import { makeTempHome, runCli } from "./helpers.js";

const SOURCE = "getdesign";
const INDEX_URL = "https://getdesign.md/design-md";
const DAYOS_URL = "https://getdesign.md/design-md/dayos";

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

async function fixture(name) {
  return readFile(join(import.meta.dirname, "fixtures", name), "utf8");
}

async function dayosExtraction() {
  const html = await fixture("getdesign-dayos.html");
  return extractDesignPage(html, {
    slug: "dayos",
    pageUrl: DAYOS_URL,
    fetchedAt: "2026-12-25T00:00:00.000Z",
  });
}

test("extracts the real Dayos detail fixture into a design-md record", async () => {
  const { record, markdown } = await dayosExtraction();
  assert.equal(record.id, "gdm-dayos");
  assert.equal(record.shortId, null);
  assert.equal(record.type, "design-md");
  assert.equal(record.name, "Dayos");
  assert.equal(record.website, "https://www.dayos.com/");
  assert.equal(markdown, null);
  assert.equal(record.source.catalog, SOURCE);
  assert.equal(record.source.styleId, "dayos");
  assert.equal(record.source.pageUrl, DAYOS_URL);
  assert.equal(record.source.lastmod, null);
  assert.deepEqual(record.source.keywords, ["ai-ml"]);
  assert.deepEqual(record.tags, []);

  assert.equal(record.overview.theme, "light");
  assert.equal(record.overview.industry, "ai-ml");
  assert.match(record.overview.northStar, /^Pure black \(#000000\) primary/);
  assert.match(record.overview.description, /^An AI-powered business operating system/);

  assert.equal(record.colors.length, 5);
  assert.deepEqual(record.colors[2], {
    hex: "#f3f3f3",
    name: "off-white",
    role: "canvas",
    group: "other",
  });
  assert.deepEqual(record.surfaces, [
    { hex: "#f3f3f3", name: "off-white", level: 1, purpose: "canvas" },
    { hex: "#ffffff", name: "pure white", level: 2, purpose: "surface" },
  ]);

  assert.equal(record.typography.length, 3);
  assert.deepEqual(record.typography[0], {
    family: "SuisseIntlCond",
    weights: "700",
    sizes: "64-85",
    lineHeight: "0.95",
    tracking: "-0.01em",
    substitute: null,
    role: "display",
    features: null,
  });
  assert.deepEqual(record.typography[2], {
    family: "SuisseIntlMono",
    weights: "500",
    sizes: "16",
    lineHeight: "1.4",
    tracking: "0em",
    substitute: null,
    role: "mono",
    features: null,
  });
  assert.deepEqual(record.typeScale, [
    { role: "display", size: 64, lineHeight: 0.95, letterSpacing: -0.01 },
    { role: "body", size: 19, lineHeight: 1.4, letterSpacing: 0 },
    { role: "mono", size: 16, lineHeight: 1.4, letterSpacing: 0 },
  ]);

  assert.equal(record.spacing.radius.full, "9999px");
  assert.equal(record.spacing.sectionGap, "85.3px");
  assert.equal(record.spacing.scale.md, "16px");
  assert.equal(record.spacing.elementGap, null);
  assert.equal(record.spacing.cardPadding, null);

  assert.equal(record.components.length, 3);
  assert.deepEqual(record.components[0], {
    name: "Primary button",
    role: "button-primary",
    description:
      "Primary buttons fill with pure black (#000000) and carry pure white (#ffffff) text, set in SuisseIntl 21px at weight 500, with 13.3px corners.",
  });
  assert.deepEqual(record.dos, []);
  assert.deepEqual(record.donts, []);
  assert.deepEqual(record.elevation, []);
  assert.deepEqual(record.gradients, []);
  assert.deepEqual(record.similar, []);

  assert.equal(record.analysis.sections.length, 5);
  assert.deepEqual(record.analysis.sections[0].heading, "Home page hero");
  assert.match(record.analysis.captureNote, /^Based on full-page screenshots of dayos\.com/);

  assert.deepEqual(record.media, {
    screenshot: "https://cdn.getdesign.md/catalog/dayos/home.jpg",
    thumbnail: "https://cdn.getdesign.md/catalog/dayos/thumb.jpg",
    previewVideo: null,
    previewVideoPoster: null,
    detailPreviewVideo: null,
    detailPreviewVideoPoster: null,
    icon: "https://cdn.getdesign.md/catalog/dayos/favicon.png",
  });
  assert.deepEqual(record.template.screenshots.slice(0, 2), [
    "https://cdn.getdesign.md/catalog/dayos/home.jpg",
    "https://cdn.getdesign.md/catalog/dayos/platform.jpg",
  ]);
  assert.equal(record.template.addedAt, "2026-04-27");
  assert.equal(record.template.highDemand, true);
  assert.equal(record.template.tokenCounts.colors, 12);
  assert.equal(record.template.tokenCounts.typeStyles, 7);
  assert.equal(record.template.tokensSource, "pass");
});

test("extractDesignPage throws when the page is not a known design or has no payload", async () => {
  const html = await fixture("getdesign-dayos.html");
  assert.throws(
    () => extractDesignPage(html, { slug: "other-design", pageUrl: "https://getdesign.md/design-md/other-design" }),
    /not found/,
  );
  assert.throws(() => extractDesignPage("<html><body>404</body></html>", { slug: "x" }), ExtractionError);
});

test("parseDesignUrl accepts getdesign.md design pages only", () => {
  assert.equal(parseDesignUrl("https://getdesign.md/design-md/dayos"), "gdm-dayos");
  assert.equal(parseDesignUrl("https://getdesign.md/design-md/dayos/"), "gdm-dayos");
  assert.equal(parseDesignUrl("https://getdesign.md/design-md?page=2"), null);
  assert.equal(parseDesignUrl("https://getdesign.md/design-md-pro/design-md-library/dayos"), null);
  assert.equal(parseDesignUrl("https://getdesign.md/"), null);
  assert.equal(parseDesignUrl("https://example.com/design-md/dayos"), null);
  assert.equal(parseDesignUrl("nope"), null);
});

test("parseIndexPage extracts unique slugs and next-page links", async () => {
  const html = await fixture("getdesign-index.html");
  const page = parseIndexPage(html, 1);
  assert.deepEqual(page.slugs, ["lottiefiles", "lattice", "antimetal"]);
  assert.equal(page.hasNext, true);

  const last = parseIndexPage(
    '<a href="/design-md/only-one">x</a><nav><a href="/design-md?page=9">9</a></nav>',
    8,
  );
  assert.deepEqual(last, { slugs: ["only-one"], hasNext: true });
  assert.deepEqual(parseIndexPage('<a href="/design-md/x">x</a>', 9), {
    slugs: ["x"],
    hasNext: false,
  });
  // Live paginated cards keep the list page query in the href.
  assert.deepEqual(
    parseIndexPage('<a href="/design-md/kindsight?page=2">K</a><a href="/design-md/teamwork?page=2">T</a>', 2),
    { slugs: ["kindsight", "teamwork"], hasNext: false },
  );
});

test("discover paginates until a page has no entries or no next link", async () => {
  const indexHtml = await fixture("getdesign-index.html");
  const calls = [];
  const pauses = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === INDEX_URL) return fakeResponse(indexHtml);
    if (String(url) === `${INDEX_URL}?page=2`) {
      return fakeResponse('<a href="/design-md/dayos">Dayos</a><a href="/design-md?page=3">3</a>');
    }
    if (String(url) === `${INDEX_URL}?page=3`) return fakeResponse("<html></html>");
    return fakeResponse("not found", { status: 404 });
  };
  const targets = await getdesignAdapter.discover({
    fetchImpl,
    requestOptions: { sleepImpl: async (ms) => pauses.push(ms) },
  });
  assert.deepEqual(
    targets.map((target) => target.id),
    ["gdm-lottiefiles", "gdm-lattice", "gdm-antimetal", "gdm-dayos"],
  );
  assert.equal(targets[3].url, DAYOS_URL);
  assert.equal(targets[3].lastmod, null);
  assert.deepEqual(calls, [INDEX_URL, `${INDEX_URL}?page=2`, `${INDEX_URL}?page=3`]);
  assert.deepEqual(pauses, [getdesignAdapter.rateLimitMs, getdesignAdapter.rateLimitMs]);

  await assert.rejects(
    () =>
      getdesignAdapter.discover({
        fetchImpl: async () => fakeResponse("<html></html>"),
        requestOptions: { sleepImpl: async () => {} },
      }),
    /no entries/,
  );
});

test("sync and CLI smoke for getdesign without raw DESIGN.md", async (t) => {
  const home = await makeTempHome(t);
  const dayosHtml = await fixture("getdesign-dayos.html");
  const fetchImpl = async (url) => {
    const current = String(url);
    if (current === "https://getdesign.md/robots.txt") {
      return fakeResponse("User-agent: *\nAllow: /\nDisallow: /vibecoder-kit-docs/\n");
    }
    if (current === INDEX_URL) return fakeResponse('<a href="/design-md/dayos">Dayos</a>');
    if (current === DAYOS_URL) return fakeResponse(dayosHtml);
    return fakeResponse("not found", { status: 404 });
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
  assert.equal(report.fetched, 1);
  assert.deepEqual(report.failures, []);
  const record = await readRecord(home, SOURCE, "gdm-dayos");
  assert.equal(record.id, "gdm-dayos");
  assert.equal(record.type, "design-md");

  const show = runCli(["show", "gdm-dayos"], { home });
  assert.equal(show.status, 0, show.stderr);
  assert.equal(show.json.id, "gdm-dayos");
  assert.equal(show.json.source.catalog, SOURCE);
  assert.equal(show.json.type, "design-md");

  const designMd = runCli(["design-md", "gdm-dayos"], { home });
  assert.equal(designMd.status, 1);
  assert.equal(designMd.stdout, "");
  assert.equal(designMd.errorJson.error.code, "no_design_md");
  assert.match(designMd.errorJson.error.hint, /paywall/);

  const search = runCli(["search", "--source", SOURCE, "dayos"], { home });
  assert.equal(search.status, 0, search.stderr);
  assert.equal(search.json.results.length, 1);
  assert.equal(search.json.results[0].source, SOURCE);
  assert.equal(search.json.results[0].type, "design-md");

  const media = runCli(["media", "gdm-dayos"], { home });
  assert.equal(media.status, 0, media.stderr);
  assert.equal(media.json.id, "gdm-dayos");
  assert.equal(media.json.sourcePage, DAYOS_URL);
  assert.equal(media.json.media.screenshot, "https://cdn.getdesign.md/catalog/dayos/home.jpg");
});
