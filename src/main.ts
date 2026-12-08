import { installInterceptor } from "./interceptor";
import { installDumpHelper } from "./diagnostics";
import { listProxyTracks } from "./subtitleProxy";

// Patch fetch immediately (document-start) — must beat CR's bundle. The
// interceptor rewrites the playback response; CR's own player and native
// subtitle selector do the rest.
installInterceptor();
installDumpHelper(listProxyTracks);
