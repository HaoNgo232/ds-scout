import { decodeHtmlEntities } from "../util.js";
import { fetchWithRetry } from "../http.js";
import { ExtractionError } from "./errors.js";
import {
  SITEMAP_URL,
  SOURCE_ID,
  SOURCE_URL,
  STYLE_URL_PREFIX,
} from "../sources.js";

export { ExtractionError, SITEMAP_URL, SOURCE_ID, SOURCE_URL, STYLE_URL_PREFIX };
export const STYLE_PATH_PREFIX = "/style/";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function stylePageUrl(id) {
  return `${STYLE_URL_PREFIX}${id}`;
}

export function parseStyleUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!["https:", "http:"].includes(url.protocol)) return null;
  if (url.hostname.toLowerCase() !== "styles.refero.design") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2 || parts[0] !== "style") return null;
  return decodeURIComponent(parts[1]);
}

function parseBalancedJsonAt(text, start) {
  if (text[start] !== "{") throw new ExtractionError("Expected a JSON object");
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(start, index + 1));
    }
  }
  throw new ExtractionError("Unterminated JSON object in page payload");
}

export function extractFlight(html) {
  const chunkRe = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
  const parts = [];
  let match;
  while ((match = chunkRe.exec(html))) {
    try {
      parts.push(JSON.parse(match[1]));
    } catch {
      // Ignore a malformed chunk and keep assembling the rest of the stream.
    }
  }
  return parts.join("");
}

function findProps(flight, id) {
  const marker = /{"styleId":"([0-9a-fA-F-]{36})","result":/g;
  let match;
  let first = null;
  while ((match = marker.exec(flight))) {
    const candidateId = match[1].toLowerCase();
    if (!first) first = { index: match.index, id: candidateId };
    if (id && candidateId === String(id).toLowerCase()) {
      return { index: match.index, id: candidateId };
    }
  }
  return first;
}

function findSummary(flight) {
  const marker = '{"siteName":';
  let from = 0;
  while (true) {
    const index = flight.indexOf(marker, from);
    if (index < 0) return null;
    try {
      const candidate = parseBalancedJsonAt(flight, index);
      if (
        typeof candidate.siteName === "string" &&
        typeof candidate.description === "string" &&
        typeof candidate.northStar === "string" &&
        "screenshotUrl" in candidate &&
        "url" in candidate &&
        !("thumbnailUrl" in candidate)
      ) {
        return candidate;
      }
    } catch {
      // Try the next candidate.
    }
    from = index + marker.length;
  }
}

function findKeywords(flight) {
  const marker = '{"@context":"https://schema.org"';
  const index = flight.indexOf(marker);
  if (index < 0) return [];
  try {
    const doc = parseBalancedJsonAt(flight, index);
    const graph = Array.isArray(doc["@graph"]) ? doc["@graph"] : [doc];
    for (const node of graph) {
      if (node && Array.isArray(node.keywords)) {
        return [...new Set(node.keywords.filter((keyword) => typeof keyword === "string" && keyword.trim()))];
      }
    }
  } catch {
    // Keywords are optional metadata.
  }
  return [];
}

export function extractMarkdown(html) {
  const preRe = /<pre[^>]*>\s*<code[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/g;
  const candidates = [];
  let match;
  while ((match = preRe.exec(html))) {
    candidates.push(decodeHtmlEntities(match[1]));
  }
  if (candidates.length === 0) return null;
  const preferred = candidates.find(
    (text) => /^#\s/.test(text) && /Style Reference/i.test(text.slice(0, 200)),
  );
  if (preferred) return preferred;
  return candidates.reduce((longest, text) => (text.length > longest.length ? text : longest), "");
}

function asString(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "string" ? value : String(value);
}

function asOptionalString(value) {
  const text = asString(value).trim();
  return text ? text : null;
}

function scalar(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const parts = value.map((item) => asString(item).trim()).filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "string") return value.trim() ? value : null;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function normalizeColors(input) {
  const output = [];
  for (const color of Array.isArray(input) ? input : []) {
    if (!color || typeof color !== "object") continue;
    const hex = asString(color.hex ?? color.value).trim().toLowerCase();
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(hex)) continue;
    output.push({
      hex,
      name: asString(color.name),
      role: asString(color.role),
      group: asString(color.group) || "other",
    });
  }
  return output;
}

function normalizeSurfaces(input) {
  const output = [];
  for (const [index, surface] of (Array.isArray(input) ? input : []).entries()) {
    if (!surface || typeof surface !== "object") continue;
    const hex = asString(surface.hex ?? surface.value).trim().toLowerCase();
    if (!/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(hex)) continue;
    const level = Number(surface.level);
    output.push({
      hex,
      name: asString(surface.name),
      level: Number.isFinite(level) ? level : index + 1,
      purpose: asString(surface.purpose),
    });
  }
  return output;
}

function normalizeTypography(input) {
  const output = [];
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== "object") continue;
    const family = asString(item.family).trim();
    if (!family) continue;
    output.push({
      family,
      weights: scalar(item.weight ?? item.weights),
      sizes: scalar(item.sizes),
      lineHeight: scalar(item.lineHeight),
      tracking: scalar(item.letterSpacing ?? item.tracking),
      substitute: asOptionalString(item.substitute),
      role: asOptionalString(item.role),
      features: scalar(item.fontFeatureSettings ?? item.features),
    });
  }
  return output;
}

