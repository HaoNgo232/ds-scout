import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  extractDesignPage,
  motionsitesAdapter,
  parseDesignSitemap,
  parseStyleUrl,
} from "../src/extract/motionsites.js";
import { ExtractionError } from "../src/extract/errors.js";
import { readRecord } from "../src/store.js";
import { syncSource } from "../src/sync.js";
import { makeRecord, makeTempHome, runCli, seedHome } from "./helpers.js";

const SOURCE = "motionsites";
const SITEMAP_URL = "https://motionsites.ai/sitemap.xml";
const SEA_URL = "https://motionsites.ai/design/seaplane-cabin-flight";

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

async function seaplaneExtraction() {
  const html = await fixture("motionsites-design.html");
  return extractDesignPage(html, {
    slug: "seaplane-cabin-flight",
    pageUrl: SEA_URL,
    lastmod: "2026-12-27",
    fetchedAt: "2026-12-25T00:00:00.000Z",
  });
}

test("extracts the real Reef Heron motion fixture into a motion record without fake tokens", async () => {
  const { record, markdown } = await seaplaneExtraction();
  assert.equal(record.id, "ms-seaplane-cabin-flight");
  assert.equal(record.shortId, null);
  assert.equal(record.type, "motion");
  assert.equal(record.name, "Reef Heron");
  assert.equal(record.website, SEA_URL);
  assert.equal(markdown, null);
  assert.equal(record.source.catalog, SOURCE);
  assert.equal(record.source.styleId, "seaplane-cabin-flight");
  assert.equal(record.source.pageUrl, SEA_URL);
  assert.equal(record.source.lastmod, "2026-12-27");
  assert.deepEqual(record.source.keywords, [
    "Landing page",
    "3D Website",
    "Private Seaplane Flight",
  ]);
  assert.deepEqual(record.tags, []);

  assert.deepEqual(record.overview, {
    theme: null,
    industry: "3D Website",
    northStar: "Private Seaplane Flight",
    description: record.overview.description,
  });
  assert.match(record.overview.description, /^Film and live 3D in one shot/);

  assert.deepEqual(record.colors, []);
  assert.deepEqual(record.surfaces, []);
  assert.deepEqual(record.typography, []);
  assert.deepEqual(record.typeScale, []);
  assert.deepEqual(record.components, []);
  assert.equal(record.spacing.radius && Object.keys(record.spacing.radius).length, 0);

  const video =
    "https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/aaaf/seaplane-cabin-flight-720.mp4";
  const poster =
    "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261227_080318_3af44b04-fcbf-4725-a353-829c56ced2c6.png&w=1280&q=85";
  assert.equal(record.media.previewVideo, video);
  assert.equal(record.media.previewVideoPoster, poster);
  assert.equal(record.media.screenshot, poster);
  assert.equal(record.media.thumbnail, poster);
  assert.equal(record.media.detailPreviewVideo, null);

  assert.equal(record.template.id, "seaplane-cabin-flight");
  assert.equal(record.template.kind, "Landing page");
  assert.equal(record.template.category, "3D Website");
  assert.equal(record.template.free, false);
  assert.equal(record.template.subject, "Private Seaplane Flight");
  assert.equal(record.template.note, null);
  assert.equal(record.template.added, "2026-12-27T09:18:34.121509+00:00");
  assert.equal(record.template.naturalRatio, true);
  assert.equal(
    record.template.videoFallback,
    "https://pub-86dc5b5484314368ac5436a674b0d919.r2.dev/aaaf/seaplane-cabin-flight.mp4",
  );
  assert.equal(record.template.relatedAreSimilar, false);
  assert.equal(record.template.related.length, 12);
  assert.deepEqual(record.template.related[0], {
    id: "snake-cuff-scroll",
    title: "Vespera",
    kind: "Landing page",
    free: false,
    image:
      "https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261226_185013_46dd150c-8b68-431f-b195-b54aa87dd87c.png&w=480&q=80",
  });
  assert.equal("analysis" in record, false);
});

test("404 fixture without design payload throws ExtractionError", async () => {
  const html = await fixture("motionsites-design-404.html");
  assert.throws(
    () =>
      extractDesignPage(html, {
        slug: "does-not-exist-zzz",
        pageUrl: "https://motionsites.ai/design/does-not-exist-zzz",
      }),
    ExtractionError,
  );
  await assert.rejects(
    () =>
      motionsitesAdapter.extract(
        {
          id: "ms-does-not-exist-zzz",
          slug: "does-not-exist-zzz",
          url: "https://motionsites.ai/design/does-not-exist-zzz",
          pageUrl: "https://motionsites.ai/design/does-not-exist-zzz",
          lastmod: null,
        },
        {
          fetchImpl: async () => fakeResponse(html),
          requestOptions: {},
          fetchedAt: "2026-12-25T00:00:00.000Z",
        },
      ),
    /not found/,
  );
});

test("parseStyleUrl accepts motionsites.ai design pages only", () => {
  assert.equal(parseStyleUrl("https://motionsites.ai/design/seaplane-cabin-flight"), "ms-seaplane-cabin-flight");
  assert.equal(parseStyleUrl("https://motionsites.ai/design/seaplane-cabin-flight/"), "ms-seaplane-cabin-flight");
  assert.equal(parseStyleUrl("https://motionsites.ai/design/"), null);
  assert.equal(parseStyleUrl("https://motionsites.ai/templates/real-estate"), null);
  assert.equal(parseStyleUrl("https://motionsites.ai/design-md"), null);
  assert.equal(parseStyleUrl("https://example.com/design/seaplane-cabin-flight"), null);
  assert.equal(parseStyleUrl("nope"), null);
});

