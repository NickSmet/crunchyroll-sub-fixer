// Network helper built on GM_xmlhttpRequest. Using GM avoids page-context CORS
// for cross-origin subtitle requests and bypasses our own fetch patch.

export interface GmResponse {
  status: number;
  text: string;
}

export interface GmRequest {
  method: "GET" | "DELETE" | "POST";
  url: string;
  headers?: Record<string, string>;
}

const TIMEOUT_MS = 20000;

export function gmFetch(req: GmRequest): Promise<GmResponse> {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: req.method,
      url: req.url,
      headers: req.headers,
      timeout: TIMEOUT_MS,
      onload: (res) => resolve({ status: res.status, text: res.responseText }),
      onerror: () => reject(new Error("network error")),
      ontimeout: () => reject(new Error("timed out")),
    });
  });
}
