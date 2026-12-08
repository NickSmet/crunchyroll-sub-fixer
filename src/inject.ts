// Rewrites a playback payload (v3/v4) so CR's own player/selector sees full subtitle
// tracks instead of the forced same-language one. Mutates and returns payload.
//
// CrOptix reference: https://github.com/stratumadev/croptix
// CrOptix consumes payload.subtitles as softsub tracks after patching Katamari.
// Vanilla Katamari does not reliably do that, so we also mirror the same tracks
// into payload.captions as local VTT proxy URLs.
//
// Dual-subs reference: https://github.com/AndyNoob/crunchyroll-dual-subs
// Dual-subs treats playback.subtitles and playback.captions as the subtitle
// manifest. We keep those fields populated so other subtitle tools can still
// consume the response in the familiar Crunchyroll shape.

import { DIAG_TAG } from "./diagnostics";
import { createCaptionProxyTrack } from "./subtitleProxy";

interface SubEntry {
  language?: string;
  format?: string;
  url?: string;
}

export function injectFullSubs(payload: any, rawOriginal: any, all: boolean): any {
  const target: Record<string, SubEntry> = payload?.subtitles;
  const source: Record<string, SubEntry> = rawOriginal?.subtitles;
  const captions: Record<string, SubEntry> = payload.captions ?? (payload.captions = {});
  if (!target || !source) {
    console.warn(`[${DIAG_TAG}] inject skipped — missing subtitles map`, {
      hasTarget: !!target,
      hasSource: !!source,
    });
    return payload;
  }

  const swapped: string[] = [];

  // Core fix: point the same-language (forced) track at the original's full one.
  const audioLocale: string | undefined = payload?.audioLocale;
  if (audioLocale && source[audioLocale]?.url) {
    injectTrack(target, captions, audioLocale, source[audioLocale]);
    swapped.push(audioLocale);
  }

  // Optionally surface every language in the native selector.
  if (all) {
    for (const [lang, entry] of Object.entries(source)) {
      if (lang === "none" || !entry?.url) continue;
      if (target[lang]?.url === entry.url) continue; // already identical
      injectTrack(target, captions, lang, entry);
      if (!swapped.includes(lang)) swapped.push(lang);
    }
  }

  console.log(
    `[${DIAG_TAG}] injected full subs/caption proxies (all=${all}) for: [${swapped.join(", ")}] over audio ${audioLocale}`,
  );
  return payload;
}

function injectTrack(
  subtitles: Record<string, SubEntry>,
  captions: Record<string, SubEntry>,
  lang: string,
  entry: SubEntry,
): void {
  // Keep the CrOptix/dual-sub friendly path: external ASS tracks still appear
  // in subtitles exactly where those extensions expect them.
  subtitles[lang] = { ...entry };

  // Add the vanilla-player path: expose the same source through captions, whose
  // URL is handled by subtitleProxy.ts and converted to WebVTT on demand.
  const caption = createCaptionProxyTrack(lang, entry);
  if (caption) {
    captions[lang] = caption;
  }
}