test("parseDesignSitemap keeps unique design URLs with lastmod and ignores other URLs", async () => {
  const xml = await fixture("motionsites-sitemap.xml");
  assert.deepEqual(parseDesignSitemap(xml), [
    {
      id: "ms-seaplane-cabin-flight",
      slug: "seaplane-cabin-flight",
      url: SEA_URL,
      lastmod: "2026-12-27",
    },
    {
      id: "ms-snake-cuff-scroll",
      slug: "snake-cuff-scroll",
      url: "https://motionsites.ai/design/snake-cuff-scroll",
      lastmod: "2026-12-26",
    },
  ]);
  assert.throws(() => parseDesignSitemap("<urlset></urlset>"), /no design entries/);
  assert.throws(() => parseDesignSitemap("<html></html>"), /urlset/);
});

test("discover reads the sitemap and extract fetches the detail page", async () => {
  const sitemap = await fixture("motionsites-sitemap.xml");
  const html = await fixture("motionsites-design.html");
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === SITEMAP_URL) return fakeResponse(sitemap);
    if (String(url) === SEA_URL) return fakeResponse(html);
    return fakeResponse("missing", { status: 404 });
  };
  const targets = await motionsitesAdapter.discover({ fetchImpl, requestOptions: {} });
  assert.equal(targets.length, 2);
  const result = await motionsitesAdapter.extract(targets[0], {
    fetchImpl,
    requestOptions: {},
    fetchedAt: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(result.record.id, "ms-seaplane-cabin-flight");
  assert.equal(result.record.type, "motion");
  assert.deepEqual(calls, [SITEMAP_URL, SEA_URL]);
});

test("sync, media, search, design-md error, and cross-source compare", async (t) => {
  const home = await makeTempHome(t);
  const sitemap = await fixture("motionsites-sitemap.xml");
  const html = await fixture("motionsites-design.html");
  const fetchImpl = async (url) => {
    const current = String(url);
    if (current === "https://motionsites.ai/robots.txt") return fakeResponse("User-agent: *\nAllow: /\n");
    if (current === SITEMAP_URL) return fakeResponse(sitemap);
    if (current === SEA_URL) return fakeResponse(html);
    return fakeResponse("missing", { status: 404 });
  };
  const report = await syncSource({
    home,
    source: SOURCE,
    fetchImpl,
    sleepImpl: async () => {},
    rateLimitMs: 0,
    limit: 1,
    now: () => new Date("2026-12-25T00:00:00.000Z"),
  });
  assert.equal(report.source, SOURCE);
  assert.equal(report.discovered, 2);
  assert.equal(report.fetched, 1);
  assert.deepEqual(report.failures, []);
  const record = await readRecord(home, SOURCE, "ms-seaplane-cabin-flight");
  assert.equal(record.shortId, "ms-seaplane-cabin-flight");

  const show = runCli(["show", "ms-seaplane-cabin-flight"], { home });
  assert.equal(show.status, 0, show.stderr);
  assert.equal(show.json.id, "ms-seaplane-cabin-flight");
  assert.equal(show.json.source.catalog, SOURCE);
  assert.equal(show.json.type, "motion");
  assert.equal(show.json.template.kind, "Landing page");

  const search = runCli(["search", "--source", SOURCE, "seaplane"], { home });
  assert.equal(search.status, 0, search.stderr);
  assert.equal(search.json.results.length, 1);
  assert.equal(search.json.results[0].type, "motion");
  assert.equal(search.json.results[0].theme, null);

  const darkTheme = runCli(["search", "--source", SOURCE, "--theme", "dark", "seaplane"], { home });
  assert.equal(darkTheme.status, 0, darkTheme.stderr);
  assert.equal(darkTheme.json.results.length, 0);

  const designMd = runCli(["design-md", "ms-seaplane-cabin-flight"], { home });
  assert.equal(designMd.status, 1);
  assert.equal(designMd.errorJson.error.code, "no_design_md");

  const media = runCli(["media", "ms-seaplane-cabin-flight"], { home });
  assert.equal(media.status, 0, media.stderr);
  assert.equal(media.json.sourcePage, SEA_URL);
  assert.match(media.json.media.previewVideo, /seaplane-cabin-flight-720\.mp4$/);
  assert.match(media.json.media.previewVideoPoster, /images\.higgs\.ai/);

  const refero = makeRecord({ id: "11111111-1111-4111-8111-111111111111", name: "Example Style" });
  await seedHome(home, [refero]);
  const compare = runCli(
    ["compare", "11111111-1111-4111-8111-111111111111", "ms-seaplane-cabin-flight"],
    { home },
  );
  assert.equal(compare.status, 0, compare.stderr);
  assert.equal(compare.json.count, 2);
  assert.equal(compare.json.styles[0].source, "refero-styles");
  assert.equal(compare.json.styles[0].type, "style");
  assert.equal(compare.json.styles[1].source, SOURCE);
  assert.equal(compare.json.styles[1].type, "motion");
  assert.deepEqual(compare.json.styles[1].colors, []);
  assert.deepEqual(compare.json.styles[1].fonts, []);
  assert.match(compare.json.styles[1].motion.previewVideo, /seaplane-cabin-flight-720\.mp4$/);
});
