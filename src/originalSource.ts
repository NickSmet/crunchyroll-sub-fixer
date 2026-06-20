// Fetches another audio version's playback manifest so we can pull full
// subtitle tracks. CR serves only forced/signs-only subs when the sub language
// matches the audio; the original version's manifest carries the full set for
// every language. See diagnostics: cr-subtitle-source-behavior.

import { gmFetch } from "./fetcher";
import { getSession } from "./session";
import { DIAG_TAG } from "./diagnostics";

// Raw payloads cached per version guid (avoids extra /play calls when switching
// audio versions within an episode). Stores resolved promises to also dedupe
// concurrent in-flight requests.
const rawCache = new Map<string, Promise<any | null>>();

/** Raw playback/v3 payload for a version guid, cached. Returns null on failure. */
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
  const { auth, tabId, platform, device } = getSession();
  if (!auth) {
    console.warn(`[${DIAG_TAG}] no captured Authorization yet — cannot fetch version manifest`);
    return null;
  }

  const url = `https://www.crunchyroll.com/playback/v3/${guid}/${platform}/${device}/play?dual_sub=676767`;
  const headers: Record<string, string> = { Authorization: auth };
  if (tabId) headers["x-cr-tab-id"] = tabId;

  let res;
  try {
    res = await gmFetch({ method: "GET", url, headers });
  } catch (e) {
    console.error(`[${DIAG_TAG}] version manifest fetch error`, e);
    return null;
  }

  if (res.status === 420) {
    console.warn(
      `[${DIAG_TAG}] version manifest fetch hit 420 TOO_MANY_ACTIVE_STREAMS — too many concurrent streams; try again shortly`,
    );
    return null;
  }
  if (res.status < 200 || res.status >= 300) {
    console.warn(`[${DIAG_TAG}] version manifest fetch failed (${res.status})`);
    return null;
  }

  let payload: any;
  try {
    payload = JSON.parse(res.text);
  } catch {
    console.error(`[${DIAG_TAG}] could not parse version manifest JSON`);
    return null;
  }

  console.log(`[${DIAG_TAG}] version manifest fetched`, {
    guid,
    audioLocale: payload?.audioLocale,
    subCount: Object.keys(payload?.subtitles ?? {}).length,
    keys: Object.keys(payload ?? {}),
  });

  // Best-effort: free the streaming slot we just opened.
  void releaseToken(guid, payload, headers);

  return payload;
}

async function releaseToken(
  guid: string,
  payload: any,
  headers: Record<string, string>,
): Promise<void> {
  const token = payload?.token;
  if (!token) {
    console.log(
      `[${DIAG_TAG}] no token field to release (payload keys: ${Object.keys(payload ?? {}).join(", ")})`,
    );
    return;
  }
  const url = `https://www.crunchyroll.com/playback/v1/token/${guid}/${token}`;
  try {
    const res = await gmFetch({ method: "DELETE", url, headers });
    console.log(`[${DIAG_TAG}] released playback token -> ${res.status}`);
  } catch (e) {
    console.warn(`[${DIAG_TAG}] token release failed (slot will expire on its own)`, e);
  }
}