function normalizeTypeScale(input) {
  const output = [];
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== "object") continue;
    const size = Number(item.size);
    if (!Number.isFinite(size)) continue;
    output.push({
      role: asString(item.role),
      size,
      lineHeight: item.lineHeight ?? null,
      letterSpacing: item.letterSpacing ?? null,
    });
  }
  return output;
}

// Anything above 10,000px is extraction noise (for example 16777200px), not a radius.
const MAX_RADIUS_PX = 10000;

function isUsableRadius(value) {
  if (typeof value !== "string") return true;
  const match = value.trim().match(/^(\d+(?:\.\d+)?)px$/i);
  if (!match) return true;
  return Number(match[1]) <= MAX_RADIUS_PX;
}

function normalizeSpacing(input) {
  const spacing = input && typeof input === "object" ? input : {};
  const radius = {};
  if (spacing.radius && typeof spacing.radius === "object" && !Array.isArray(spacing.radius)) {
    for (const [key, value] of Object.entries(spacing.radius)) {
      if (isUsableRadius(value)) radius[key] = value;
    }
  }
  return {
    radius,
    elementGap: scalar(spacing.elementGap),
    sectionGap: scalar(spacing.sectionGap),
    cardPadding: scalar(spacing.cardPadding),
    pageMaxWidth: scalar(spacing.pageMaxWidth ?? spacing.maxWidth),
  };
}

function normalizeElevation(input) {
  const output = [];
  for (const item of Array.isArray(input) ? input : []) {
    if (typeof item === "string") {
      output.push({ style: item, element: null });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const style = asOptionalString(item.style ?? item.shadow ?? item.value);
    const element = asOptionalString(item.element ?? item.name);
    if (!style && !element) continue;
    output.push({ style, element });
  }
  return output;
}

function normalizeGradients(dsGradients, rawGradients) {
  const source =
    Array.isArray(dsGradients) && dsGradients.length > 0
      ? dsGradients
      : Array.isArray(rawGradients)
        ? rawGradients
        : [];
  const output = [];
  for (const item of source) {
    if (typeof item === "string") {
      if (item.trim()) output.push({ type: null, value: item, colors: [] });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const value = asOptionalString(item.value ?? item.css ?? item.gradient);
    if (!value) continue;
    const colors = [];
    for (const color of Array.isArray(item.colors) ? item.colors : []) {
      const text = asString(color);
      if (text && !colors.includes(text)) colors.push(text);
    }
    const entry = {
      type: asOptionalString(item.type),
      value,
      colors,
    };
    output.push(entry);
  }
  return output;
}

function normalizeComponents(input) {
  const output = [];
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== "object") continue;
    const name = asString(item.name).trim();
    const role = asString(item.role);
    const description = asString(item.description);
    if (!name && !description) continue;
    output.push({ name, role, description });
  }
  return output;
}

