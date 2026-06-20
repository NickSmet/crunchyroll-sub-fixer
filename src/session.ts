// Holds the auth context sniffed from CR's own playback request, so we can
// replay playback/v3 for another version's guid (to get full subtitle tracks).

export interface SessionContext {
  auth: string | null;
  tabId: string | null;
  platform: string;
  device: string;
}

const ctx: SessionContext = {
  auth: null,
  tabId: null,
  platform: "web",
  device: "chrome",
};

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
