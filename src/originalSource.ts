// Fetches another audio version's playback manifest so we can pull full
// subtitle tracks. CR serves only forced/signs-only subs when the sub language
// matches the audio; the original version's manifest carries the full set for
// every language. See diagnostics: cr-subtitle-source-behavior.

import { gmFetch } from "./fetcher";
import { getSession } from "./session";
import { DIAG_TAG } from "./diagnostics";
import { persistent } from "./hot";

export interface PlaybackManifestFetch {
  status: number | null;
  payload: any | null;
}

// Raw payloads cached per version guid (avoids extra /play calls when switching
// audio versions within an episode). Stores resolved promises to also dedupe
// concurrent in-flight requests.
const rawCache = persistent("rawCache", () => new Map<string, Promise<any | null>>());

/** Raw playback payload for a version guid, cached. Returns null on failure. */
export function fetchRawVersionManifest(guid: string): Promise<any | null> {
  const cached = rawCache.get(guid);
  if (cached) return cached;
  const p = doFetchRaw(guid);
  rawCache.set(guid, p);
  // Don't cache failures permanently — allow retry next time.
  void p.then((v) => {
    if (v == null) rawCache.delete(guid);
  });
  return p;
}

async function doFetchRaw(guid: string): Promise<any | null> {
  const { apiVersion, platform, device } = getSession();
  const headers = buildPlaybackHeaders();
  if (!headers) {
    return null;
  }

  // Dual-subs uses the same marker on redundant Crunchyroll API requests. It is
  // not required by CR; it just makes our helper traffic distinguishable while
  // debugging alongside the page's own requests.
  const url = `https://www.crunchyroll.com/playback/${apiVersion}/${guid}/${platform}/${device}/play?dual_sub=676767`;
  const { payload } = await fetchPlaybackJson(url, headers, "version manifest");
  if (!payload) {
    return null;
  }

  // Best-effort: free the streaming slot we just opened.
  await releaseToken(guid, payload, headers, "version manifest");

  return payload;
}

/**
 * Replays the current /play request after our helper request has finished.
 *
 * CrOptix reference: https://github.com/stratumadev/croptix
 * CrOptix's Katamari keep-alive plugin showed that the manifest token belongs
 * to an active playback-session lifecycle. The replay gives vanilla Katamari a
 * fresh current-version token after our temporary original-version request.
 */
export function fetchFreshPlaybackManifest(url: string): Promise<PlaybackManifestFetch> {
  const headers = buildPlaybackHeaders();
  if (!headers) {
    return Promise.resolve({ status: null, payload: null });
  }

  return fetchPlaybackJson(absoluteUrl(url), headers, "current manifest replay");
}

export async function releasePlaybackToken(
  guid: string | null,
  payload: any,
  reason: string,
): Promise<void> {
  if (!guid) return;

  const headers = buildPlaybackHeaders();
  if (!headers) return;

  await releaseToken(guid, payload, headers, reason);
}

function buildPlaybackHeaders(): Record<string, string> | null {
  const { auth, tabId } = getSession();
  if (!auth) {
    console.warn(`[${DIAG_TAG}] no captured Authorization yet — cannot fetch playback manifest`);
    return null;
  }

  const headers: Record<string, string> = { Authorization: auth };
  if (tabId) headers["x-cr-tab-id"] = tabId;
  return headers;
}

async function fetchPlaybackJson(
  url: string,
  headers: Record<string, string>,
  label: string,
): Promise<PlaybackManifestFetch> {
  let res;
  try {
    res = await gmFetch({ method: "GET", url, headers });
  } catch (e) {
    console.error(`[${DIAG_TAG}] ${label} fetch error`, e);
    return { status: null, payload: null };
  }

  if (res.status === 420) {
    console.warn(
      `[${DIAG_TAG}] ${label} fetch hit 420 TOO_MANY_ACTIVE_STREAMS — too many concurrent streams; try again shortly`,
    );
    return { status: res.status, payload: null };
  }
  if (res.status < 200 || res.status >= 300) {
    console.warn(`[${DIAG_TAG}] ${label} fetch failed (${res.status})`);
    return { status: res.status, payload: null };
  }

  let payload: any;
  try {
    payload = JSON.parse(res.text);
  } catch {
    console.error(`[${DIAG_TAG}] could not parse ${label} JSON`);
    return { status: res.status, payload: null };
  }

  console.log(`[${DIAG_TAG}] ${label} fetched`, {
    audioLocale: payload?.audioLocale,
    subCount: Object.keys(payload?.subtitles ?? {}).length,
    keys: Object.keys(payload ?? {}),
  });

  return { status: res.status, payload };
}

function absoluteUrl(url: string): string {
  try {
    return new URL(url, location.href).href;
  } catch {
    return url;
  }
}

async function releaseToken(
  guid: string,
  payload: any,
  headers: Record<string, string>,
  reason: string,
): Promise<void> {
  const token = payload?.token;
  if (!token) {
    console.log(
      `[${DIAG_TAG}] no token field to release for ${reason} (payload keys: ${Object.keys(payload ?? {}).join(", ")})`,
    );
    return;
  }
  const url = `https://www.crunchyroll.com/playback/v1/token/${guid}/${token}`;
  try {
    const res = await gmFetch({ method: "DELETE", url, headers });
    console.log(`[${DIAG_TAG}] released ${reason} playback token -> ${res.status}`);
  } catch (e) {
    console.warn(`[${DIAG_TAG}] ${reason} token release failed (slot will expire on its own)`, e);
  }
}
