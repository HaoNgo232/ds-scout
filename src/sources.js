export const SOURCE_ID = "refero-styles";
export const SOURCE_URL = "https://styles.refero.design";
export const SITEMAP_URL = "https://styles.refero.design/sitemaps/styles.xml";
export const STYLE_URL_PREFIX = "https://styles.refero.design/style/";

export const SOURCES = [
  {
    id: SOURCE_ID,
    name: "Refero Styles",
    kind: "style",
    sourceUrl: SITEMAP_URL,
  },
];

export const DEFAULT_SOURCE = SOURCE_ID;

export function getSourceInfo(id) {
  return SOURCES.find((source) => source.id === id) ?? null;
}
