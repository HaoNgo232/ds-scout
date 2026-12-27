import { fetchWithRetry } from "../http.js";
import { themeFromHex } from "./color.js";
import { ExtractionError } from "./errors.js";
import {
  DESIGNDOTMD_API_URL,
  DESIGNDOTMD_DESIGN_URL_PREFIX,
  DESIGNDOTMD_SOURCE_ID,
  DESIGNDOTMD_SOURCE_URL,
} from "../sources.js";

export {
  DESIGNDOTMD_API_URL,
  DESIGNDOTMD_DESIGN_URL_PREFIX,
  DESIGNDOTMD_SOURCE_ID,
  DESIGNDOTMD_SOURCE_URL,
};
export const DESIGNDOTMD_RECORD_PREFIX = "ddm-";
export const DESIGNDOTMD_STYLE_PATH = "/d/";

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function designPageUrl(slug) {
  return `${DESIGNDOTMD_DESIGN_URL_PREFIX}${encodeURIComponent(slug)}`;
}

export function parseDesignUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  if (url.hostname.toLowerCase() !== "designdotmd.directory") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || parts[0] !== "d") return null;
  const slug = decodeURIComponent(parts[1]).toLowerCase();
  if (!slug) return null;
  return `${DESIGNDOTMD_RECORD_PREFIX}${slug}`;
}

function parseScalar(raw) {
  const text = raw.trim();
  if (text === "") return "";
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  if (text.startsWith("[") && text.endsWith("]")) {
    try {
      return JSON.parse(text);
    } catch {
      return text
        .slice(1, -1)
        .split(",")
        .map((part) => parseScalar(part))
        .filter((part) => part !== "");
    }
  }
  return text;
}

// Minimal YAML subset for DESIGN.md frontmatter: nested maps, scalars, inline
// arrays. Block lists and anchors are not part of the format.
function parseFrontmatterYaml(text) {
  const root = {};
  const stack = [{ indent: -1, value: root }];
  for (const rawLine of String(text).split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trimStart().startsWith("#")) continue;
    if (rawLine.includes("\t")) continue;
    const indent = rawLine.length - rawLine.trimStart().length;
    const line = rawLine.trim();
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim();
    if (!key || key === "__proto__") continue;
    const rest = line.slice(colon + 1).trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
    const parent = stack[stack.length - 1].value;
    if (rest === "") {
      const child = {};
      parent[key] = child;
      stack.push({ indent, value: child });
    } else {
      parent[key] = parseScalar(rest);
    }
  }
  return root;
}

export function splitDesignMarkdown(markdown) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) return { data: null, body: markdown };
  return { data: parseFrontmatterYaml(match[1]), body: markdown.slice(match[0].length) };
}

function parseMarkdownSections(body) {
  const sections = [];
  let current = null;
  let inFence = false;
  for (const line of String(body ?? "").split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      const heading = line.match(/^#{2,6}\s+(.+?)\s*#*\s*$/);
      if (heading) {
        current = { heading: heading[1].trim(), lines: [] };
        sections.push(current);
        continue;
      }
    }
    if (!current) continue;
    current.lines.push(line);
  }
  return sections.map((section) => ({
    heading: section.heading,
    body: section.lines.join("\n").trim(),
  }));
}

function toPx(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim();
  const rem = text.match(/^(-?\d+(?:\.\d+)?)rem$/i);
  if (rem) return Math.round(Number(rem[1]) * 16 * 100) / 100;
  const px = text.match(/^(-?\d+(?:\.\d+)?)px$/i);
  if (px) return Number(px[1]);
  return null;
}

function normalizeColors(colorsMap) {
  const output = [];
  for (const [role, value] of Object.entries(colorsMap && typeof colorsMap === "object" ? colorsMap : {})) {
    const hex = String(value ?? "").trim();
    if (!HEX_RE.test(hex)) continue;
    output.push({ hex: hex.toLowerCase(), name: role, role, group: "other" });
  }
  return output;
}

const SURFACE_ROLE_RE = /(neutral|background|canvas|surface|base|paper|bg)/i;
const FALLBACK_ROLE_RE = /(primary)/i;

