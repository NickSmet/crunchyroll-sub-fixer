// Holds the auth context sniffed from CR's own playback request, so we can
// replay the playback request for another version's guid (to get full subtitle
// tracks).

import { persistent } from "./hot";

export interface SessionContext {
  auth: string | null;
  tabId: string | null;
  /** Playback API version segment as seen on CR's own request, e.g. "v4". */
  apiVersion: string;
  platform: string;
  device: string;
}

const DEFAULTS: SessionContext = {
  auth: null,
  tabId: null,
  apiVersion: "v4",
  platform: "web",
  device: "chrome",
};

// Persisted across hot reloads so the captured Authorization survives a rebuild
// (the page won't send another playback request until the next episode/audio
// change). Defaults are re-applied to fill fields added since the state was
// first created.
const ctx: SessionContext = persistent("session", () => ({}) as SessionContext);
for (const key of Object.keys(DEFAULTS) as (keyof SessionContext)[]) {
  (ctx as any)[key] ??= DEFAULTS[key];
}

/** Set by the interceptor. Only non-empty values overwrite existing ones. */
export function updateSession(partial: Partial<SessionContext>): void {
  for (const key of Object.keys(partial) as (keyof SessionContext)[]) {
    const value = partial[key];
    if (value !== undefined && value !== null && value !== "") {
      (ctx as any)[key] = value;
    }
  }
}

export function getSession(): SessionContext {
  if (!ctx.tabId) {
    try {
      ctx.tabId = sessionStorage.getItem("cx-tab-id");
    } catch {
      /* sessionStorage may be unavailable */
    }
  }
  return ctx;
}
