import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CliError } from "../src/errors.js";
import { downloadMedia, mediaAssets, mediaResponse } from "../src/media.js";
import { USER_AGENT } from "../src/util.js";
import { makeRecord, makeTempHome } from "./helpers.js";

const MEDIA_ID = "abcd1234-1111-4111-8111-111111111111";

function payload(bytes) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
}

function fakeResponse(bytes, { status = 200, contentType = "application/octet-stream" } = {}) {
  const buffer = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {
      get(name) {
        return String(name).toLowerCase() === "content-type" ? contentType : null;
      },
    },
    arrayBuffer: async () => payload(buffer),
  };
}

function routeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(String(url), calls.length);
  };
  return { fetchImpl, calls };
}

const noSleep = async () => {
  throw new Error("retry sleep should not be needed");
};

test("mediaAssets lists populated kinds in a stable order", () => {
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: "https://cdn.example/shot.jpg",
      thumbnail: " ",
      previewVideo: "https://cdn.example/movie.mp4",
      previewVideoPoster: null,
      detailPreviewVideo: "https://cdn.example/detail.mp4",
      detailPreviewVideoPoster: undefined,
      icon: "https://cdn.example/icon.png",
    },
  });
  assert.deepEqual(
    mediaAssets(record).map(({ kind, baseName }) => [kind, baseName]),
    [
      ["screenshot", "screenshot"],
      ["previewVideo", "preview-video"],
      ["detailPreviewVideo", "detail-preview-video"],
      ["icon", "icon"],
    ],
  );
  const response = mediaResponse(record);
  assert.equal(response.id, MEDIA_ID);
  assert.equal(response.shortId, "abcd1234");
  assert.equal(response.sourcePage, `https://styles.refero.design/style/${MEDIA_ID}`);
  assert.equal(response.media.previewVideo, "https://cdn.example/movie.mp4");
});

test("downloadMedia saves every asset with URL or content-type extensions", async (t) => {
  const dir = join(await makeTempHome(t, "ds-scout-media-"), "nested", "downloads");
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: "https://cdn.example/shot.jpg",
      thumbnail: "https://cdn.example/thumb",
      previewVideo: "https://cdn.example/movie.mp4?v=2",
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: "https://cdn.example/icon.svg?color=dark",
    },
  });
  const bodies = {
    "https://cdn.example/shot.jpg": fakeResponse(Buffer.from([0xff, 0xd8, 0xff, 0x01]), {
      contentType: "image/jpeg",
    }),
    "https://cdn.example/thumb": fakeResponse("thumbnail-png-bytes", {
      contentType: "image/png; charset=binary",
    }),
    "https://cdn.example/movie.mp4?v=2": fakeResponse("fake-mp4-bytes", {
      contentType: "video/mp4",
    }),
    "https://cdn.example/icon.svg?color=dark": fakeResponse("<svg></svg>", {
      contentType: "image/svg+xml",
    }),
  };
  const { fetchImpl, calls } = routeFetch((url) => {
    if (!(url in bodies)) throw new Error(`unexpected URL ${url}`);
    return bodies[url];
  });

  const result = await downloadMedia(record, dir, { fetchImpl, sleepImpl: noSleep });
  assert.equal(result.id, MEDIA_ID);
  assert.equal(result.shortId, "abcd1234");
  assert.equal(result.dir, resolve(dir));
  assert.equal(result.downloaded, 4);
  assert.equal(result.failed, 0);
  assert.equal(result.assets.length, 4);
  assert.ok(result.assets.every((asset) => asset.ok === true));
  assert.equal("error" in result.assets[0], false);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((call) => call.init.headers["user-agent"] === USER_AGENT));
  assert.ok(calls.every((call) => call.init.signal instanceof AbortSignal));

  const byKind = Object.fromEntries(result.assets.map((asset) => [asset.kind, asset]));
  assert.equal(byKind.screenshot.path, join(resolve(dir), "abcd1234-screenshot.jpg"));
  assert.equal(byKind.screenshot.bytes, 4);
  assert.equal(byKind.thumbnail.path, join(resolve(dir), "abcd1234-thumbnail.png"));
  assert.equal(byKind.previewVideo.path, join(resolve(dir), "abcd1234-preview-video.mp4"));
  assert.equal(byKind.icon.path, join(resolve(dir), "abcd1234-icon.svg"));

  assert.deepEqual(await readFile(byKind.screenshot.path), Buffer.from([0xff, 0xd8, 0xff, 0x01]));
  assert.equal(await readFile(byKind.thumbnail.path, "utf8"), "thumbnail-png-bytes");
  assert.equal(await readFile(byKind.previewVideo.path, "utf8"), "fake-mp4-bytes");
  assert.equal(await readFile(byKind.icon.path, "utf8"), "<svg></svg>");
  assert.deepEqual((await readdir(resolve(dir))).sort(), [
    "abcd1234-icon.svg",
    "abcd1234-preview-video.mp4",
    "abcd1234-screenshot.jpg",
    "abcd1234-thumbnail.png",
  ]);
});

