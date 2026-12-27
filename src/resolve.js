import { CliError } from "./errors.js";
import { loadStyleIndex } from "./store.js";
import { SOURCES, getSourceInfo } from "./sources.js";
import { adapterFor } from "./adapters.js";
export { parseStyleUrl } from "./extract/refero-styles.js";

function urlHintsFor(infos) {
  return infos
    .map((info) => adapterFor(info.id)?.urlHint)
    .filter(Boolean)
    .join(", ");
}

export async function resolveStyle(home, source, input) {
  const raw = String(input ?? "").trim();
  if (!raw) {
    throw new CliError("usage_error", "Missing style ID.", {
      exitCode: 2,
      hint: "Run `ds-scout search <query>` to find style IDs.",
    });
  }

  let scope = SOURCES;
  if (source && source !== "*") {
    const info = getSourceInfo(source);
    if (!info) {
      throw new CliError("usage_error", `Unsupported source "${source}".`, {
        exitCode: 2,
        hint: `Supported sources: ${SOURCES.map((item) => item.id).join(", ")}.`,
      });
    }
    scope = [info];
  }
  const urlHints = urlHintsFor(scope);

  let idPart = raw;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let fromUrl = null;
    for (const info of scope) {
      const parsed = adapterFor(info.id)?.parseUrl?.(raw);
      if (parsed) {
        fromUrl = parsed;
        break;
      }
    }
    if (fromUrl === null) {
      throw new CliError("invalid_id", `Not a supported source URL: "${raw}".`, {
        exitCode: 2,
        hint: `Use a full ID, a unique prefix of at least 4 characters, or a source URL: ${urlHints}.`,
      });
    }
    idPart = fromUrl;
  }

  const normalized = idPart.trim().toLowerCase();
  if (!normalized) {
    throw new CliError("invalid_id", "Style ID is empty.", {
      exitCode: 2,
      hint: "Use a full ID, a unique prefix of at least 4 characters, or a source URL.",
    });
  }

  const styles = [];
  for (const info of scope) {
    const entries = await loadStyleIndex(home, info.id);
    for (const entry of entries) styles.push({ id: entry.id, shortId: entry.shortId, source: info.id });
  }
  if (styles.length === 0) {
    throw new CliError("style_not_found", `Style "${raw}" is not in the local catalog.`, {
      exitCode: 1,
      hint: "The catalog is empty. Run `ds-scout sync` first.",
    });
  }

  const full = styles.find((style) => style.id.toLowerCase() === normalized);
  if (full) return full;

  if (normalized.length < 4) {
    throw new CliError("invalid_id", `Style ID prefix "${raw}" is too short.`, {
      exitCode: 2,
      hint: "Use the full ID, a unique prefix of at least 4 characters, or a source URL.",
    });
  }

  const compactInput = normalized.replace(/-/g, "");
  const matches = styles.filter(
    (style) =>
      style.id.toLowerCase().startsWith(normalized) ||
      style.id.toLowerCase().replace(/-/g, "").startsWith(compactInput),
  );

  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    const examples = matches
      .slice(0, 6)
      .map((style) => style.shortId ?? style.id.slice(0, 8))
      .join(", ");
    throw new CliError("ambiguous_id", `Style ID prefix "${raw}" matches ${matches.length} styles.`, {
      exitCode: 1,
      hint: `Matches: ${examples}. Use a longer prefix or the full ID.`,
    });
  }

  throw new CliError("style_not_found", `No style matches "${raw}".`, {
    exitCode: 1,
    hint: "Run `ds-scout search <query>` to find styles, or check the full ID.",
  });
}
