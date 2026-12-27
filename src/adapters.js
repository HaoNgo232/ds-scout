import { referoAdapter } from "./extract/refero-styles.js";

const ADAPTERS = new Map([[referoAdapter.id, referoAdapter]]);

export function adapterFor(source) {
  return ADAPTERS.get(source) ?? null;
}