test("downloadMedia falls back to .bin for unknown types and no extension", async (t) => {
  const dir = await makeTempHome(t, "ds-scout-media-");
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: "https://cdn.example/no-extension",
      thumbnail: null,
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
  });
  const { fetchImpl } = routeFetch(() => fakeResponse("opaque", { contentType: "application/x-thing" }));
  const result = await downloadMedia(record, dir, { fetchImpl, sleepImpl: noSleep });
  assert.equal(result.downloaded, 1);
  assert.equal(result.assets[0].path, join(resolve(dir), "abcd1234-screenshot.bin"));
  assert.equal(await readFile(result.assets[0].path, "utf8"), "opaque");
});

test("downloadMedia reports partial failures after one retry and keeps good files", async (t) => {
  const dir = await makeTempHome(t, "ds-scout-media-");
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: "https://cdn.example/fail.jpg",
      thumbnail: "https://cdn.example/ok.png",
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
  });
  const sleepCalls = [];
  let failures = 0;
  const { fetchImpl, calls } = routeFetch((url) => {
    if (url.endsWith("fail.jpg")) {
      failures += 1;
      throw new Error("network down");
    }
    return fakeResponse("ok-bytes", { contentType: "image/png" });
  });

  const result = await downloadMedia(record, dir, {
    fetchImpl,
    retryBaseDelayMs: 7,
    retryMaxDelayMs: 100,
    sleepImpl: async (ms) => {
      sleepCalls.push(ms);
    },
  });
  assert.equal(result.downloaded, 1);
  assert.equal(result.failed, 1);
  assert.equal(failures, 2);
  assert.deepEqual(sleepCalls, [7]);
  assert.equal(calls.length, 3);
  const failed = result.assets.find((asset) => asset.kind === "screenshot");
  assert.equal(failed.ok, false);
  assert.equal(failed.bytes, null);
  assert.equal("path" in failed, false);
  assert.deepEqual(failed.error, { code: "download_failed", message: "network down" });
  const ok = result.assets.find((asset) => asset.kind === "thumbnail");
  assert.equal(ok.ok, true);
  assert.equal(await readFile(ok.path, "utf8"), "ok-bytes");
  assert.deepEqual(await readdir(resolve(dir)), ["abcd1234-thumbnail.png"]);
  assert.equal(existsSync(join(resolve(dir), "abcd1234-screenshot.jpg")), false);
});

test("downloadMedia throws media_download_failed when every asset fails", async (t) => {
  const dir = await makeTempHome(t, "ds-scout-media-");
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: "https://cdn.example/a.jpg",
      thumbnail: "https://cdn.example/b.jpg",
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
  });
  const { fetchImpl, calls } = routeFetch(() => ({ ok: false, status: 404, statusText: "Not Found" }));
  await assert.rejects(
    () => downloadMedia(record, dir, { fetchImpl, sleepImpl: noSleep }),
    (error) => {
      assert.ok(error instanceof CliError);
      assert.equal(error.code, "media_download_failed");
      assert.equal(error.exitCode, 1);
      assert.match(error.message, /abcd1234/);
      assert.match(error.hint, /ds-scout media/);
      assert.equal(error.details.length, 2);
      assert.ok(error.details.every((asset) => asset.ok === false));
      assert.ok(error.details.every((asset) => asset.error.code === "download_failed"));
      assert.match(error.details[0].error.message, /404/);
      return true;
    },
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(await readdir(resolve(dir)), []);
});

test("downloadMedia with no available assets returns an empty report", async (t) => {
  const dir = join(await makeTempHome(t, "ds-scout-media-"), "empty-downloads");
  const record = makeRecord({
    id: MEDIA_ID,
    shortId: "abcd1234",
    media: {
      screenshot: null,
      thumbnail: null,
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
  });
  const { fetchImpl, calls } = routeFetch(() => {
    throw new Error("should not fetch");
  });
  const result = await downloadMedia(record, dir, { fetchImpl });
  assert.equal(result.downloaded, 0);
  assert.equal(result.failed, 0);
  assert.deepEqual(result.assets, []);
  assert.equal(calls.length, 0);
  assert.equal(existsSync(resolve(dir)), true);
});