function inferThemeFromColorMap(colorsMap) {
  const entries = Object.entries(colorsMap && typeof colorsMap === "object" ? colorsMap : {});
  const candidates = [
    ...entries.filter(([role]) => SURFACE_ROLE_RE.test(role)),
    ...entries.filter(([role]) => FALLBACK_ROLE_RE.test(role)),
  ];
  for (const [role, value] of candidates) {
    if (/on-|foreground|text|accent/i.test(role)) continue;
    const hex = String(value ?? "").trim();
    if (!HEX_RE.test(hex)) continue;
    const theme = themeFromHex(hex);
    if (theme) return theme;
  }
  return null;
}

function normalizeTypography(typographyMap) {
  const output = [];
  const typeScale = [];
  for (const [role, raw] of Object.entries(
    typographyMap && typeof typographyMap === "object" ? typographyMap : {},
  )) {
    if (!raw || typeof raw !== "object") continue;
    const family = String(raw.fontFamily ?? "").trim();
    if (!family) continue;
    const size = raw.fontSize ?? null;
    output.push({
      family,
      weights: raw.fontWeight !== undefined && raw.fontWeight !== null ? String(raw.fontWeight) : null,
      sizes: size !== null ? String(size) : null,
      lineHeight: raw.lineHeight !== undefined && raw.lineHeight !== null ? String(raw.lineHeight) : null,
      tracking: raw.letterSpacing !== undefined && raw.letterSpacing !== null ? String(raw.letterSpacing) : null,
      substitute: null,
      role,
      features: null,
    });
    const px = toPx(size);
    if (px !== null) {
      typeScale.push({
        role,
        size: px,
        lineHeight: raw.lineHeight ?? null,
        letterSpacing: raw.letterSpacing ?? null,
      });
    }
  }
  return { typography: output, typeScale };
}

