// Network helper built on GM_xmlhttpRequest. Using GM avoids page-context CORS
// for cross-origin requests and bypasses our own fetch patch (so replaying
// playback/v3 doesn't re-trigger the interceptor).

export interface GmResponse {
  status: number;
  text: string;
}

export interface GmRequest {
  method: "GET" | "DELETE" | "POST";
  url: string;
  headers?: Record<string, string>;
}

export function gmFetch(req: GmRequest): Promise<GmResponse> {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: req.method,
      url: req.url,
      headers: req.headers,
      onload: (res) => resolve({ status: res.status, text: res.responseText }),
      onerror: () => reject(new Error("network error")),
      ontimeout: () => reject(new Error("timed out")),
    });
  });
}
