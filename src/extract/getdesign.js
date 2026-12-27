import { fetchWithRetry, sleep } from "../http.js";
import { themeFromHex } from "./color.js";
import { ExtractionError } from "./errors.js";
import { parseTsr } from "./tsr-stream.js";
import {
  GETDESIGN_INDEX_URL,
  GETDESIGN_SOURCE_ID,
  GETDESIGN_SOURCE_URL,
  GETDESIGN_STYLE_URL_PREFIX,
} from "../sources.js";

export {
  GETDESIGN_INDEX_URL,
  GETDESIGN_SOURCE_ID,
  GETDESIGN_SOURCE_URL,
  GETDESIGN_STYLE_URL_PREFIX,
};
export const GETDESIGN_RECORD_PREFIX = "gdm-";
export const GETDESIGN_CDN_ORIGIN = "https://cdn.getdesign.md";
export const GETDESIGN_DESIGN_PATH = "/design-md/";

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

export function designPageUrl(slug) {
  return `${GETDESIGN_STYLE_URL_PREFIX}${encodeURIComponent(slug)}`;
}

export function parseDesignUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  if (url.hostname.toLowerCase() !== "getdesign.md") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2 || parts[0] !== "design-md") return null;
  const slug = decodeURIComponent(parts[1]).toLowerCase();
  if (!SLUG_RE.test(slug)) return null;
  return `${GETDESIGN_RECORD_PREFIX}${slug}`;
}

function cdnUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  if (/^https?:\/\//i.test(text)) return text;
  return `${GETDESIGN_CDN_ORIGIN}${text.startsWith("/") ? "" : "/"}${text}`;
}

// The index is server-rendered HTML; cards link to /design-md/<slug>.
export function parseIndexPage(html, page = 1) {
  const text = String(html ?? "");
  const slugs = [];
  const seen = new Set();
  // Live cards carry the list page in the href (/design-md/<slug>?page=2).
  const anchorRe = /href="(?:https?:\/\/(?:www\.)?getdesign\.md)?\/design-md\/([a-z0-9][a-z0-9-]*)(?:[?#][^"]*)?\/?"/gi;
  for (const match of text.matchAll(anchorRe)) {
    const slug = match[1].toLowerCase();
    if (seen.has(slug)) continue;
    seen.add(slug);
    slugs.push(slug);
  }
  const next = page + 1;
  const hasNext = new RegExp(
    `(?:href="[^"]*[?&]page=${next}(?:&|")|aria-label="Page ${next}")`,
  ).test(text);
  return { slugs, hasNext };
}

function findDesignMatch(router, slug) {
  const matches = Array.isArray(router?.matches) ? router.matches : [];
  for (const match of matches) {
    const routeId = typeof match?.i === "string" ? match.i : "";
    const data = match?.l;
    if (
      routeId.includes("\u0000design-md\u0000") &&
      routeId.endsWith(`\u0000${slug}\u0000`) &&
      data &&
      typeof data === "object" &&
      data.item &&
      typeof data.item === "object"
    ) {
      return data;
    }
  }
  return null;
}

function inferThemeFromTokens(tokens) {
  const colors = Array.isArray(tokens?.colors) ? tokens.colors : [];
  const entries = colors.map((color) => ({
    role: String(color?.role ?? color?.token ?? ""),
    token: String(color?.token ?? ""),
    hex: String(color?.hex ?? ""),
  }));
  const surface = entries.filter((entry) =>
    /(canvas|surface|background|neutral|base|paper|bg)/i.test(entry.role) &&
    !/on-|foreground|text|accent/i.test(entry.role),
  );
  for (const entry of surface) {
    const theme = themeFromHex(entry.hex);
    if (theme) return theme;
  }
  return null;
}

