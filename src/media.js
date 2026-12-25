import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CliError } from "./errors.js";
import { fetchWithRetry } from "./http.js";
import { atomicWrite, USER_AGENT } from "./util.js";

const MEDIA_ASSETS = [
  ["screenshot", "screenshot"],
  ["thumbnail", "thumbnail"],
  ["previewVideo", "preview-video"],
  ["previewVideoPoster", "preview-video-poster"],
  ["detailPreviewVideo", "detail-preview-video"],
  ["detailPreviewVideoPoster", "detail-preview-video-poster"],
  ["icon", "icon"],
];

const EXT_BY_CONTENT_TYPE = new Map([
  ["image/jpeg", "jpg"],
  ["image/jpg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["image/avif", "avif"],
  ["image/svg+xml", "svg"],
  ["video/mp4", "mp4"],
  ["video/webm", "webm"],
  ["video/quicktime", "mov"],
]);

function extensionFromUrl(url) {
  try {
    const { pathname } = new URL(url);
    const match = pathname.match(/\.([a-z0-9]{2,5})$/i);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function extensionFromContentType(contentType) {
  if (!contentType) return null;
  const base = contentType.split(";")[0].trim().toLowerCase();
  return EXT_BY_CONTENT_TYPE.get(base) ?? null;
}

export function mediaAssets(record) {
  const media = record.media ?? {};
  const assets = [];
  for (const [kind, baseName] of MEDIA_ASSETS) {
    const url = media[kind];
    if (typeof url === "string" && url.trim()) assets.push({ kind, baseName, url: url.trim() });
  }
  return assets;
}

export function mediaResponse(record) {
  return {
    id: record.id,
    shortId: record.shortId,
    name: record.name,
    sourcePage: record.source?.pageUrl ?? null,
    media: record.media ?? {},
  };
}

export async function downloadMedia(
  record,
  dir,
  { fetchImpl = fetch, timeoutMs = 60000, retryBaseDelayMs = 500, retryMaxDelayMs = 4000, sleepImpl } = {},
) {
  const targetDir = resolve(dir);
  await mkdir(targetDir, { recursive: true });
  const assets = [];
  let downloaded = 0;
  let failed = 0;

  for (const asset of mediaAssets(record)) {
    try {
      const response = await fetchWithRetry(asset.url, {
        fetchImpl,
        headers: { "user-agent": USER_AGENT },
        timeoutMs,
        retries: 1,
        baseDelayMs: retryBaseDelayMs,
        maxDelayMs: retryMaxDelayMs,
        sleepImpl,
      });
      const contentType = response.headers?.get?.("content-type") ?? null;
      const buffer = Buffer.from(await response.arrayBuffer());
      const ext =
        extensionFromUrl(asset.url) ?? extensionFromContentType(contentType) ?? "bin";
      const filePath = join(targetDir, `${record.shortId}-${asset.baseName}.${ext}`);
      await atomicWrite(filePath, buffer);
      downloaded += 1;
      assets.push({
        kind: asset.kind,
        url: asset.url,
        path: filePath,
        bytes: buffer.length,
        ok: true,
      });
    } catch (error) {
      failed += 1;
      assets.push({
        kind: asset.kind,
        url: asset.url,
        bytes: null,
        ok: false,
        error: { code: "download_failed", message: error?.message ?? String(error) },
      });
    }
  }

  if (assets.length > 0 && downloaded === 0) {
    throw new CliError("media_download_failed", `Failed to download any media for ${record.shortId}.`, {
      exitCode: 1,
      hint: "Check your network connection or run `ds-scout media <id>` to inspect the URLs.",
      details: assets,
    });
  }

  return {
    id: record.id,
    shortId: record.shortId,
    name: record.name,
    dir: targetDir,
    downloaded,
    failed,
    assets,
  };
}
