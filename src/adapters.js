import { referoAdapter } from "./extract/refero-styles.js";
import { designdotmdAdapter } from "./extract/designdotmd.js";
import { getdesignAdapter } from "./extract/getdesign.js";
import { motionsitesAdapter } from "./extract/motionsites.js";

const ADAPTERS = new Map([
  [referoAdapter.id, referoAdapter],
  [designdotmdAdapter.id, designdotmdAdapter],
  [getdesignAdapter.id, getdesignAdapter],
  [motionsitesAdapter.id, motionsitesAdapter],
]);

export function adapterFor(source) {
  return ADAPTERS.get(source) ?? null;
}
