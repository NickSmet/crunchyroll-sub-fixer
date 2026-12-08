import { DIAG_TAG } from "./diagnostics";
import { gmFetch } from "./fetcher";
import { persistent } from "./hot";

// CrOptix reference: https://github.com/stratumadev/croptix
// CrOptix patches Katamari and renders ASS subtitles through SubtitlesOctopus.
// A userscript cannot safely ship that whole player patch, so this file is the
// small substitute: give vanilla Katamari a local VTT URL, then fetch and
// convert the original ASS subtitle only when the selected track is requested.

interface SourceTrack {
  language?: string;
  format?: string;
  url?: string;
}

interface ProxyTrack {
  language: string;
  format: "vtt";
  url: string;
}

interface ProxyRecord {
  id: string;
  language: string;
  sourceUrl: string;
  sourceFormat?: string;
  vtt?: Promise<string>;
}

const PROXY_PREFIX = "https://www.crunchyroll.com/__subfix__/caption/";

// Persisted across hot reloads: the player already holds proxy URLs from the
// previous build and will keep requesting them.
const state = persistent("subtitleProxy", () => ({
  nextId: 1,
  byKey: new Map<string, ProxyRecord>(),
  byUrl: new Map<string, ProxyRecord>(),
}));
const { byKey, byUrl } = state;

export function createCaptionProxyTrack(language: string, source: SourceTrack): ProxyTrack | null {
  if (!source.url) return null;

  const key = `${language}\n${source.url}`;
  let record = byKey.get(key);
  if (!record) {
    record = {
      id: String(state.nextId++),
      language,
      sourceUrl: source.url,
      sourceFormat: source.format,
    };
    byKey.set(key, record);
    byUrl.set(proxyUrl(record.id), record);
  }

  return {
    language: source.language ?? language,
    format: "vtt",
    url: proxyUrl(record.id),
  };
}

/** Debug view of every proxy track created so far (see diagnostics.ts). */
export function listProxyTracks(): Array<{ language: string; url: string; sourceUrl: string }> {
  return [...byUrl.entries()].map(([url, r]) => ({
    language: r.language,
    url,
    sourceUrl: r.sourceUrl,
  }));
}

