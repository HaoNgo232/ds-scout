import { unlink } from "node:fs/promises";
import { CliError } from "./errors.js";
import {
  ExtractionError,
  SITEMAP_URL,
  SOURCE_ID,
  SOURCE_URL,
  extractStylePage,
  parseStyleSitemap,
} from "./extract/refero-styles.js";
import { fetchWithRetry } from "./http.js";
import { compactId } from "./catalog.js";
import { rebuildCatalog } from "./catalog.js";
import {
  SCHEMA_VERSION,
  hasRecord,
  readManifest,
  sourcePaths,
  writeManifest,
  writeMarkdown,
  writeRecord,
} from "./store.js";

export const DEFAULT_CONCURRENCY = 4;
export const MAX_CONCURRENCY = 8;

function parseRobotsGroups(text) {
  const groups = [];
  let current = null;
  let rulesStarted = false;
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || rulesStarted) {
        current = { agents: [], rules: [] };
        groups.push(current);
        rulesStarted = false;
      }
      current.agents.push(value.toLowerCase());
    } else if (key === "allow" || key === "disallow") {
      if (!current) {
        current = { agents: ["*"], rules: [] };
        groups.push(current);
      }
      rulesStarted = true;
      current.rules.push({ allow: key === "allow", path: value });
    }
  }
  return groups;
}

export function isPathAllowed(robotsText, userAgent, path) {
  if (!robotsText) return true;
  const groups = parseRobotsGroups(robotsText);
  const ua = String(userAgent ?? "").toLowerCase();
  const token = ua.split("/")[0].trim();
  const specific = groups.filter((group) =>
    group.agents.some((agent) => agent !== "*" && token.length > 0 && agent.includes(token)),
  );
  const applicable =
    specific.length > 0 ? specific : groups.filter((group) => group.agents.includes("*"));
  let best = null;
  for (const group of applicable) {
    for (const rule of group.rules) {
      if (!rule.path) continue;
      if (!path.startsWith(rule.path)) continue;
      if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) {
        best = rule;
      }
    }
  }
  if (!best) return true;
  return best.allow;
}

async function loadRobots(fetchImpl, options) {
  const url = `${SOURCE_URL}/robots.txt`;
  try {
    const response = await fetchWithRetry(url, {
      fetchImpl,
      timeoutMs: options.timeoutMs,
      retries: 1,
      baseDelayMs: options.retryBaseDelayMs,
      maxDelayMs: options.retryMaxDelayMs,
      sleepImpl: options.sleepImpl,
    });
    return await response.text();
  } catch {
    return null;
  }
}

function emptyManifest() {
  return {
    schemaVersion: SCHEMA_VERSION,
    source: SOURCE_ID,
    sourceUrl: SITEMAP_URL,
    syncedAt: null,
    discovered: 0,
    counts: null,
    failures: [],
    styles: {},
  };
}

