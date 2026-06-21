// Diagnostics. Everything here is prefixed with DIAG_TAG so it can be filtered
// in the console (filter box: "SUBFIX-DIAG") and shared without leaking the rest
// of the page's noise.

export const DIAG_TAG = "SUBFIX-DIAG";

let lastPlaybackUrl = "";
let lastPlaybackRaw: any = null;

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

/** Called from the interceptor with the raw playback/v3 payload. */
export function logPlayback(url: string, payload: any): void {
  lastPlaybackUrl = url;
  lastPlaybackRaw = payload;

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
export function installDumpHelper(): void {
  (unsafeWindow as any).__subfixDump = () => {
    if (!lastPlaybackRaw) {
      console.warn(`[${DIAG_TAG}] no playback captured yet`);
      return null;
    }
    const json = JSON.stringify({ url: lastPlaybackUrl, payload: lastPlaybackRaw }, null, 2);
    console.log(`[${DIAG_TAG}] ===== FULL PLAYBACK DUMP (copy below) =====\n${json}`);
    return json;
  };
  console.log(`[${DIAG_TAG}] diagnostics ready — run __subfixDump() to print the full playback JSON`);
}
