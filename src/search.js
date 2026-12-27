function normalizeText(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function stemToken(token) {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us")) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(text) {
  const tokens = [];
  for (const part of normalizeText(text).split(/[^a-z0-9]+/)) {
    if (!part || part.length < 2) continue;
    tokens.push(stemToken(part));
  }
  return tokens;
}

function phraseOf(text) {
  return tokenize(text).join(" ");
}

function addField(fields, weight, text) {
  if (!text) return;
  const tokens = tokenize(text);
  if (tokens.length === 0) return;
  fields.push({ weight, tokens });
}

function fieldsFor(data) {
  const fields = [];
  const overview = data.overview ?? {};
  const keywords = data.keywords ?? data.source?.keywords ?? data.tags ?? [];
  addField(fields, 12, data.name);
  addField(fields, 5, data.website);
  addField(fields, 4, overview.theme);
  addField(fields, 6, overview.industry);
  addField(fields, 4, overview.northStar);
  addField(fields, 3, overview.description);
  addField(fields, 4, (Array.isArray(keywords) ? keywords : []).join(" "));

  for (const color of data.colors ?? []) {
    if (typeof color === "string") {
      addField(fields, 2, color);
      continue;
    }
    addField(fields, 3, color.name);
    addField(fields, 2, color.hex);
    addField(fields, 1.5, color.role);
    addField(fields, 1, color.group);
  }
  for (const font of data.typography ?? []) {
    addField(fields, 4, font.family);
    addField(fields, 2, font.substitute);
    addField(fields, 1.5, font.role);
  }
  for (const step of data.typeScale ?? []) {
    addField(fields, 1.5, step.role);
  }
  for (const component of data.components ?? []) {
    addField(fields, 3, component.name);
    addField(fields, 2, component.role);
    addField(fields, 1.5, component.description);
  }
  addField(fields, 2, (data.dos ?? []).join(" "));
  addField(fields, 2, (data.donts ?? []).join(" "));
  addField(fields, 2, data.layout);
  addField(fields, 2, data.imagery);
  for (const surface of data.surfaces ?? []) {
    addField(fields, 2, surface.name);
    addField(fields, 1, surface.purpose);
  }
  for (const elevation of data.elevation ?? []) {
    addField(fields, 1.5, elevation.style);
    addField(fields, 1.5, elevation.element);
  }
  addField(fields, 1.5, data.elevationPhilosophy);
  for (const gradient of data.gradients ?? []) {
    addField(fields, 1.5, gradient.type);
    addField(fields, 1, gradient.value);
  }
  for (const similar of data.similar ?? []) {
    addField(fields, 3, similar.business);
    addField(fields, 1, similar.why);
  }
  if (data.typeScaleMeta?.name) addField(fields, 1, data.typeScaleMeta.name);
  const template = data.template ?? {};
  addField(fields, 4, template.kind);
  addField(fields, 5, template.category);
  addField(fields, 4, template.subject);
  addField(fields, 3, (Array.isArray(template.tags) ? template.tags : []).join(" "));
  const analysis = data.analysis ?? {};
  for (const section of Array.isArray(analysis.sections) ? analysis.sections : []) {
    addField(fields, 2, section.heading);
    addField(fields, 2, section.body);
  }
  addField(fields, 1.5, analysis.captureNote);
  return fields;
}

export function buildSearchIndex(data) {
  const weights = Object.create(null);
  for (const field of fieldsFor(data)) {
    const counts = new Map();
    for (const token of field.tokens) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
    for (const [token, count] of counts) {
      const contribution = field.weight * (1 + Math.min(count - 1, 3) * 0.2);
      weights[token] = (weights[token] ?? 0) + contribution;
    }
  }
  const terms = {};
  for (const token of Object.keys(weights).sort()) {
    terms[token] = Math.round(weights[token] * 1000) / 1000;
  }
  return {
    terms,
    namePhrase: phraseOf(data.name),
    hostLabel: hostLabel(data.website),
  };
}

function hostLabel(website) {
  try {
    const host = new URL(website).hostname.toLowerCase().replace(/^www\./, "");
    return host.split(".")[0] ?? "";
  } catch {
    return "";
  }
}

function scoreEntry(entry, index, queryTokens, normQuery) {
  let base = 0;
  let matched = 0;
  const terms = index.terms ?? {};
  for (const token of queryTokens) {
    const weight = terms[token];
    if (typeof weight === "number" && weight > 0) {
      base += weight;
      matched += 1;
    }
  }
  if (matched === 0) return 0;

  const coverage = matched / queryTokens.length;
  let score = base * (0.35 + 0.65 * coverage) + (coverage === 1 ? 12 : 0);

  const normName = index.namePhrase ?? phraseOf(entry.name);
  if (normName) {
    if (normQuery === normName) score += 1000;
    else if (normName.length >= 3 && ` ${normQuery} `.includes(` ${normName} `)) score += 300;
  }
  const label = index.hostLabel ?? hostLabel(entry.website);
  if (label) {
    if (normQuery === label) score += 800;
    else if (label.length >= 3 && ` ${normQuery} `.includes(` ${label} `)) score += 250;
  }
  return score;
}

function resultFor(entry) {
  const overview = entry.overview ?? {};
  const colors = Array.isArray(entry.colors)
    ? entry.colors.slice(0, 6).map((color) => (typeof color === "string" ? color : color.hex))
    : [];
  const fonts = [];
  if (Array.isArray(entry.fonts)) {
    for (const font of entry.fonts) if (font && !fonts.includes(font)) fonts.push(font);
  } else {
    for (const font of entry.typography ?? []) {
      if (font.family && !fonts.includes(font.family)) fonts.push(font.family);
    }
  }
  return {
    id: entry.shortId,
    name: entry.name,
    source: entry.source ?? null,
    type: entry.type ?? "style",
    website: entry.website,
    theme: overview.theme,
    industry: overview.industry,
    summary: entry.summary ?? "",
    colors,
    fonts,
    video: Boolean(entry.video),
  };
}

export const VALID_INDUSTRIES = [
  "agency",
  "ai",
  "crypto",
  "design",
  "devtools",
  "ecommerce",
  "fintech",
  "media",
  "other",
  "productivity",
  "saas",
];

function zeroResultHint(allEntries, { theme, industry, video }) {
  if (allEntries.length === 0) {
    return "Catalog is empty. Run `ds-scout sync` to populate it.";
  }
  const wanted = typeof industry === "string" ? industry.trim() : "";
  if (wanted) {
    const normalized = wanted.toLowerCase();
    const known = allEntries.some(
      (entry) => String(entry.overview?.industry ?? "").trim().toLowerCase() === normalized,
    );
    if (!known) {
      return `No styles have industry "${wanted}". Valid industries: ${VALID_INDUSTRIES.join(", ")}.`;
    }
  }
  const filters = [];
  if (theme) filters.push(`--theme ${theme}`);
  if (wanted) filters.push(`--industry ${wanted}`);
  if (video) filters.push("--video");
  if (filters.length > 0) {
    return `No styles matched with ${filters.join(", ")}. Try relaxing the filters.`;
  }
  return "No styles matched the query. Try broader or different terms.";
}

export function searchCatalog(entries, { query = "", theme, industry, video = false, limit = 6 } = {}) {
  const trimmedQuery = String(query ?? "").trim();
  const queryTokens = [...new Set(tokenize(trimmedQuery))];
  const normQuery = queryTokens.join(" ");
  const normalizedIndustry = typeof industry === "string" ? industry.trim().toLowerCase() : "";
  const allEntries = Array.isArray(entries) ? entries : [];

  const filtered = allEntries.filter((entry) => {
    const overview = entry.overview ?? {};
    if (theme && overview.theme !== theme) return false;
    if (normalizedIndustry && String(overview.industry ?? "").trim().toLowerCase() !== normalizedIndustry) {
      return false;
    }
    if (video && !entry.video) return false;
    return true;
  });

  if (queryTokens.length === 0) {
    const sorted = [...filtered].sort(
      (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id),
    );
    const results = sorted.slice(0, limit).map((entry) => resultFor(entry));
    const response = { query: trimmedQuery, total: sorted.length, returned: results.length, results };
    if (sorted.length === 0) {
      response.hint = zeroResultHint(allEntries, { theme, industry, video });
    }
    return response;
  }

  const scored = [];
  for (const entry of filtered) {
    const index = entry.search?.terms ? entry.search : buildSearchIndex(entry);
    const score = scoreEntry(entry, index, queryTokens, normQuery);
    if (score > 0) scored.push({ entry, score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.name.localeCompare(b.entry.name, "en", { sensitivity: "base" }) ||
      a.entry.id.localeCompare(b.entry.id),
  );
  const results = scored.slice(0, limit).map(({ entry }) => resultFor(entry));
  const response = { query: trimmedQuery, total: scored.length, returned: results.length, results };
  if (scored.length === 0) {
    response.hint = zeroResultHint(allEntries, { theme, industry, video });
  }
  return response;
}
