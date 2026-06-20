# Crunchyroll Sub Fixer (userscript)

Fixes Crunchyroll subtitle tracks that the player lists but refuses to display —
most notably a soft-subtitle track whose language **matches the audio** (e.g.
French audio + French subtitles, or English audio + English subs). It does this
by feeding Crunchyroll's *own* player the correct subtitle data, so everything
renders and is selectable through the **native** subtitle menu — no custom UI.

## The problem

When the subtitle language matches the audio language, Crunchyroll's
`playback/v3` response only points that track at a **forced / signs-only** file
(a few cues for on-screen text and songs). So you select "Français" under French
audio and almost nothing appears. The full-dialogue subtitle for that language
only exists in the show's **original** audio version's manifest.

## How it works

The script patches `window.fetch` at `document-start` and intercepts CR's
`playback/v3/.../play` response. For a dubbed version it:

1. Reads the `versions` list to find the **original** version's guid.
2. Replays `playback/v3/{originalGuid}` once (via `GM_xmlhttpRequest`, reusing
   the `Authorization` bearer sniffed from CR's own request), which carries the
   **full** subtitle tracks for every language. The result is cached per episode,
   and the temporary playback token is released afterward.
3. Splices those full subtitle URLs back into the original response and returns a
   **modified `Response`** to CR.

Crunchyroll's own player then renders the full subtitles, and its native
**Subtitles/CC** menu lists every injected language. With
`INJECT_ALL_LANGUAGES = true` (default) all languages are surfaced; set it to
`false` to only fix the same-language track.

This is a focused reimplementation of the
[crunchyroll-dual-subs](https://github.com/AndyNoob/crunchyroll-dual-subs)
extension's idea. Because a userscript runs in the page, it can patch `fetch`
and rewrite the response directly, skipping that project's background-worker and
auth-bridging machinery.

## Install

Requires a userscript manager ([Tampermonkey](https://www.tampermonkey.net/) or
[Violentmonkey](https://violentmonkey.github.io/)).

**[➡ Install the latest version](https://github.com/NickSmet/crunchyroll-sub-fixer/releases/latest/download/crunchyroll-sub-fixer.user.js)**

Your manager will auto-update from that URL whenever a new release bumps the
`@version`.

## Distribution

Releases are automated: pushing a `v*` tag triggers
[`.github/workflows/release.yml`](.github/workflows/release.yml), which builds
the userscript and attaches `crunchyroll-sub-fixer.user.js` to a GitHub Release.
The script's `@downloadURL`/`@updateURL` point at
`releases/latest/download/crunchyroll-sub-fixer.user.js`, which always serves the
newest release.

```
# cut a release
npm version patch        # bumps package.json + creates a matching git tag
git push && git push --tags
```

The userscript's `@version` is inherited from `package.json`, so `npm version`
is the single source of truth.

## Build

```
npm install
npm run build   # outputs dist/crunchyroll-sub-fixer.user.js
```

Open the built file in your userscript manager to install, or use `npm run dev`
for an auto-reloading install URL during development.

## Diagnostics

All logs are prefixed `[SUBFIX-DIAG]` (filter the console on `SUBFIX-DIAG`).
Run `__subfixDump()` in the console to print the full raw playback JSON.

## Notes & limitations

- `@connect *` is permissive so `GM_xmlhttpRequest` can reach CR's hosts. It can
  be narrowed to the CR domains once stable.
- Injection sources full subs from the **original** version only. Shows with no
  `original: true` version, or an incomplete original, won't be fully covered
  (the response is then left untouched and CR shows its default/forced track).
- The extra `playback/v3` call opens a streaming session; it may occasionally hit
  `420 TOO_MANY_ACTIVE_STREAMS`. The script logs this and releases the token
  (`DELETE /playback/v1/token/{guid}/{token}`) right after.