export function normalizeDesignRecord({ slug, data, fetchedAt }) {
  const item = data.item;
  const tokens = data.designTokens && typeof data.designTokens === "object" ? data.designTokens : {};
  const pageNote = data.pageNote && typeof data.pageNote === "object" ? data.pageNote : {};
  const title = String(item.title ?? "").trim() || slug;
  const tags = Array.isArray(item.tags)
    ? item.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const category = String(item.category ?? "").trim();

  const colors = (Array.isArray(tokens.colors) ? tokens.colors : [])
    .map((color) => {
      const hex = String(color?.hex ?? "").trim().toLowerCase();
      if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/.test(hex)) return null;
      const role = String(color?.role ?? color?.token ?? "").trim() || "color";
      const name = String(color?.name ?? "").trim() || role;
      return { hex, name, role, group: "other" };
    })
    .filter(Boolean);

  const surfaces = colors
    .filter((color) => /(canvas|surface|background|neutral|base|paper|bg)/i.test(color.role))
    .map((color, index) => ({
      hex: color.hex,
      name: color.name,
      level: index + 1,
      purpose: color.role,
    }));

  const typography = [];
  const typeScale = [];
  for (const font of Array.isArray(tokens.fonts) ? tokens.fonts : []) {
    const family = String(font?.family ?? "").trim();
    if (!family) continue;
    const weights = Array.isArray(font.weights)
      ? font.weights.map((weight) => String(weight)).filter(Boolean)
      : [];
    const range = Array.isArray(font.sizeRange) ? font.sizeRange : [];
    const min = Number.isFinite(Number(range[0])) ? Number(range[0]) : null;
    const max = Number.isFinite(Number(range[1])) ? Number(range[1]) : null;
    const sizes =
      min !== null && max !== null
        ? min === max
          ? String(min)
          : `${min}-${max}`
        : min !== null
          ? String(min)
          : null;
    const sample = font.sample && typeof font.sample === "object" ? font.sample : {};
    const lineHeight =
      sample.lineHeight !== undefined && sample.lineHeight !== null
        ? String(sample.lineHeight)
        : null;
    const tracking =
      sample.trackingEm !== undefined && sample.trackingEm !== null
        ? `${sample.trackingEm}em`
        : null;
    const role = String(font.role ?? "").trim();
    typography.push({
      family,
      weights: weights.length ? weights.join(", ") : null,
      sizes,
      lineHeight,
      tracking,
      substitute: null,
      role,
      features: null,
    });
    if (min !== null) {
      typeScale.push({
        role: role || "body",
        size: min,
        lineHeight: sample.lineHeight ?? null,
        letterSpacing: sample.trackingEm ?? null,
      });
    }
  }

  const radius = {};
  for (const entry of Array.isArray(tokens.radius) ? tokens.radius : []) {
    const name = String(entry?.name ?? "").trim();
    const value = String(entry?.value ?? "").trim();
    if (name && value) radius[name] = value;
  }
  const spacingScale = {};
  for (const entry of Array.isArray(tokens.spacing) ? tokens.spacing : []) {
    const name = String(entry?.name ?? "").trim();
    const value = String(entry?.value ?? "").trim();
    if (name && value) spacingScale[name] = value;
  }

  const components = (Array.isArray(tokens.components) ? tokens.components : [])
    .map((component) => {
      const token = String(component?.token ?? "").trim();
      const label = String(component?.label ?? "").trim();
      const text = String(component?.text ?? "").trim();
      if (!token && !label) return null;
      return { name: label || token, role: token, description: text };
    })
    .filter(Boolean);

  const sections = (Array.isArray(pageNote.sections) ? pageNote.sections : [])
    .map((section) => ({
      heading: String(section?.heading ?? "").trim(),
      body: String(section?.body ?? "").trim(),
    }))
    .filter((section) => section.heading || section.body);

  const pages = Array.isArray(item.pages) ? item.pages : [];
  const screenshots = pages.map((page) => cdnUrl(page?.src)).filter(Boolean);
  const summary = String(tokens.summary ?? "").trim();
  const tagline = String(item.tagline ?? "").trim();
  const slugText = String(slug).toLowerCase();

  return {
    schemaVersion: 1,
    id: `${GETDESIGN_RECORD_PREFIX}${slugText}`,
    shortId: null,
    type: "design-md",
    name: title,
    website: String(item.website ?? "").trim(),
    tags,
    source: {
      catalog: GETDESIGN_SOURCE_ID,
      styleId: slugText,
      pageUrl: designPageUrl(slugText),
      fetchedAt,
      lastmod: null,
      keywords: [category, ...tags].filter(Boolean),
    },
    overview: {
      theme: inferThemeFromTokens(tokens),
      industry: category,
      northStar: summary,
      description: tagline || summary,
    },
    colors,
    surfaces,
    typography,
    typeScale,
    spacing: {
      radius,
      elementGap: null,
      sectionGap: spacingScale.section ?? null,
      cardPadding: null,
      pageMaxWidth: null,
      scale: spacingScale,
    },
    layout: "",
    elevation: [],
    elevationPhilosophy: null,
    gradients: [],
    components,
    dos: [],
    donts: [],
    imagery: "",
    similar: [],
    analysis: {
      sections,
      captureNote: String(pageNote.captureNote ?? "").trim() || null,
    },
    media: {
      screenshot: screenshots[0] ?? null,
      thumbnail: cdnUrl(item.thumb),
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: cdnUrl(item.favicon),
    },
    template: {
      screenshots,
      addedAt: item.addedAt ?? null,
      priority: item.priority ?? null,
      highDemand: item.highDemand ?? null,
      tokenCounts: {
        colors: tokens.colorCount ?? null,
        typeStyles: tokens.typeStyleCount ?? null,
      },
      tokensSource: tokens.source ?? null,
    },
  };
}

