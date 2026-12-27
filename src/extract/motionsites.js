import { fetchWithRetry } from "../http.js";
import { ExtractionError } from "./errors.js";
import { parseTsr } from "./tsr-stream.js";
import {
  MOTIONSITES_SITE_URL,
  MOTIONSITES_SOURCE_ID,
  MOTIONSITES_SOURCE_URL,
  MOTIONSITES_STYLE_URL_PREFIX,
} from "../sources.js";

export {
  MOTIONSITES_SITE_URL,
  MOTIONSITES_SOURCE_ID,
  MOTIONSITES_SOURCE_URL,
  MOTIONSITES_STYLE_URL_PREFIX,
};
export const MOTIONSITES_RECORD_PREFIX = "ms-";
export const MOTIONSITES_DESIGN_PATH = "/design/";

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function designPageUrl(slug) {
  return `${MOTIONSITES_STYLE_URL_PREFIX}${encodeURIComponent(slug)}`;
}

export function parseStyleUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  if (url.hostname.toLowerCase() !== "motionsites.ai") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || parts[0] !== "design") return null;
  const slug = decodeURIComponent(parts[1]).toLowerCase();
  if (!SLUG_RE.test(slug)) return null;
  return `${MOTIONSITES_RECORD_PREFIX}${slug}`;
}

export function parseDesignSitemap(xml) {
  const text = String(xml ?? "");
  if (!/<urlset\b/i.test(text)) throw new ExtractionError("Design sitemap is missing a urlset");
  const entries = [];
  const seen = new Set();
  for (const block of text.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = /<loc>\s*([^<]+?)\s*<\/loc>/i.exec(block[1])?.[1];
    if (!loc) continue;
    let url;
    try {
      url = new URL(loc);
    } catch {
      continue;
    }
    if (url.hostname.toLowerCase() !== "motionsites.ai") continue;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length !== 2 || parts[0] !== "design") continue;
    const slug = decodeURIComponent(parts[1]).toLowerCase();
    if (!SLUG_RE.test(slug) || seen.has(slug)) continue;
    seen.add(slug);
    const lastmod = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/i.exec(block[1])?.[1] ?? null;
    entries.push({
      id: `${MOTIONSITES_RECORD_PREFIX}${slug}`,
      slug,
      url: designPageUrl(slug),
      lastmod,
    });
  }
  if (entries.length === 0) {
    throw new ExtractionError("Design sitemap has no design entries");
  }
  return entries;
}

function findDesignMatch(router, slug) {
  const matches = Array.isArray(router?.matches) ? router.matches : [];
  for (const match of matches) {
    const routeId = typeof match?.i === "string" ? match.i : "";
    const data = match?.l;
    if (
      routeId.includes("\u0000design\u0000") &&
      routeId.endsWith(`\u0000design\u0000${slug}`) &&
      data &&
      typeof data === "object" &&
      !Array.isArray(data)
    ) {
      return data;
    }
  }
  return null;
}

function stringOrNull(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

export function normalizeDesignRecord({ slug, data, lastmod = null, fetchedAt }) {
  const title = stringOrNull(data?.title);
  if (!title) throw new ExtractionError("Motion design data is missing a title");
  const kind = stringOrNull(data.kind) ?? "";
  const category = stringOrNull(data.category) ?? "";
  const subject = stringOrNull(data.subject) ?? "";
  const summary = stringOrNull(data.summary) ?? "";
  const tags = Array.isArray(data.tags)
    ? data.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const related = (Array.isArray(data.related) ? data.related : [])
    .map((item) => {
      const id = stringOrNull(item?.id);
      if (!id) return null;
      return {
        id,
        title: stringOrNull(item.title) ?? "",
        kind: stringOrNull(item.kind) ?? "",
        free: Boolean(item.free),
        image: stringOrNull(item.image),
      };
    })
    .filter(Boolean);
  const video = stringOrNull(data.video);
  const videoFallback = stringOrNull(data.videoFallback);
  const image = stringOrNull(data.image);
  const poster = stringOrNull(data.poster);
  const slugText = slug.toLowerCase();
  const keywords = [kind, category, subject, ...tags].filter(Boolean);

  return {
    schemaVersion: 1,
    id: `${MOTIONSITES_RECORD_PREFIX}${slugText}`,
    shortId: null,
    type: "motion",
    name: title,
    website: designPageUrl(slugText),
    tags,
    source: {
      catalog: MOTIONSITES_SOURCE_ID,
      styleId: slugText,
      pageUrl: designPageUrl(slugText),
      fetchedAt,
      lastmod: lastmod ?? null,
      keywords,
    },
    overview: {
      theme: null,
      industry: category,
      northStar: subject,
      description: summary,
    },
    colors: [],
    surfaces: [],
    typography: [],
    typeScale: [],
    spacing: {
      radius: {},
      elementGap: null,
      sectionGap: null,
      cardPadding: null,
      pageMaxWidth: null,
    },
    layout: "",
    elevation: [],
    elevationPhilosophy: null,
    gradients: [],
    components: [],
    dos: [],
    donts: [],
    imagery: "",
    similar: [],
    media: {
      screenshot: image,
      thumbnail: poster ?? image,
      previewVideo: video,
      previewVideoPoster: poster ?? image,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
    template: {
      id: stringOrNull(data.id) ?? slugText,
      kind,
      category,
      free: Boolean(data.free),
      subject,
      note: stringOrNull(data.note),
      added: stringOrNull(data.added),
      naturalRatio: Boolean(data.naturalRatio),
      tags,
      videoFallback,
      related,
      relatedAreSimilar: Boolean(data.relatedAreSimilar),
    },
  };
}

export function extractDesignPage(html, { slug, pageUrl, lastmod = null, fetchedAt }) {
  const router = parseTsr(html);
  const data = findDesignMatch(router, slug);
  if (!data) throw new ExtractionError(`Design "${slug}" not found in page`);
  const record = normalizeDesignRecord({ slug, data, lastmod, fetchedAt });
  record.source.pageUrl = pageUrl ?? record.source.pageUrl;
  record.website = pageUrl ?? record.website;
  return { record, markdown: null };
}

export const motionsitesAdapter = {
  id: MOTIONSITES_SOURCE_ID,
  name: "motionsites.ai",
  sourceUrl: MOTIONSITES_SOURCE_URL,
  siteUrl: MOTIONSITES_SITE_URL,
  indexLabel: "design sitemap",
  itemNoun: "designs",
  robotsUrl: `${MOTIONSITES_SITE_URL}/robots.txt`,
  rateLimitMs: 120,
  urlHint: "https://motionsites.ai/design/<slug>",
  parseUrl: parseStyleUrl,
  pageUrl: designPageUrl,
  async discover({ fetchImpl, requestOptions }) {
    const response = await fetchWithRetry(MOTIONSITES_SOURCE_URL, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    const xml = await response.text();
    return parseDesignSitemap(xml);
  },
  async extract(target, { fetchImpl, requestOptions, fetchedAt }) {
    const response = await fetchWithRetry(target.url, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    const html = await response.text();
    return extractDesignPage(html, {
      slug: target.slug,
      pageUrl: target.pageUrl,
      lastmod: target.lastmod,
      fetchedAt,
    });
  },
};
