import { CliError } from "./errors.js";
import { loadStyleIndex } from "./store.js";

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

export async function resolveStyle(home, source, input) {
  const raw = String(input ?? "").trim();
  if (!raw) {
    throw new CliError("usage_error", "Missing style ID.", {
      exitCode: 2,
      hint: "Run `ds-scout search <query>` to find style IDs.",
    });
  }

  let idPart = raw;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    const fromUrl = parseStyleUrl(raw);
    if (fromUrl === null) {
      throw new CliError("invalid_id", `Not a Refero style URL: "${raw}".`, {
        exitCode: 2,
        hint: "Use the full UUID, a unique prefix of at least 4 characters, or https://styles.refero.design/style/<uuid>.",
      });
    }
    idPart = fromUrl;
  }

  const normalized = idPart.trim().toLowerCase();
  if (!normalized) {
    throw new CliError("invalid_id", "Style ID is empty.", {
      exitCode: 2,
      hint: "Use the full UUID, a unique prefix of at least 4 characters, or a style page URL.",
    });
  }

  const styles = await loadStyleIndex(home, source);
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
      hint: "Use the full UUID, a unique prefix of at least 4 characters, or a style page URL.",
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
      hint: `Matches: ${examples}. Use a longer prefix or the full UUID.`,
    });
  }

  throw new CliError("style_not_found", `No style matches "${raw}".`, {
    exitCode: 1,
    hint: "Run `ds-scout search <query>` to find styles, or check the full UUID.",
  });
}
