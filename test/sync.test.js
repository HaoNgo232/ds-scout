import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import {
  CliError,
} from "../src/errors.js";
import { SITEMAP_URL } from "../src/sources.js";
import {
  readCatalog,
  readIndex,
  readManifest,
  readMarkdown,
  readRecord,
  sourcePaths,
} from "../src/store.js";
import { isPathAllowed, syncSource } from "../src/sync.js";
import { figmaExtraction, makeTempHome } from "./helpers.js";

const ROBOTS_URL = "https://styles.refero.design/robots.txt";
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const L1 = "2026-05-11";
const L2 = "2026-09-24";
const T1 = "2026-12-25T10:00:00.000Z";
const T2 = "2026-12-25T11:00:00.000Z";
const T3 = "2026-12-25T12:00:00.000Z";
const T4 = "2026-12-25T13:00:00.000Z";
const DEFAULT_ROBOTS = "User-agent: *\nAllow: /\nDisallow: /api/\n";
const noSleep = async () => {};

const styleUrl = (id) => `https://styles.refero.design/style/${id}`;
const entry = (id, lastmod = L1) => ({ id, url: styleUrl(id), lastmod });

function sitemapXml(entries) {
  const urls = entries
    .map(
      (item) =>
        `<url><loc>https://styles.refero.design/style/${item.id}</loc>${
          item.lastmod ? `<lastmod>${item.lastmod}</lastmod>` : ""
        }</url>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

function fakeResponse(text, { status = 200, statusText, contentType = "text/html", headers = {} } = {}) {
  const body = String(text);
  const lowerHeaders = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
  const reasons = { 404: "Not Found", 500: "Internal Server Error", 503: "Service Unavailable" };
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: statusText ?? (status === 200 ? "OK" : reasons[status] ?? "Error"),
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        if (key === "content-type") return contentType;
        return lowerHeaders[key] ?? null;
      },
    },
    text: async () => body,
    arrayBuffer: async () => {
      const buffer = Buffer.from(body);
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    },
  };
}

function normalizeResponse(value) {
  if (value instanceof Error) throw value;
  if (typeof value === "string") return fakeResponse(value);
  if (value && typeof value.text === "function") return value;
  throw new Error(`Fake server handler returned ${String(value)}`);
}

function makeServer(html, handlers = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const current = String(url);
    calls.push(current);
    let handler;
    if (current === SITEMAP_URL) handler = handlers.sitemap;
    else if (current === ROBOTS_URL) handler = handlers.robots ?? DEFAULT_ROBOTS;
    else {
      const id = current.split("/").pop();
      if (handlers.pages && id in handlers.pages) handler = handlers.pages[id];
      else handler = handlers.page ?? html;
    }
    const value = typeof handler === "function" ? await handler(current, calls, init) : handler;
    return normalizeResponse(value);
  };
  return { fetchImpl, calls };
}

const countCalls = (calls, url) => calls.filter((item) => item === url).length;

test("isPathAllowed applies wildcard and specific agent groups with longest match", () => {
  const robots = [
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "",
    "User-agent: GPTBot",
    "Disallow: /",
    "",
    "User-agent: *",
    "Disallow: /style/",
    "Allow: /style/allowed-prefix",
    "",
  ].join("\n");
  assert.equal(isPathAllowed(robots, "ds-scout/0.1", "/style/abc"), false);
  assert.equal(isPathAllowed(robots, "ds-scout/0.1", "/style/allowed-prefix/x"), true);
  assert.equal(isPathAllowed(robots, "ds-scout/0.1", "/api/styles"), false);
  assert.equal(isPathAllowed(robots, "GPTBot/1.0", "/style/abc"), false);
  assert.equal(isPathAllowed(robots, "OtherBot/2", "/style/allowed-prefix/x"), true);
  assert.equal(isPathAllowed("", "ds-scout/0.1", "/anything"), true);
  assert.equal(isPathAllowed("User-agent: *\nAllow: /\n", "ds-scout/0.1", "/style/x"), true);
});

test("syncSource validates its own options before touching the network", async (t) => {
  const home = await makeTempHome(t);
  const cases = [
    [{ source: "other" }, /Unsupported source/],
    [{ concurrency: 0 }, /Concurrency/],
    [{ concurrency: 9 }, /Concurrency/],
    [{ limit: 0 }, /Limit/],
  ];
  for (const [options, pattern] of cases) {
    await assert.rejects(
      () => syncSource({ home, ...options }),
      (error) => {
        assert.ok(error instanceof CliError);
        assert.equal(error.code, "usage_error");
        assert.equal(error.exitCode, 2);
        assert.match(error.message, pattern);
        return true;
      },
    );
  }
});

test("syncSource with --limit fetches only that many and writes the full store layout", async (t) => {
  const home = await makeTempHome(t);
  const { record: figma, markdown } = await figmaExtraction();
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const entries = [entry(A), entry(B), entry(C)];
  const server = makeServer(html, { sitemap: () => sitemapXml(entries) });
  const progress = [];
  const report = await syncSource({
    home,
    limit: 2,
    concurrency: 2,
    fetchImpl: server.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T1),
    onProgress: (message) => progress.push(message),
  });
  assert.deepEqual(Object.keys(report), [
    "source",
    "discovered",
    "considered",
    "fetched",
    "skipped",
    "failed",
    "catalogSize",
    "durationMs",
    "syncedAt",
    "failures",
  ]);
  assert.equal(report.source, "refero-styles");
  assert.equal(report.discovered, 3);
  assert.equal(report.considered, 2);
  assert.equal(report.fetched, 2);
  assert.equal(report.skipped, 0);
  assert.equal(report.failed, 0);
  assert.equal(report.catalogSize, 2);
  assert.equal(report.syncedAt, T1);
  assert.deepEqual(report.failures, []);
  assert.equal(typeof report.durationMs, "number");
  assert.ok(progress[0].includes("2 of 3 styles to process"));
  assert.ok(progress.some((line) => line.includes("2/2 processed") && line.includes("fetched 2")));

  assert.equal(countCalls(server.calls, SITEMAP_URL), 1);
  assert.equal(countCalls(server.calls, ROBOTS_URL), 1);
  assert.equal(countCalls(server.calls, styleUrl(A)), 1);
  assert.equal(countCalls(server.calls, styleUrl(B)), 1);
  assert.equal(countCalls(server.calls, styleUrl(C)), 0);

  const manifest = await readManifest(home, "refero-styles");
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.source, "refero-styles");
  assert.equal(manifest.sourceUrl, SITEMAP_URL);
  assert.equal(manifest.syncedAt, T1);
  assert.equal(manifest.discovered, 3);
  assert.deepEqual(manifest.counts, {
    considered: 2,
    fetched: 2,
    skipped: 0,
    failed: 0,
    catalogSize: 2,
    durationMs: report.durationMs,
  });
  assert.deepEqual(manifest.failures, []);
  assert.deepEqual(manifest.styles, {
    [A]: { lastmod: L1, fetchedAt: T1 },
    [B]: { lastmod: L1, fetchedAt: T1 },
  });

  const paths = sourcePaths(home, "refero-styles");
  assert.deepEqual((await readdir(paths.recordsDir)).sort(), [`${A}.json`, `${B}.json`]);
  assert.deepEqual((await readdir(paths.markdownDir)).sort(), [`${A}.md`, `${B}.md`]);
  for (const id of [A, B]) {
    const record = await readRecord(home, "refero-styles", id);
    assert.equal(record.id, id);
    assert.equal(record.shortId, id.slice(0, 8));
    assert.equal(record.name, "Figma");
    assert.equal(record.source.catalog, "refero-styles");
    assert.equal(record.source.styleId, id);
    assert.equal(record.source.pageUrl, styleUrl(id));
    assert.equal(record.source.lastmod, L1);
    assert.equal(record.source.fetchedAt, T1);
    assert.equal(await readMarkdown(home, "refero-styles", id), markdown);
    assert.deepEqual(record.colors, figma.colors);
  }

  const catalog = await readCatalog(home, "refero-styles");
  assert.equal(catalog.count, 2);
  assert.deepEqual(catalog.entries.map((item) => item.id), [A, B]);
  assert.ok(catalog.entries.every((item) => item.name === "Figma" && item.video === false));
  const index = await readIndex(home, "refero-styles");
  assert.equal(index.count, 2);
  assert.deepEqual(index.styles, [
    { id: A, shortId: "11111111" },
    { id: B, shortId: "22222222" },
  ]);
});

test("sync skips unchanged lastmod, fetches new and changed styles, and honours refresh", async (t) => {
  const home = await makeTempHome(t);
  const { markdown } = await figmaExtraction();
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const paths = sourcePaths(home, "refero-styles");

  const firstEntries = [entry(A), entry(B), entry(C)];
  const firstServer = makeServer(html, { sitemap: () => sitemapXml(firstEntries) });
  const first = await syncSource({
    home,
    limit: 2,
    fetchImpl: firstServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T1),
  });
  assert.equal(first.fetched, 2);
  const recordABytes = await readFile(paths.record(A), "utf8");
  const recordBBytes = await readFile(paths.record(B), "utf8");

  const secondServer = makeServer(html, { sitemap: () => sitemapXml(firstEntries) });
  const second = await syncSource({
    home,
    fetchImpl: secondServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T2),
  });
  assert.equal(second.discovered, 3);
  assert.equal(second.considered, 3);
  assert.equal(second.fetched, 1);
  assert.equal(second.skipped, 2);
  assert.equal(second.failed, 0);
  assert.equal(second.catalogSize, 3);
  assert.equal(second.syncedAt, T2);
  assert.equal(countCalls(secondServer.calls, styleUrl(A)), 0);
  assert.equal(countCalls(secondServer.calls, styleUrl(B)), 0);
  assert.equal(countCalls(secondServer.calls, styleUrl(C)), 1);
  assert.equal(await readFile(paths.record(A), "utf8"), recordABytes);
  assert.equal(await readFile(paths.record(B), "utf8"), recordBBytes);
  let manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(manifest.styles, {
    [A]: { lastmod: L1, fetchedAt: T1 },
    [B]: { lastmod: L1, fetchedAt: T1 },
    [C]: { lastmod: L1, fetchedAt: T2 },
  });
  assert.equal((await readCatalog(home, "refero-styles")).count, 3);
  assert.equal(await readMarkdown(home, "refero-styles", C), markdown);

  const changedEntries = [entry(A, L2), entry(B, L1), entry(C, L1)];
  const thirdServer = makeServer(html, { sitemap: () => sitemapXml(changedEntries) });
  const third = await syncSource({
    home,
    fetchImpl: thirdServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T3),
  });
  assert.equal(third.fetched, 1);
  assert.equal(third.skipped, 2);
  assert.equal(third.failed, 0);
  assert.equal(countCalls(thirdServer.calls, styleUrl(A)), 1);
  assert.equal(countCalls(thirdServer.calls, styleUrl(B)), 0);
  assert.equal(countCalls(thirdServer.calls, styleUrl(C)), 0);
  manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(manifest.styles, {
    [A]: { lastmod: L2, fetchedAt: T3 },
    [B]: { lastmod: L1, fetchedAt: T1 },
    [C]: { lastmod: L1, fetchedAt: T2 },
  });
  const recordA = await readRecord(home, "refero-styles", A);
  assert.equal(recordA.source.lastmod, L2);
  assert.equal(recordA.source.fetchedAt, T3);
  assert.equal(await readFile(paths.record(B), "utf8"), recordBBytes);

  const fourthServer = makeServer(html, { sitemap: () => sitemapXml(changedEntries) });
  const fourth = await syncSource({
    home,
    refresh: true,
    fetchImpl: fourthServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T4),
  });
  assert.equal(fourth.fetched, 3);
  assert.equal(fourth.skipped, 0);
  assert.equal(fourth.failed, 0);
  assert.equal(fourth.catalogSize, 3);
  for (const id of [A, B, C]) {
    assert.equal(countCalls(fourthServer.calls, styleUrl(id)), 1);
  }
  manifest = await readManifest(home, "refero-styles");
  for (const id of [A, B, C]) {
    const expectedLastmod = id === A ? L2 : L1;
    assert.deepEqual(manifest.styles[id], { lastmod: expectedLastmod, fetchedAt: T4 });
    const record = await readRecord(home, "refero-styles", id);
    assert.equal(record.source.fetchedAt, T4);
    assert.equal(record.source.lastmod, expectedLastmod);
  }
});

test("failed fetches keep prior records and manifest entries, then recover", async (t) => {
  const home = await makeTempHome(t);
  const { markdown } = await figmaExtraction();
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const paths = sourcePaths(home, "refero-styles");

  const initialServer = makeServer(html, { sitemap: () => sitemapXml([entry(A), entry(B), entry(C)]) });
  const initial = await syncSource({
    home,
    fetchImpl: initialServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T1),
  });
  assert.equal(initial.fetched, 3);
  const recordABefore = await readFile(paths.record(A), "utf8");
  const markdownABefore = await readFile(paths.markdown(A), "utf8");
  assert.equal(markdownABefore, markdown);

  const changed = [entry(A, L2), entry(B, L1), entry(C, L1)];
  const failingServer = makeServer(html, {
    sitemap: () => sitemapXml(changed),
    pages: {
      [A]: () => fakeResponse("unavailable", { status: 503 }),
    },
  });
  const sleeps = [];
  const failed = await syncSource({
    home,
    concurrency: 1,
    fetchImpl: failingServer.fetchImpl,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    retryBaseDelayMs: 10,
    retryMaxDelayMs: 25,
    now: () => new Date(T2),
  });
  assert.equal(failed.fetched, 0);
  assert.equal(failed.skipped, 2);
  assert.equal(failed.failed, 1);
  assert.equal(failed.catalogSize, 3);
  assert.equal(failed.failures.length, 1);
  assert.equal(failed.failures[0].id, A);
  assert.equal(failed.failures[0].url, styleUrl(A));
  assert.equal(failed.failures[0].code, "fetch_failed");
  assert.match(failed.failures[0].message, /HTTP 503 Service Unavailable/);
  assert.equal(countCalls(failingServer.calls, styleUrl(A)), 3);
  assert.deepEqual(sleeps, [10, 20]);

  assert.equal(await readFile(paths.record(A), "utf8"), recordABefore);
  assert.equal(await readFile(paths.markdown(A), "utf8"), markdownABefore);
  let manifest = await readManifest(home, "refero-styles");
  assert.equal(manifest.syncedAt, T2);
  assert.equal(manifest.counts.failed, 1);
  assert.equal(manifest.failures.length, 1);
  assert.deepEqual(manifest.styles[A], { lastmod: L1, fetchedAt: T1 });
  assert.deepEqual(manifest.styles[B], { lastmod: L1, fetchedAt: T1 });
  assert.deepEqual(manifest.styles[C], { lastmod: L1, fetchedAt: T1 });
  assert.equal((await readCatalog(home, "refero-styles")).count, 3);

  const recoveryServer = makeServer(html, { sitemap: () => sitemapXml(changed) });
  const recovered = await syncSource({
    home,
    fetchImpl: recoveryServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T3),
  });
  assert.equal(recovered.fetched, 1);
  assert.equal(recovered.skipped, 2);
  assert.equal(recovered.failed, 0);
  assert.deepEqual(recovered.failures, []);
  assert.equal(countCalls(recoveryServer.calls, styleUrl(A)), 1);
  manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(manifest.failures, []);
  assert.deepEqual(manifest.styles[A], { lastmod: L2, fetchedAt: T3 });
  const recordA = await readRecord(home, "refero-styles", A);
  assert.equal(recordA.source.lastmod, L2);
  assert.equal(recordA.source.fetchedAt, T3);
});

test("extraction failures keep old good records and report extraction_failed", async (t) => {
  const home = await makeTempHome(t);
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const paths = sourcePaths(home, "refero-styles");
  const broken = "<html><body><main>No style payload here</main></body></html>";

  const initialServer = makeServer(html, { sitemap: () => sitemapXml([entry(A), entry(B), entry(C)]) });
  await syncSource({ home, fetchImpl: initialServer.fetchImpl, sleepImpl: noSleep, now: () => new Date(T1) });
  const recordBBefore = await readFile(paths.record(B), "utf8");
  const markdownBBefore = await readFile(paths.markdown(B), "utf8");
  const markdownABefore = await readFile(paths.markdown(A), "utf8");

  const changed = [entry(A, L1), entry(B, L2), entry(C, L1)];
  const brokenServer = makeServer(html, {
    sitemap: () => sitemapXml(changed),
    pages: { [B]: () => broken },
  });
  const report = await syncSource({
    home,
    concurrency: 1,
    fetchImpl: brokenServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T2),
  });
  assert.equal(report.fetched, 0);
  assert.equal(report.skipped, 2);
  assert.equal(report.failed, 1);
  assert.equal(report.catalogSize, 3);
  assert.equal(report.failures.length, 1);
  assert.equal(report.failures[0].id, B);
  assert.equal(report.failures[0].code, "extraction_failed");
  assert.match(report.failures[0].message, /No RSC payload/);
  assert.equal(await readFile(paths.record(B), "utf8"), recordBBefore);
  assert.equal(await readFile(paths.markdown(B), "utf8"), markdownBBefore);
  assert.equal(await readFile(paths.markdown(A), "utf8"), markdownABefore);
  const manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(manifest.styles[B], { lastmod: L1, fetchedAt: T1 });
  assert.equal(manifest.failures[0].code, "extraction_failed");
});

test("retryable page responses retry with exponential backoff before succeeding", async (t) => {
  const home = await makeTempHome(t);
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  let attempts = 0;
  const server = makeServer(html, {
    sitemap: () => sitemapXml([entry(A)]),
    pages: {
      [A]: () => {
        attempts += 1;
        if (attempts < 3) return fakeResponse("busy", { status: 503 });
        return html;
      },
    },
  });
  const sleeps = [];
  const report = await syncSource({
    home,
    fetchImpl: server.fetchImpl,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    retryBaseDelayMs: 10,
    retryMaxDelayMs: 25,
    now: () => new Date(T1),
  });
  assert.equal(attempts, 3);
  assert.deepEqual(sleeps, [10, 20]);
  assert.equal(report.fetched, 1);
  assert.equal(report.failed, 0);
  assert.equal(report.catalogSize, 1);
  assert.equal(await readMarkdown(home, "refero-styles", A) !== null, true);
});

test("exhausted page retries report fetch_failed without writing a record", async (t) => {
  const home = await makeTempHome(t);
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const server = makeServer(html, {
    sitemap: () => sitemapXml([entry(A)]),
    pages: { [A]: () => fakeResponse("still busy", { status: 503 }) },
  });
  const sleeps = [];
  const report = await syncSource({
    home,
    fetchImpl: server.fetchImpl,
    sleepImpl: async (ms) => {
      sleeps.push(ms);
    },
    retryBaseDelayMs: 10,
    retryMaxDelayMs: 25,
    now: () => new Date(T1),
  });
  assert.deepEqual(sleeps, [10, 20]);
  assert.equal(report.fetched, 0);
  assert.equal(report.failed, 1);
  assert.equal(report.catalogSize, 0);
  assert.equal(report.failures[0].code, "fetch_failed");
  assert.equal(countCalls(server.calls, styleUrl(A)), 3);
  assert.equal(existsSync(sourcePaths(home, "refero-styles").record(A)), false);
  const manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(manifest.styles, {});
  assert.equal(manifest.failures.length, 1);
});

test("robots.txt disallowed styles are skipped without fetching and reported as failures", async (t) => {
  const home = await makeTempHome(t);
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const robots = `User-agent: *\nDisallow: /style/${A}\nAllow: /\n`;
  const server = makeServer(html, {
    sitemap: () => sitemapXml([entry(A), entry(B)]),
    robots: () => robots,
  });
  const report = await syncSource({
    home,
    fetchImpl: server.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T1),
  });
  assert.equal(report.discovered, 2);
  assert.equal(report.fetched, 1);
  assert.equal(report.skipped, 0);
  assert.equal(report.failed, 1);
  assert.equal(report.catalogSize, 1);
  assert.deepEqual(report.failures, [
    {
      id: A,
      url: styleUrl(A),
      code: "robots_disallowed",
      message: `robots.txt disallows /style/${A}`,
    },
  ]);
  assert.equal(countCalls(server.calls, styleUrl(A)), 0);
  assert.equal(countCalls(server.calls, styleUrl(B)), 1);
  const paths = sourcePaths(home, "refero-styles");
  assert.equal(existsSync(paths.record(A)), false);
  assert.equal(existsSync(paths.markdown(A)), false);
  assert.equal(existsSync(paths.record(B)), true);
  const manifest = await readManifest(home, "refero-styles");
  assert.deepEqual(Object.keys(manifest.styles), [B]);
  const catalog = await readCatalog(home, "refero-styles");
  assert.deepEqual(catalog.entries.map((item) => item.id), [B]);
});

test("fatal sitemap failures leave the prior manifest, catalog, and records untouched", async (t) => {
  const home = await makeTempHome(t);
  const html = await readFile(new URL("./fixtures/refero-figma.html", import.meta.url), "utf8");
  const entries = [entry(A), entry(B), entry(C)];
  const initialServer = makeServer(html, { sitemap: () => sitemapXml(entries) });
  await syncSource({
    home,
    fetchImpl: initialServer.fetchImpl,
    sleepImpl: noSleep,
    now: () => new Date(T1),
  });
  const paths = sourcePaths(home, "refero-styles");
  const manifestBefore = await readFile(paths.manifest, "utf8");
  const catalogBefore = await readFile(paths.catalog, "utf8");
  const indexBefore = await readFile(paths.index, "utf8");
  const recordBefore = await readFile(paths.record(A), "utf8");
  const markdownBefore = await readFile(paths.markdown(A), "utf8");

  const networkServer = makeServer(html, {
    sitemap: () => {
      throw new Error("network down");
    },
  });
  await assert.rejects(
    () =>
      syncSource({
        home,
        fetchImpl: networkServer.fetchImpl,
        sleepImpl: noSleep,
        retryBaseDelayMs: 10,
        now: () => new Date(T2),
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, "sync_failed");
      assert.equal(error.exitCode, 1);
      assert.match(error.message, /Could not fetch the style sitemap.*network down/);
      assert.match(error.hint, /unchanged/);
      return true;
    },
  );
  assert.equal(countCalls(networkServer.calls, SITEMAP_URL), 3);
  assert.equal(countCalls(networkServer.calls, ROBOTS_URL), 0);

  const badXmlServer = makeServer(html, { sitemap: () => "<urlset></urlset>" });
  await assert.rejects(
    () =>
      syncSource({
        home,
        fetchImpl: badXmlServer.fetchImpl,
        sleepImpl: noSleep,
        now: () => new Date(T3),
      }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, "sync_failed");
      assert.match(error.message, /Could not parse the style sitemap/);
      return true;
    },
  );

  assert.equal(await readFile(paths.manifest, "utf8"), manifestBefore);
  assert.equal(await readFile(paths.catalog, "utf8"), catalogBefore);
  assert.equal(await readFile(paths.index, "utf8"), indexBefore);
  assert.equal(await readFile(paths.record(A), "utf8"), recordBefore);
  assert.equal(await readFile(paths.markdown(A), "utf8"), markdownBefore);
});