function normalizeComponents(componentsMap) {
  const output = [];
  for (const [name, raw] of Object.entries(
    componentsMap && typeof componentsMap === "object" ? componentsMap : {},
  )) {
    if (!raw || typeof raw !== "object") continue;
    const description = Object.entries(raw)
      .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(" ") : value}`)
      .join("; ");
    output.push({ name, role: "", description });
  }
  return output;
}

function extractGuidelines(sections) {
  const dos = [];
  const donts = [];
  for (const section of sections) {
    if (!/do'?s?\s*(and|&)\s*don'?ts?|guidelines|rules/i.test(section.heading)) continue;
    for (const line of section.body.split(/\r?\n/)) {
      const bullet = line.match(/^\s*[-*]\s+(.+?)\s*$/);
      if (!bullet) continue;
      const text = bullet[1].replace(/\*\*/g, "").trim();
      if (/^do\b/i.test(text)) dos.push(text);
      else if (/^don'?t\b/i.test(text)) donts.push(text);
    }
  }
  return { dos, donts };
}

export function normalizeDesignRecord({
  slug,
  markdown,
  meta = {},
  fetchedAt,
}) {
  if (typeof markdown !== "string" || !markdown.trim()) {
    throw new ExtractionError("DESIGN.md is empty");
  }
  const { data, body } = splitDesignMarkdown(markdown);
  if (!data) throw new ExtractionError("DESIGN.md has no YAML frontmatter");

  const name = String(meta.name ?? data.name ?? "").trim();
  if (!name) throw new ExtractionError("DESIGN.md is missing a name");

  const colors = normalizeColors(data.colors);
  const { typography, typeScale } = normalizeTypography(data.typography);
  if (colors.length === 0 && typography.length === 0) {
    throw new ExtractionError("DESIGN.md has no usable colors or typography");
  }

  const sections = parseMarkdownSections(body);
  const overviewBody = sections.find((section) => /overview|summary/i.test(section.heading))?.body;
  const overviewText = overviewBody
    ? overviewBody.split(/\r?\n\s*\r?\n/)[0].replace(/\s+/g, " ").trim()
    : "";
  const description =
    overviewText || String(data.description ?? "").trim() || String(meta.tagline ?? "").trim();
  const { dos, donts } = extractGuidelines(sections);

  const radius = {};
  for (const [key, value] of Object.entries(data.rounded && typeof data.rounded === "object" ? data.rounded : {})) {
    radius[key] = String(value);
  }
  const spacingScale = {};
  for (const [key, value] of Object.entries(data.spacing && typeof data.spacing === "object" ? data.spacing : {})) {
    spacingScale[key] = String(value);
  }

  const tags = Array.isArray(meta.tags)
    ? meta.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const slugText = String(slug).toLowerCase();
  const id = `${DESIGNDOTMD_RECORD_PREFIX}${slugText}`;

  return {
    schemaVersion: 1,
    id,
    shortId: null,
    type: "design-md",
    name,
    website: designPageUrl(slugText),
    author: meta.author ? String(meta.author).trim() : null,
    tags,
    source: {
      catalog: DESIGNDOTMD_SOURCE_ID,
      styleId: slugText,
      pageUrl: designPageUrl(slugText),
      fetchedAt,
      lastmod: null,
      keywords: tags,
    },
    overview: {
      theme: inferThemeFromColorMap(data.colors),
      industry: "",
      northStar: String(meta.tagline ?? data.description ?? "").trim(),
      description,
    },
    colors,
    surfaces: [],
    typography,
    typeScale,
    spacing: {
      radius,
      elementGap: null,
      sectionGap: null,
      cardPadding: null,
      pageMaxWidth: null,
      scale: spacingScale,
    },
    layout: "",
    elevation: [],
    elevationPhilosophy: null,
    gradients: [],
    components: normalizeComponents(data.components),
    dos,
    donts,
    imagery: "",
    similar: [],
    analysis: {
      sections,
      captureNote: null,
    },
    media: {
      screenshot: null,
      thumbnail: null,
      previewVideo: null,
      previewVideoPoster: null,
      detailPreviewVideo: null,
      detailPreviewVideoPoster: null,
      icon: null,
    },
  };
}

export function extractDesignMarkdown(markdown, { target, fetchedAt }) {
  const record = normalizeDesignRecord({
    slug: target.slug,
    markdown,
    meta: target.meta,
    fetchedAt,
  });
  return { record, markdown };
}

export const designdotmdAdapter = {
  id: DESIGNDOTMD_SOURCE_ID,
  name: "designdotmd.directory",
  sourceUrl: DESIGNDOTMD_API_URL,
  siteUrl: DESIGNDOTMD_SOURCE_URL,
  indexLabel: "designs API",
  itemNoun: "designs",
  robotsUrl: null,
  rateLimitMs: 100,
  urlHint: "https://designdotmd.directory/d/<slug>",
  parseUrl: parseDesignUrl,
  pageUrl: designPageUrl,
  async discover({ fetchImpl, requestOptions }) {
    const response = await fetchWithRetry(DESIGNDOTMD_API_URL, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    const text = await response.text();
    let items;
    try {
      items = JSON.parse(text);
    } catch (error) {
      throw new ExtractionError(`Designs API did not return JSON: ${error.message}`);
    }
    if (!Array.isArray(items)) {
      throw new ExtractionError("Designs API response is not an array");
    }
    const targets = [];
    const seen = new Set();
    for (const item of items) {
      const slug = String(item?.id ?? "").trim().toLowerCase();
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      targets.push({
        id: `${DESIGNDOTMD_RECORD_PREFIX}${slug}`,
        slug,
        url: `${DESIGNDOTMD_API_URL}/${encodeURIComponent(slug)}.md`,
        pageUrl: designPageUrl(slug),
        lastmod: null,
        meta: {
          name: item.name,
          author: item.author,
          tags: Array.isArray(item.tags) ? item.tags : [],
          tagline: item.tagline,
        },
      });
    }
    if (targets.length === 0) {
      throw new ExtractionError("Designs API returned no designs");
    }
    return targets;
  },
  async extract(target, { fetchImpl, requestOptions, fetchedAt }) {
    const response = await fetchWithRetry(target.url, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    const markdown = await response.text();
    return extractDesignMarkdown(markdown, { target, fetchedAt });
  },
};
