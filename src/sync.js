import { unlink } from "node:fs/promises";
import { CliError } from "./errors.js";
import { ExtractionError } from "./extract/errors.js";
import { adapterFor } from "./adapters.js";
import { SOURCES, SOURCE_ID } from "./sources.js";
import { fetchWithRetry, sleep } from "./http.js";
import { computeShortIds, rebuildCatalog } from "./catalog.js";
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

async function loadRobots(fetchImpl, options, robotsUrl) {
  if (!robotsUrl) return null;
  try {
    const response = await fetchWithRetry(robotsUrl, {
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

function emptyManifest(adapter) {
  return {
    schemaVersion: SCHEMA_VERSION,
    source: adapter.id,
    sourceUrl: adapter.sourceUrl,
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
  rateLimitMs,
  onProgress = () => {},
  userAgent = "ds-scout/0.1 (design-system research CLI)",
  now = () => new Date(),
} = {}) {
  const adapter = adapterFor(source);
  if (!adapter) {
    throw new CliError("usage_error", `Unsupported source "${source}".`, {
      exitCode: 2,
      hint: `Supported sources: ${SOURCES.map((item) => item.id).join(", ")}.`,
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
  if (rateLimitMs !== undefined && (!Number.isFinite(rateLimitMs) || rateLimitMs < 0)) {
    throw new CliError("usage_error", "Rate limit must be a non-negative number of milliseconds.", {
      exitCode: 2,
    });
  }

  const startedAt = Date.now();
  const priorManifest = (await readManifest(home, source)) ?? emptyManifest(adapter);
  const manifest = {
    ...emptyManifest(adapter),
    ...priorManifest,
    styles: { ...(priorManifest.styles ?? {}) },
  };
  const options = { timeoutMs, retryBaseDelayMs, retryMaxDelayMs, sleepImpl };
  const requestOptions = {
    timeoutMs,
    baseDelayMs: retryBaseDelayMs,
    maxDelayMs: retryMaxDelayMs,
    sleepImpl,
  };

  let discovered;
  try {
    discovered = await adapter.discover({ fetchImpl, requestOptions });
  } catch (error) {
    const verb = error instanceof ExtractionError ? "parse" : "fetch";
    throw new CliError("sync_failed", `Could not ${verb} the ${adapter.indexLabel}: ${error.message}`, {
      exitCode: 1,
      hint: "The existing local catalog was left unchanged. Check your network connection and retry.",
    });
  }

  const targets = limit ? discovered.slice(0, limit) : discovered;
  const robots = await loadRobots(fetchImpl, options, adapter.robotsUrl);

  const effectiveRateLimitMs = rateLimitMs ?? adapter.rateLimitMs ?? 0;
  const wait = sleepImpl ?? sleep;
  const counts = { fetched: 0, skipped: 0, failed: 0 };
  const failures = [];
  let processed = 0;
  const fetchedAtIso = () => now().toISOString();

  onProgress(
    `${source}: ${targets.length} of ${discovered.length} ${adapter.itemNoun} to process (${concurrency} workers)`,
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
      if (effectiveRateLimitMs > 0) await wait(effectiveRateLimitMs);
      const fetchedAt = fetchedAtIso();
      const { record, markdown } = await adapter.extract(target, {
        fetchImpl,
        requestOptions,
        fetchedAt,
      });
      record.id = target.id;
      record.shortId = computeShortIds([record.id]).get(String(record.id).toLowerCase());

      if (markdown !== null && markdown !== undefined) {
        await writeMarkdown(home, source, target.id, markdown);
      } else {
        await unlink(sourcePaths(home, source).markdown(target.id)).catch(() => {});
      }
      await writeRecord(home, source, record);

      manifest.styles[target.id] = { lastmod: target.lastmod ?? null, fetchedAt };
      counts.fetched += 1;
    } catch (error) {
      counts.failed += 1;
      failures.push({
        id: target.id,
        url: target.url,
        code: error instanceof ExtractionError ? "extraction_failed" : "fetch_failed",
        message: error?.message ?? String(error),
      });
      onProgress(`${source}: failed ${target.id}: ${error?.message ?? String(error)}`);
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
          `${source}: ${processed}/${targets.length} processed (fetched ${counts.fetched}, skipped ${counts.skipped}, failed ${counts.failed})`,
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
    sourceUrl: adapter.sourceUrl,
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

export async function syncSources({ home, source = null, onProgress = () => {}, ...options } = {}) {
  if (source) return syncSource({ home, source, onProgress, ...options });
  const reports = [];
  for (const info of SOURCES) {
    try {
      reports.push(await syncSource({ home, source: info.id, onProgress, ...options }));
    } catch (error) {
      if (!(error instanceof CliError) || error.code === "usage_error") throw error;
      reports.push({
        source: info.id,
        error: { code: error.code, message: error.message, ...(error.hint ? { hint: error.hint } : {}) },
      });
    }
  }
  return { sources: reports };
}
