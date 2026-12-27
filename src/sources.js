export const SOURCE_ID = "refero-styles";
export const SOURCE_URL = "https://styles.refero.design";
export const SITEMAP_URL = "https://styles.refero.design/sitemaps/styles.xml";
export const STYLE_URL_PREFIX = "https://styles.refero.design/style/";

export const DESIGNDOTMD_SOURCE_ID = "designdotmd";
export const DESIGNDOTMD_SOURCE_URL = "https://designdotmd.directory";
export const DESIGNDOTMD_API_URL = "https://designdotmd.directory/api/designs";
export const DESIGNDOTMD_DESIGN_URL_PREFIX = "https://designdotmd.directory/d/";

export const GETDESIGN_SOURCE_ID = "getdesign";
export const GETDESIGN_SOURCE_URL = "https://getdesign.md";
export const GETDESIGN_INDEX_URL = "https://getdesign.md/design-md";
export const GETDESIGN_STYLE_URL_PREFIX = "https://getdesign.md/design-md/";

export const MOTIONSITES_SOURCE_ID = "motionsites";
export const MOTIONSITES_SITE_URL = "https://motionsites.ai";
export const MOTIONSITES_SOURCE_URL = "https://motionsites.ai/sitemap.xml";
export const MOTIONSITES_STYLE_URL_PREFIX = "https://motionsites.ai/design/";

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
  {
    id: GETDESIGN_SOURCE_ID,
    name: "getdesign.md",
    kind: "design-md",
    sourceUrl: GETDESIGN_INDEX_URL,
    siteUrl: GETDESIGN_SOURCE_URL,
  },
  {
    id: MOTIONSITES_SOURCE_ID,
    name: "motionsites.ai",
    kind: "motion",
    sourceUrl: MOTIONSITES_SOURCE_URL,
    siteUrl: MOTIONSITES_SITE_URL,
  },
];

export const DEFAULT_SOURCE = SOURCE_ID;

export function getSourceInfo(id) {
  return SOURCES.find((source) => source.id === id) ?? null;
}