export async function syncSource({
  home,
  source = SOURCE_ID,
  refresh = false,
  limit = null,
  concurrency = DEFAULT_CONCURRENCY,
  fetchImpl = fetch,
  sleepImpl,
  timeoutMs = 20000,
  retryBaseDelayMs = 500,
  retryMaxDelayMs = 4000,
  onProgress = () => {},
  userAgent = "ds-scout/0.1 (design-system research CLI)",
  now = () => new Date(),
} = {}) {
  if (source !== SOURCE_ID) {
    throw new CliError("usage_error", `Unsupported source "${source}".`, {
      exitCode: 2,
      hint: `v0 supports only the "${SOURCE_ID}" source.`,
    });
  }
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new CliError("usage_error", `Concurrency must be an integer from 1 to ${MAX_CONCURRENCY}.`, {
      exitCode: 2,
      hint: `Use --concurrency between 1 and ${MAX_CONCURRENCY} (default ${DEFAULT_CONCURRENCY}).`,
    });
  }
  if (limit !== null && limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw new CliError("usage_error", "Limit must be a positive integer.", {
      exitCode: 2,
      hint: "Use --limit N with N >= 1.",
    });
  }

  const startedAt = Date.now();
  const priorManifest = (await readManifest(home, source)) ?? emptyManifest();
  const manifest = {
    ...emptyManifest(),
    ...priorManifest,
    styles: { ...(priorManifest.styles ?? {}) },
  };
  const options = { timeoutMs, retryBaseDelayMs, retryMaxDelayMs, sleepImpl };

  let sitemapResponse;
  try {
    sitemapResponse = await fetchWithRetry(SITEMAP_URL, {
      fetchImpl,
      timeoutMs,
      retries: 2,
      baseDelayMs: retryBaseDelayMs,
      maxDelayMs: retryMaxDelayMs,
      sleepImpl,
    });
  } catch (error) {
    throw new CliError("sync_failed", `Could not fetch the style sitemap: ${error.message}`, {
      exitCode: 1,
      hint: "The existing local catalog was left unchanged. Check your network connection and retry.",
    });
  }

  let discovered;
  try {
    discovered = parseStyleSitemap(await sitemapResponse.text());
  } catch (error) {
    throw new CliError("sync_failed", `Could not parse the style sitemap: ${error.message}`, {
      exitCode: 1,
      hint: "The existing local catalog was left unchanged.",
    });
  }

  const targets = limit ? discovered.slice(0, limit) : discovered;
  const robots = await loadRobots(fetchImpl, options);

  const counts = { fetched: 0, skipped: 0, failed: 0 };
  const failures = [];
  let processed = 0;
  const fetchedAtIso = () => now().toISOString();

  onProgress(
    `refero-styles: ${targets.length} of ${discovered.length} styles to process (${concurrency} workers)`,
  );

  async function processOne(target) {
    const pagePath = new URL(target.url).pathname;
    if (!isPathAllowed(robots, userAgent, pagePath)) {
      counts.failed += 1;
      failures.push({
        id: target.id,
        url: target.url,
        code: "robots_disallowed",
        message: `robots.txt disallows ${pagePath}`,
      });
      return;
    }

    const previous = manifest.styles[target.id];
    if (
      !refresh &&
      previous &&
      previous.lastmod === target.lastmod &&
      (await hasRecord(home, source, target.id))
    ) {
      counts.skipped += 1;
      return;
    }

    try {
      const response = await fetchWithRetry(target.url, {
        fetchImpl,
        timeoutMs,
        retries: 2,
        baseDelayMs: retryBaseDelayMs,
        maxDelayMs: retryMaxDelayMs,
        sleepImpl,
      });
      const html = await response.text();
      const fetchedAt = fetchedAtIso();
      const { record, markdown } = extractStylePage(html, {
        id: target.id,
        pageUrl: target.url,
        lastmod: target.lastmod,
        fetchedAt,
      });
      record.shortId = compactId(record.id).slice(0, 8);

      if (markdown !== null && markdown !== undefined) {
        await writeMarkdown(home, source, target.id, markdown);
      } else {
        await unlink(sourcePaths(home, source).markdown(target.id)).catch(() => {});
      }
      await writeRecord(home, source, record);

      manifest.styles[target.id] = { lastmod: target.lastmod, fetchedAt };
      counts.fetched += 1;
    } catch (error) {
      counts.failed += 1;
      failures.push({
        id: target.id,
        url: target.url,
        code: error instanceof ExtractionError ? "extraction_failed" : "fetch_failed",
        message: error?.message ?? String(error),
      });
      onProgress(`refero-styles: failed ${target.id}: ${error?.message ?? String(error)}`);
    }
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, targets.length));
  const workers = Array.from({ length: targets.length === 0 ? 0 : workerCount }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= targets.length) return;
      await processOne(targets[index]);
      processed += 1;
      if (processed % 50 === 0 || processed === targets.length) {
        onProgress(
          `refero-styles: ${processed}/${targets.length} processed (fetched ${counts.fetched}, skipped ${counts.skipped}, failed ${counts.failed})`,
        );
      }
    }
  });
  await Promise.all(workers);

  failures.sort((a, b) => a.id.localeCompare(b.id));
  const syncedAt = fetchedAtIso();
  const { catalog } = await rebuildCatalog(home, source, { generatedAt: syncedAt });
  const durationMs = Date.now() - startedAt;

  const sortedStyles = {};
  for (const id of Object.keys(manifest.styles).sort()) {
    sortedStyles[id] = manifest.styles[id];
  }
  const nextManifest = {
    schemaVersion: SCHEMA_VERSION,
    source,
    sourceUrl: SITEMAP_URL,
    syncedAt,
    discovered: discovered.length,
    counts: {
      considered: targets.length,
      fetched: counts.fetched,
      skipped: counts.skipped,
      failed: counts.failed,
      catalogSize: catalog.count,
      durationMs,
    },
    failures,
    styles: sortedStyles,
  };
  await writeManifest(home, source, nextManifest);

  return {
    source,
    discovered: discovered.length,
    considered: targets.length,
    fetched: counts.fetched,
    skipped: counts.skipped,
    failed: counts.failed,
    catalogSize: catalog.count,
    durationMs,
    syncedAt,
    failures,
  };
}
