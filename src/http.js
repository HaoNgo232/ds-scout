import { USER_AGENT } from "./util.js";

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export class HttpError extends Error {
  constructor(message, { status, url } = {}) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryAfterMs(response) {
  const header = response?.headers?.get?.("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return null;
}

export async function fetchWithRetry(
  url,
  {
    fetchImpl = fetch,
    headers = {},
    timeoutMs = 20000,
    retries = 2,
    baseDelayMs = 500,
    maxDelayMs = 4000,
    sleepImpl = sleep,
  } = {},
) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { "user-agent": USER_AGENT, ...headers },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response;

      const message = `HTTP ${response.status} ${response.statusText || ""}`.trim();
      lastError = new HttpError(message, { status: response.status, url });
      if (!RETRYABLE_STATUS.has(response.status) || attempt === retries) throw lastError;
      const serverDelay = retryAfterMs(response);
      const delay = serverDelay ?? Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      await sleepImpl(delay);
    } catch (error) {
      if (error instanceof HttpError && !RETRYABLE_STATUS.has(error.status)) throw error;
      lastError = error;
      if (attempt === retries) break;
      await sleepImpl(Math.min(maxDelayMs, baseDelayMs * 2 ** attempt));
    }
  }
  throw lastError ?? new Error(`Request failed: ${url}`);
}
