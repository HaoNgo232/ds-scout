export const SOURCE_ID = "refero-styles";
export const SOURCE_URL = "https://styles.refero.design";
export const SITEMAP_URL = "https://styles.refero.design/sitemaps/styles.xml";
export const STYLE_URL_PREFIX = "https://styles.refero.design/style/";

export const DESIGNDOTMD_SOURCE_ID = "designdotmd";
export const DESIGNDOTMD_SOURCE_URL = "https://designdotmd.directory";
export const DESIGNDOTMD_API_URL = "https://designdotmd.directory/api/designs";
export const DESIGNDOTMD_DESIGN_URL_PREFIX = "https://designdotmd.directory/d/";

export const SOURCES = [
  {
    id: SOURCE_ID,
    name: "Refero Styles",
    kind: "style",
    sourceUrl: SITEMAP_URL,
  },
  {
    id: DESIGNDOTMD_SOURCE_ID,
    name: "designdotmd.directory",
    kind: "design-md",
    sourceUrl: DESIGNDOTMD_API_URL,
    siteUrl: DESIGNDOTMD_SOURCE_URL,
  },
];

export const DEFAULT_SOURCE = SOURCE_ID;

export function getSourceInfo(id) {
  return SOURCES.find((source) => source.id === id) ?? null;
}
