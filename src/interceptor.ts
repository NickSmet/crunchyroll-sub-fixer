// Patches the page's fetch and rewrites CR's playback/v3 response so its own
// player/selector receives full subtitle tracks instead of the forced
// same-language one.
//
// CrOptix reference: https://github.com/stratumadev/croptix
// CrOptix solves this deeper in Katamari by patching the player bundle. We keep
// the userscript smaller: intercept the playback response and feed Katamari a
// response shape it can already consume.
//
// Dual-subs reference: https://github.com/AndyNoob/crunchyroll-dual-subs
// The basic page-world fetch patch shape comes from dual-subs: clone
// playback/v3, inspect/mutate JSON, then return a replacement Response.

import { logPlayback } from "./diagnostics";
import { updateSession } from "./session";
import { INJECT_ALL_LANGUAGES } from "./config";
import { parsePlayback } from "./manifest";
import {
  fetchFreshPlaybackManifest,
  fetchRawVersionManifest,
  releasePlaybackToken,
} from "./originalSource";
import { injectFullSubs } from "./inject";
import { handleSubtitleProxyFetch, installSubtitleProxyXhr } from "./subtitleProxy";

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

  // CrOptix patches Katamari's internal softsub path. Our narrower equivalent
  // is a local caption proxy, so we hook fetch/XHR before Katamari requests a
  // selected injected caption track.
  installSubtitleProxyXhr(w);

  w.fetch = async function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const proxyResponse = await handleSubtitleProxyFetch(input);
    if (proxyResponse) return proxyResponse;

    const res = await originalFetch.apply(this, [input, init] as any);

    try {
      const url =
        input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);

      if (res.ok && url.includes("playback/v3")) {
        // Dual-subs also extracts auth from Crunchyroll's own player requests.
        // We only need enough of that context to replay playback/v3 for another
        // version guid and later refresh the current version.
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

  // CrOptix treats payload.token as an active playback session token and keeps
  // that lifecycle in sync. Replaying the current manifest borrows that lesson:
  // after our helper /play request, return a fresh current manifest so vanilla
  // Katamari loads video with the newest valid token.
  const freshCurrent = await fetchFreshPlaybackManifest(url);
  const responsePayload = freshCurrent.payload ?? payload;
  if (freshCurrent.payload) {
    // The first page request opened a token that the vanilla player will no
    // longer use. Release it after we have a fresh replacement response.
    void releasePlaybackToken(currentGuid, payload, "initial current manifest");
  } else {
    console.warn(
      "[sub-fixer] could not replay current manifest — falling back to the first playback response",
    );
  }

  injectFullSubs(responsePayload, rawOriginal, INJECT_ALL_LANGUAGES);
  return new Response(JSON.stringify(responsePayload), {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}