export async function handleSubtitleProxyFetch(
  input: RequestInfo | URL,
): Promise<Response | null> {
  const record = findProxyRecord(requestUrl(input));
  if (!record) return null;

  try {
    const vtt = await getVtt(record);
    return new Response(vtt, {
      status: 200,
      statusText: "OK",
      headers: {
        "content-type": "text/vtt; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    console.warn(`[${DIAG_TAG}] subtitle proxy failed for ${record.language}`, e);
    return new Response("", {
      status: 502,
      statusText: "Bad Gateway",
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }
}

/**
 * Patches XHR so proxy caption URLs are answered locally. Returns an uninstall
 * function (used on hot reload): it restores the prototype methods when ours are
 * still on top, and otherwise turns our wrappers into pass-throughs so a newer
 * wrapper stacked above them keeps working.
 */
export function installSubtitleProxyXhr(w: Window & typeof globalThis): () => void {
  const Xhr = w.XMLHttpRequest;
  if (!Xhr) return () => {};

  const proto = Xhr.prototype;
  const originalOpen = proto.open;
  const originalSend = proto.send;
  let disposed = false;

  // Katamari's text renderer may use XHR instead of fetch. This is not part of
  // CrOptix; it is the compatibility shim that lets vanilla Katamari consume
  // the softsub proxy URL as if it were a normal WebVTT caption file.
  const patchedOpen = function (
    this: XMLHttpRequest & { __subfixProxyRecord?: ProxyRecord },
    method: string,
    url: string | URL,
    async?: boolean,
    username?: string | null,
    password?: string | null,
  ): void {
    const record = disposed ? null : findProxyRecord(requestUrl(url));
    if (!record) {
      delete this.__subfixProxyRecord;
      return originalOpen.call(this, method, url, async ?? true, username ?? null, password ?? null);
    }

    this.__subfixProxyRecord = record;
    defineXhrValue(this, "readyState", XMLHttpRequest.OPENED);
    emitXhr(this, "readystatechange");
  } as typeof proto.open;

  const patchedSend = function (
    this: XMLHttpRequest & { __subfixProxyRecord?: ProxyRecord },
    body?: Document | XMLHttpRequestBodyInit | null,
  ): void {
    const record = this.__subfixProxyRecord;
    if (!record) {
      return originalSend.call(this, body ?? null);
    }

    void completeProxyXhr(this, record);
  } as typeof proto.send;

  proto.open = patchedOpen;
  proto.send = patchedSend;

  return () => {
    disposed = true;
    if (proto.open === patchedOpen) proto.open = originalOpen;
    if (proto.send === patchedSend) proto.send = originalSend;
  };
}

async function completeProxyXhr(xhr: XMLHttpRequest, record: ProxyRecord): Promise<void> {
  try {
    const vtt = await getVtt(record);
    defineXhrValue(xhr, "status", 200);
    defineXhrValue(xhr, "statusText", "OK");
    defineXhrValue(xhr, "responseText", vtt);
    defineXhrValue(xhr, "response", responseFor(xhr.responseType, vtt));
    defineXhrValue(xhr, "readyState", XMLHttpRequest.DONE);
    defineXhrMethod(xhr, "getResponseHeader", (name: string) =>
      name.toLowerCase() === "content-type" ? "text/vtt; charset=utf-8" : null,
    );
    defineXhrMethod(xhr, "getAllResponseHeaders", () => "content-type: text/vtt; charset=utf-8\r\n");
    emitXhr(xhr, "readystatechange");
    emitXhr(xhr, "load");
    emitXhr(xhr, "loadend");
  } catch (e) {
    console.warn(`[${DIAG_TAG}] subtitle proxy XHR failed for ${record.language}`, e);
    defineXhrValue(xhr, "status", 502);
    defineXhrValue(xhr, "statusText", "Bad Gateway");
    defineXhrValue(xhr, "responseText", "");
    defineXhrValue(xhr, "response", responseFor(xhr.responseType, ""));
    defineXhrValue(xhr, "readyState", XMLHttpRequest.DONE);
    emitXhr(xhr, "readystatechange");
    emitXhr(xhr, "error");
    emitXhr(xhr, "loadend");
  }
}

function requestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  if (input instanceof URL) return input.href;
  return String(input);
}

function findProxyRecord(url: string): ProxyRecord | null {
  try {
    return byUrl.get(new URL(url, location.href).href) ?? null;
  } catch {
    return byUrl.get(url) ?? null;
  }
}

function proxyUrl(id: string): string {
  return `${PROXY_PREFIX}${id}.vtt`;
}

function getVtt(record: ProxyRecord): Promise<string> {
  if (!record.vtt) {
    record.vtt = fetchAndConvert(record);
  }
  return record.vtt;
}

async function fetchAndConvert(record: ProxyRecord): Promise<string> {
  const res = await gmFetch({ method: "GET", url: record.sourceUrl });
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`subtitle fetch failed (${res.status})`);
  }

  const text = res.text.trimStart();
  if (record.sourceFormat === "vtt" || text.startsWith("WEBVTT")) {
    console.log(`[${DIAG_TAG}] subtitle proxy served VTT for ${record.language}`);
    return text.startsWith("WEBVTT") ? text : `WEBVTT\n\n${text}`;
  }

  const vtt = assToVtt(text);
  console.log(`[${DIAG_TAG}] subtitle proxy converted ASS -> VTT for ${record.language}`);
  return vtt;
}

function assToVtt(ass: string): string {
  // CrOptix keeps ASS styling by using SubtitlesOctopus. Vanilla's caption
  // renderer only needs WebVTT, so we preserve timing/dialogue and intentionally
  // drop ASS styling tags here.
  const lines = ass.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let inEvents = false;
  let fields: string[] = [];
  const cues: Array<{ start: number; end: number; text: string }> = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      inEvents = trimmed.toLowerCase() === "[events]";
      continue;
    }
    if (!inEvents) continue;

    if (trimmed.toLowerCase().startsWith("format:")) {
      fields = trimmed
        .slice(trimmed.indexOf(":") + 1)
        .split(",")
        .map((part) => part.trim().toLowerCase());
      continue;
    }

    if (!trimmed.toLowerCase().startsWith("dialogue:") || fields.length === 0) continue;

    const values = splitAssDialogue(trimmed.slice(trimmed.indexOf(":") + 1), fields.length);
    const start = parseAssTime(values[fields.indexOf("start")]);
    const end = parseAssTime(values[fields.indexOf("end")]);
    const text = cleanAssText(values[fields.indexOf("text")] ?? "");

    if (start != null && end != null && end > start && text) {
      cues.push({ start, end, text });
    }
  }

  cues.sort((a, b) => a.start - b.start || a.end - b.end);

  return [
    "WEBVTT",
    "",
    ...cues.flatMap((cue, index) => [
      String(index + 1),
      `${formatVttTime(cue.start)} --> ${formatVttTime(cue.end)}`,
      cue.text,
      "",
    ]),
  ].join("\n");
}

function splitAssDialogue(value: string, fieldCount: number): string[] {
  const parts = value.split(",");
  if (parts.length <= fieldCount) return parts.map((part) => part.trim());

  const fixed = parts.slice(0, fieldCount - 1).map((part) => part.trim());
  fixed.push(parts.slice(fieldCount - 1).join(",").trim());
  return fixed;
}

function parseAssTime(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})(?:[.](\d{1,3}))?$/);
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const fraction = (match[4] ?? "").padEnd(3, "0").slice(0, 3);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + Number(fraction);
}

function formatVttTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const millis = ms % 1000;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}.${String(millis).padStart(3, "0")}`;
}

function cleanAssText(text: string): string {
  return text
    .replace(/\{[^}]*}/g, "")
    .replace(/\\[Nn]/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\\[A-Za-z]+\d*/g, "")
    .replace(/-->/g, "->")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function responseFor(responseType: XMLHttpRequestResponseType, text: string): unknown {
  if (responseType === "arraybuffer") {
    return new TextEncoder().encode(text).buffer;
  }
  if (responseType === "blob") {
    return new Blob([text], { type: "text/vtt; charset=utf-8" });
  }
  if (responseType === "document") {
    return new DOMParser().parseFromString(text, "text/html");
  }
  return text;
}

function defineXhrValue(xhr: XMLHttpRequest, key: string, value: unknown): void {
  Object.defineProperty(xhr, key, {
    value,
    configurable: true,
  });
}

function defineXhrMethod(xhr: XMLHttpRequest, key: string, value: (...args: any[]) => unknown): void {
  Object.defineProperty(xhr, key, {
    value,
    configurable: true,
  });
}

function emitXhr(xhr: XMLHttpRequest, type: string): void {
  xhr.dispatchEvent(new Event(type));
}
