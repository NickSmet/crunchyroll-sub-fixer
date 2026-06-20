// Patches the page's fetch and rewrites CR's playback/v3 response so its own
// player/selector receives full subtitle tracks (instead of the forced
// same-language one). Mirrors the reference extension's monkey-patch/fetch.js,
// which also returns a modified Response.

import { logPlayback } from "./diagnostics";
import { updateSession } from "./session";
import { INJECT_ALL_LANGUAGES } from "./config";
import { parsePlayback } from "./manifest";
import { fetchRawVersionManifest } from "./originalSource";
import { injectFullSubs } from "./inject";

function readHeader(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  name: string,
): string | null {
  const lname = name.toLowerCase();
  if (input instanceof Request) {
    const v = input.headers.get(name);
    if (v) return v;
  }
  const h = init?.headers;
  if (!h) return null;
  if (h instanceof Headers) return h.get(name);
  if (Array.isArray(h)) {
    const found = h.find(([k]) => k.toLowerCase() === lname);
    return found?.[1] ?? null;
  }
  for (const k of Object.keys(h)) {
    if (k.toLowerCase() === lname) return (h as Record<string, string>)[k] ?? null;
  }
  return null;
}

export function installInterceptor(): void {
  // unsafeWindow is the page's real window; patching the sandbox copy would not
  // intercept CR's own requests.
  const w = unsafeWindow as Window & typeof globalThis;
  const originalFetch = w.fetch;

  w.fetch = async function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const res = await originalFetch.apply(this, [input, init] as any);

    try {
      const url =
        input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);

      if (res.ok && url.includes("playback/v3")) {
        // Capture auth so we can replay playback/v3 for the original version.
        const m = url.match(/playback\/v3\/[^/]+\/([^/]+)\/([^/]+)\/play/);
        updateSession({
          auth: readHeader(input, init, "authorization") ?? undefined,
          tabId: readHeader(input, init, "x-cr-tab-id") ?? undefined,
          platform: m?.[1],
          device: m?.[2],
        });
        return await handlePlayback(url, res);
      }
    } catch (e) {
      console.warn("[sub-fixer] fetch patch failed", e);
    }

    return res;
  } as typeof w.fetch;

  console.log("[sub-fixer] fetch patched", new Date());
}

/**
 * Rewrites the playback response so CR's own selector/player gets the full
 * subtitle tracks. Falls back to the original response on any failure.
 */
async function handlePlayback(url: string, res: Response): Promise<Response> {
  let payload: any;
  try {
    payload = await res.clone().json();
  } catch (e) {
    console.warn("[sub-fixer] failed to parse playback json", e);
    return res;
  }

  logPlayback(url, payload);

  const { originalGuid, currentGuid } = parsePlayback(payload);
  // Only a dub version needs fixing; the original already has full subs.
  if (!originalGuid || originalGuid === currentGuid) return res;

  const rawOriginal = await fetchRawVersionManifest(originalGuid);
  if (!rawOriginal) {
    console.warn("[sub-fixer] could not load original manifest — leaving response unmodified");
    return res;
  }

  injectFullSubs(payload, rawOriginal, INJECT_ALL_LANGUAGES);
  return new Response(JSON.stringify(payload), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}