export function extractDesignPage(html, { slug, pageUrl, fetchedAt }) {
  const router = parseTsr(html);
  const data = findDesignMatch(router, slug);
  if (!data) throw new ExtractionError(`Design data for "${slug}" not found in page`);
  const record = normalizeDesignRecord({ slug, data, fetchedAt });
  record.source.pageUrl = pageUrl ?? record.source.pageUrl;
  return { record, markdown: null };
}

export const getdesignAdapter = {
  id: GETDESIGN_SOURCE_ID,
  name: "getdesign.md",
  sourceUrl: GETDESIGN_INDEX_URL,
  siteUrl: GETDESIGN_SOURCE_URL,
  indexLabel: "design registry",
  itemNoun: "designs",
  robotsUrl: `${GETDESIGN_SOURCE_URL}/robots.txt`,
  rateLimitMs: 150,
  urlHint: "https://getdesign.md/design-md/<slug>",
  parseUrl: parseDesignUrl,
  pageUrl: designPageUrl,
  async discover({ fetchImpl, requestOptions }) {
    const pause = requestOptions?.sleepImpl ?? sleep;
    const targets = [];
    const seen = new Set();
    const maxPages = 500;
    for (let page = 1; page <= maxPages; page += 1) {
      const url = page === 1 ? GETDESIGN_INDEX_URL : `${GETDESIGN_INDEX_URL}?page=${page}`;
      if (page > 1) await pause(getdesignAdapter.rateLimitMs);
      const response = await fetchWithRetry(url, {
        fetchImpl,
        ...requestOptions,
        retries: 2,
      });
      const html = await response.text();
      const { slugs, hasNext } = parseIndexPage(html, page);
      if (slugs.length === 0) {
        if (page === 1) throw new ExtractionError("Design registry page returned no entries");
        break;
      }
      for (const slug of slugs) {
        if (seen.has(slug)) continue;
        seen.add(slug);
        targets.push({
          id: `${GETDESIGN_RECORD_PREFIX}${slug}`,
          slug,
          url: designPageUrl(slug),
          pageUrl: designPageUrl(slug),
          lastmod: null,
        });
      }
      if (!hasNext) break;
    }
    return targets;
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
      fetchedAt,
    });
  },
};
