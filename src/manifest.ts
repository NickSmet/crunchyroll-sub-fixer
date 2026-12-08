// Minimal parse of CR's playback response (v3/v4 share this shape) — just the version info we need to
// decide whether/where to inject full subtitles.

export interface Version {
  audioLocale: string;
  guid: string;
  original: boolean;
}

export interface Playback {
  audioLocale?: string;
  versions: Version[];
  /** guid of the original-language version (carries full subs for all langs). */
  originalGuid: string | null;
  /** guid of the version this playback response is for. */
  currentGuid: string | null;
}

export function parsePlayback(payload: any): Playback {
  const versions: Version[] = (payload?.versions ?? []).map((v: any) => ({
    audioLocale: v?.audio_locale ?? v?.audioLocale ?? "",
    guid: v?.guid ?? "",
    original: !!v?.original,
  }));

  const originalGuid = versions.find((v) => v.original)?.guid ?? null;
  const currentGuid =
    versions.find((v) => v.audioLocale === payload?.audioLocale)?.guid ?? null;

  return { audioLocale: payload?.audioLocale, versions, originalGuid, currentGuid };
}