function normalizeSimilar(input) {
  const output = [];
  for (const item of Array.isArray(input) ? input : []) {
    if (typeof item === "string") {
      if (item.trim()) output.push({ business: item.trim(), why: "" });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const business = asString(item.business ?? item.name).trim();
    const why = asString(item.why ?? item.reason);
    if (!business && !why) continue;
    output.push({ business, why });
  }
  return output;
}

function parseHexColor(value) {
  const text = asString(value).trim();
  const short = text.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  const full = short
    ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
    : text;
  const match = full.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!match) return null;
  return {
    r: parseInt(match[1], 16),
    g: parseInt(match[2], 16),
    b: parseInt(match[3], 16),
  };
}

function relativeLuminance({ r, g, b }) {
  const channel = (value) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

// Source pages occasionally report theme "mixed" or omit it; map those to the
// light/dark contract using the canvas surface luminance.
function inferThemeFromDesignSystem(designSystem) {
  const surfaces = Array.isArray(designSystem?.surfaces) ? designSystem.surfaces : [];
  const withHex = surfaces.filter((surface) => parseHexColor(asString(surface?.hex)));
  let chosen = null;
  const leveled = withHex.filter(
    (surface) =>
      surface.level !== null &&
      surface.level !== undefined &&
      Number.isFinite(Number(surface.level)),
  );
  if (leveled.length > 0) {
    chosen = [...leveled].sort((a, b) => Number(a.level) - Number(b.level))[0];
  }
  if (!chosen) {
    chosen =
      withHex.find((surface) =>
        /(page|canvas|background|body)/i.test(
          `${asString(surface.name)} ${asString(surface.purpose)}`,
        ),
      ) ?? withHex[0];
  }
  if (!chosen) {
    const colors = Array.isArray(designSystem?.colors) ? designSystem.colors : [];
    chosen = colors.find(
      (color) =>
        parseHexColor(asString(color?.hex)) &&
        /(page|canvas|background|surface)/i.test(
          `${asString(color.name)} ${asString(color.role)}`,
        ),
    );
  }
  if (!chosen) return null;
  const rgb = parseHexColor(asString(chosen.hex));
  if (!rgb) return null;
  return relativeLuminance(rgb) >= 0.5 ? "light" : "dark";
}

export function normalizeStyleRecord({
  id,
  props,
  result,
  summary,
  keywords,
  fetchedAt,
  lastmod,
  pageUrl,
}) {
  const designSystem =
    result?.designSystem && typeof result.designSystem === "object" ? result.designSystem : {};
  const raw = result?.raw && typeof result.raw === "object" ? result.raw : {};
  const meta = result?.meta && typeof result.meta === "object" ? result.meta : {};
  const screenshot = result?.screenshot && typeof result.screenshot === "object" ? result.screenshot : {};
  const header = summary && typeof summary === "object" ? summary : {};
  const normalizedId = asString(id ?? props?.styleId).toLowerCase();

  const sourceTheme = asString(designSystem.theme).toLowerCase();
  const theme =
    sourceTheme === "dark" || sourceTheme === "light"
      ? sourceTheme
      : inferThemeFromDesignSystem(designSystem);
  const name = asString(header.siteName || meta.siteName).trim();
  const website = asString(header.url || meta.url).trim();

  const media = {
    screenshot:
      asOptionalString(props?.screenshotUrl) ??
      asOptionalString(screenshot.url) ??
      asOptionalString(header.screenshotUrl),
    thumbnail: asOptionalString(screenshot.thumbnail),
    previewVideo:
      asOptionalString(props?.previewVideoUrl) ?? asOptionalString(header.previewVideoUrl),
    previewVideoPoster:
      asOptionalString(props?.previewVideoPosterUrl) ??
      asOptionalString(header.previewVideoPosterUrl),
    detailPreviewVideo:
      asOptionalString(props?.previewVideoDetailUrl) ??
      asOptionalString(header.previewVideoDetailUrl),
    detailPreviewVideoPoster:
      asOptionalString(props?.previewVideoDetailPosterUrl) ??
      asOptionalString(header.previewVideoDetailPosterUrl),
    icon: asOptionalString(header.iconUrl),
  };

  const scaleRaw = raw.typography?.scale;
  let typeScaleMeta = null;
  if (scaleRaw && typeof scaleRaw === "object") {
    const base = Number(scaleRaw.base);
    const ratio = Number(scaleRaw.ratio);
    typeScaleMeta = {
      base: Number.isFinite(base) ? base : null,
      ratio: Number.isFinite(ratio) ? ratio : null,
      name: asOptionalString(scaleRaw.name),
    };
    if (typeScaleMeta.base === null && typeScaleMeta.ratio === null) typeScaleMeta = null;
  }

  const record = {
    schemaVersion: 1,
    id: normalizedId,
    shortId: null,
    type: "style",
    name,
    website,
    source: {
      catalog: SOURCE_ID,
      styleId: normalizedId,
      pageUrl: pageUrl || stylePageUrl(normalizedId),
      fetchedAt,
      lastmod: lastmod ?? null,
      keywords: Array.isArray(keywords) ? keywords : [],
    },
    overview: {
      theme,
      industry: asString(designSystem.industry).trim(),
      northStar: asString(designSystem.northStar || header.northStar).trim(),
      description: asString(designSystem.description || header.description).trim(),
    },
    colors: normalizeColors(designSystem.colors),
    surfaces: normalizeSurfaces(designSystem.surfaces),
    typography: normalizeTypography(designSystem.typography),
    typeScale: normalizeTypeScale(designSystem.typeScale),
    ...(typeScaleMeta ? { typeScaleMeta } : {}),
    spacing: normalizeSpacing(designSystem.spacing),
    layout: asString(designSystem.layout).trim(),
    elevation: normalizeElevation(designSystem.elevation),
    elevationPhilosophy: asOptionalString(designSystem.elevationPhilosophy),
    gradients: normalizeGradients(designSystem.gradients, raw.gradients),
    components: normalizeComponents(designSystem.components),
    dos: (Array.isArray(designSystem.dos) ? designSystem.dos : []).map(asString).filter(Boolean),
    donts: (Array.isArray(designSystem.donts) ? designSystem.donts : []).map(asString).filter(Boolean),
    imagery: asString(designSystem.imagery).trim(),
    similar: normalizeSimilar(designSystem.similar),
    media,
  };
  return record;
}

export function validateRecord(record) {
  const problems = [];
  if (!record || typeof record !== "object") return ["record is not an object"];
  if (!UUID_RE.test(asString(record.id))) problems.push("id is not a UUID");
  if (!asString(record.name).trim()) problems.push("name is missing");
  if (!["light", "dark"].includes(record.overview?.theme)) problems.push("theme is missing or invalid");
  if (!Array.isArray(record.colors) || record.colors.length === 0) problems.push("no usable colors");
  const usable =
    (record.typography?.length ?? 0) +
    (record.typeScale?.length ?? 0) +
    (record.components?.length ?? 0);
  if (usable === 0) problems.push("no usable typography, type scale, or components");
  return problems;
}

export function extractStylePage(
  html,
  { id, pageUrl, lastmod = null, fetchedAt = new Date().toISOString() } = {},
) {
  if (typeof html !== "string" || html.length === 0) {
    throw new ExtractionError("Page HTML is empty");
  }
  const flight = extractFlight(html);
  if (!flight) throw new ExtractionError("No RSC payload found in page HTML");

  const propsLocation = findProps(flight, id);
  if (!propsLocation) throw new ExtractionError("Style result payload not found in page HTML");

  let props;
  try {
    props = parseBalancedJsonAt(flight, propsLocation.index);
  } catch (error) {
    throw new ExtractionError(`Could not parse style result payload: ${error.message}`);
  }
  const result = props?.result;
  if (!result || typeof result !== "object") {
    throw new ExtractionError("Style result payload is missing result fields");
  }
  const requiredKeys = ["meta", "raw", "designSystem", "screenshot"];
  for (const key of requiredKeys) {
    if (!(key in result)) throw new ExtractionError(`Style result payload is missing ${key}`);
  }

  const styleId = asString(id ?? props.styleId ?? propsLocation.id).toLowerCase();
  const summary = findSummary(flight);
  const keywords = findKeywords(flight);
  const markdown = extractMarkdown(html);
  const record = normalizeStyleRecord({
    id: styleId,
    props,
    result,
    summary,
    keywords,
    fetchedAt,
    lastmod,
    pageUrl,
  });
  const problems = validateRecord(record);
  if (problems.length > 0) {
    throw new ExtractionError(`Extracted record is not usable: ${problems.join("; ")}`);
  }
  return { record, markdown };
}

export function parseStyleSitemap(xml) {
  if (typeof xml !== "string" || xml.length === 0) {
    throw new ExtractionError("Sitemap XML is empty");
  }
  const entries = [];
  const seen = new Set();
  const urlRe = /<url>([\s\S]*?)<\/url>/g;
  let match;
  while ((match = urlRe.exec(xml))) {
    const block = match[1];
    const loc = block.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1] ?? null;
    let parsed;
    try {
      parsed = new URL(loc);
    } catch {
      continue;
    }
    if (parsed.hostname !== "styles.refero.design") continue;
    if (!parsed.pathname.startsWith(STYLE_PATH_PREFIX)) continue;
    const id = decodeURIComponent(parsed.pathname.slice(STYLE_PATH_PREFIX.length)).replace(/\/$/, "");
    if (!UUID_RE.test(id)) continue;
    const normalizedId = id.toLowerCase();
    if (seen.has(normalizedId)) continue;
    seen.add(normalizedId);
    entries.push({
      id: normalizedId,
      url: `${STYLE_URL_PREFIX}${normalizedId}`,
      lastmod,
    });
  }
  if (entries.length === 0) {
    throw new ExtractionError("Sitemap contained no style URLs");
  }
  return entries;
}

export const referoAdapter = {
  id: SOURCE_ID,
  name: "Refero Styles",
  sourceUrl: SITEMAP_URL,
  siteUrl: SOURCE_URL,
  indexLabel: "style sitemap",
  itemNoun: "styles",
  robotsUrl: `${SOURCE_URL}/robots.txt`,
  rateLimitMs: 0,
  urlHint: "https://styles.refero.design/style/<uuid>",
  pageUrl: stylePageUrl,
  parseUrl: parseStyleUrl,
  async discover({ fetchImpl, requestOptions }) {
    const response = await fetchWithRetry(SITEMAP_URL, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    return parseStyleSitemap(await response.text());
  },
  async extract(target, { fetchImpl, requestOptions, fetchedAt }) {
    const response = await fetchWithRetry(target.url, {
      fetchImpl,
      ...requestOptions,
      retries: 2,
    });
    const html = await response.text();
    return extractStylePage(html, {
      id: target.id,
      pageUrl: target.url,
      lastmod: target.lastmod ?? null,
      fetchedAt,
    });
  },
};
