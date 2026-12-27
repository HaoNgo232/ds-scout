import { referoAdapter } from "./extract/refero-styles.js";
import { designdotmdAdapter } from "./extract/designdotmd.js";

const ADAPTERS = new Map([
  [referoAdapter.id, referoAdapter],
  [designdotmdAdapter.id, designdotmdAdapter],
]);

export function adapterFor(source) {
  return ADAPTERS.get(source) ?? null;
}
