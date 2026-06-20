// Rewrites a playback/v3 payload so CR's own player/selector sees full subtitle
// tracks instead of the forced same-language one. Mutates and returns payload.

import { DIAG_TAG } from "./diagnostics";

interface SubEntry {
  language?: string;
  format?: string;
  url?: string;
}

export function injectFullSubs(payload: any, rawOriginal: any, all: boolean): any {
  const target: Record<string, SubEntry> = payload?.subtitles;
  const source: Record<string, SubEntry> = rawOriginal?.subtitles;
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
    target[audioLocale] = { ...source[audioLocale] };
    swapped.push(audioLocale);
  }

  // Optionally surface every language in the native selector.
  if (all) {
    for (const [lang, entry] of Object.entries(source)) {
      if (lang === "none" || !entry?.url) continue;
      if (target[lang]?.url === entry.url) continue; // already identical
      target[lang] = { ...entry };
      if (!swapped.includes(lang)) swapped.push(lang);
    }
  }

  console.log(
    `[${DIAG_TAG}] injected full subs (all=${all}) for: [${swapped.join(", ")}] over audio ${audioLocale}`,
  );
  return payload;
}
