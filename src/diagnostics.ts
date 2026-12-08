// Diagnostics. Everything here is prefixed with DIAG_TAG so it can be filtered
// in the console (filter box: "SUBFIX-DIAG") and shared without leaking the rest
// of the page's noise.

import { persistent } from "./hot";

export const DIAG_TAG = "SUBFIX-DIAG";

// Persisted across hot reloads so __subfixDump() keeps working after a rebuild.
const last = persistent("diagnostics", () => ({ url: "", raw: null as any }));

function summarizeSubMap(map: any): Array<Record<string, unknown>> {
  if (!map || typeof map !== "object") return [];
  return Object.entries(map).map(([lang, v]: [string, any]) => ({
    lang,
    language: v?.language,
    format: v?.format,
    hasUrl: !!v?.url,
    url: v?.url ?? null,
  }));
}

/** Called from the interceptor with the raw playback payload. */
export function logPlayback(url: string, payload: any): void {
  last.url = url;
  last.raw = payload;

  const summary = {
    url,
    audioLocale: payload?.audioLocale,
    subtitles: summarizeSubMap(payload?.subtitles),
    captions: summarizeSubMap(payload?.captions),
    hardSubs: summarizeSubMap(payload?.hardSubs),
    versions: (payload?.versions ?? []).map((v: any) => ({
      audioLocale: v?.audio_locale ?? v?.audioLocale,
      guid: v?.guid,
      original: v?.original,
    })),
  };

  console.log(`[${DIAG_TAG}] playback captured`, summary);
  console.log(
    `[${DIAG_TAG}] audio=${summary.audioLocale} | subs=[${summary.subtitles
      .map((s) => `${s.lang}:${s.format}${s.hasUrl ? "" : "(no-url)"}`)
      .join(", ")}] | caps=[${summary.captions
      .map((s) => `${s.lang}:${s.format}${s.hasUrl ? "" : "(no-url)"}`)
      .join(", ")}]`,
  );
}

/**
 * Exposed on the page as window.__subfixDump() — logs the full raw playback JSON
 * so it can be copied and shared. Returns the string too.
 */
export function installDumpHelper(listTracks: () => Array<{ language: string; url: string }>): void {
  (unsafeWindow as any).__subfixDump = () => {
    if (!last.raw) {
      console.warn(`[${DIAG_TAG}] no playback captured yet`);
      return null;
    }
    const json = JSON.stringify({ url: last.url, payload: last.raw }, null, 2);
    console.log(`[${DIAG_TAG}] ===== FULL PLAYBACK DUMP (copy below) =====\n${json}`);
    return json;
  };
  // __subfixTracks() lists injected proxy tracks; __subfixTracks("fr-FR") also
  // fetches that track through the proxy and returns its WebVTT text.
  (unsafeWindow as any).__subfixTracks = async (lang?: string) => {
    const tracks = listTracks();
    if (!lang) return tracks;
    const track = tracks.find((t) => t.language === lang);
    if (!track) return null;
    return (await unsafeWindow.fetch(track.url)).text();
  };
  console.log(`[${DIAG_TAG}] diagnostics ready — run __subfixDump() to print the full playback JSON`);
}
