# Crunchyroll Sub Fixer

A small userscript that fixes two annoying things about Crunchyroll subtitles.

Once it's installed, two things change:

- **You get the full list of subtitle languages**, not
  just the one or two it normally offers for that audio track.
- **The subtitles you pick actually show up**

![Scrolling the full subtitle language list, then subtitles showing on screen](./assets/demo.gif)

**[➡ Install the latest version](https://github.com/NickSmet/crunchyroll-sub-fixer/releases/latest/download/crunchyroll-sub-fixer.user.js)**
(needs [Tampermonkey](https://www.tampermonkey.net/) or
[Violentmonkey](https://violentmonkey.github.io/)).

## Why subtitles go missing

When the subtitle language matches the audio language, Crunchyroll only points
that track at a *forced* file — the handful of cues for on-screen signs and song
lyrics. So you select "Français" under French audio and basically nothing shows,
even though the option is right there.

The full-dialogue subtitle for that language does exist. It just lives in a
different place: the show's **original** audio version. Every dub's playback data
carries only its own forced track, while the original version carries the full
subtitle set for every language.

## How it works

The script patches `window.fetch` at `document-start` and watches for
Crunchyroll's `playback/vN` response (currently `v4`; the version is read from
the page's own request, so a version bump doesn't break it as long as the payload
shape holds). For a dubbed version it:

1. Reads the `versions` list to find the **original** version's id.
2. Asks Crunchyroll for that version's playback data once (via
   `GM_xmlhttpRequest`, reusing the auth token from the page's own request),
   which carries the full subtitle tracks for every language. The result is
   cached per episode, and the temporary playback token it opens is released.
3. Replays the current dub's playback request and returns that fresh manifest to
   the player, so Crunchyroll receives a valid current playback token.
4. Splices the full subtitle URLs into `subtitles` for extensions that consume
   Crunchyroll's external subtitle tracks.
5. Mirrors the same tracks into `captions` as local WebVTT proxy URLs for the
   vanilla player. When Crunchyroll asks for one of those local URLs, the script
   fetches the original ASS subtitle file, converts its dialogue cues to WebVTT,
   and serves that back to Crunchyroll's caption renderer.

`GM_xmlhttpRequest` is used deliberately. Crunchyroll's subtitle CDN blocks
ordinary page `fetch` from reading some subtitle files, even without cookies, so
the userscript needs Tampermonkey/Violentmonkey's privileged request API for
reliable subtitle loading.

## Development

Edits reload on the live Crunchyroll page in ~0.5s, no page refresh or
reinstall, using [userscript-hot-reload](https://www.npmjs.com/package/userscript-hot-reload):

```bash
npm install
npm run dev     # hot-reload server on :8765 + `vite build --watch`
```

Then, once, open <http://127.0.0.1:8765/> and click **Install loader** (a
`[HOT] Crunchyroll Sub Fixer` script appears in Tampermonkey). **Disable the
regular "Crunchyroll Sub Fixer" script while developing** so the two don't both
patch `fetch`.

If the console shows `[hot-reload:Crunchyroll Sub Fixer] dev server not
reachable`, the dev server isn't running and *no fixer code is active*.

Debugging helpers, available in the page console (filter by `SUBFIX-DIAG`):

- `__subfixDump()`: the last raw playback JSON.
- `__subfixTracks()`: injected caption proxy tracks;
  `__subfixTracks("fr-FR")` returns that track's converted WebVTT.

`npm run build` produces the release `dist/crunchyroll-sub-fixer.user.js`.

## Acknowledgements

[crunchyroll-dual-subs](https://github.com/AndyNoob/crunchyroll-dual-subs)
helped me understand Crunchyroll's playback responses, subtitle maps, auth
headers, and the fetch-patching approach.

[CrOptix](https://github.com/stratumadev/croptix) showed the important Katamari
pieces: playback tokens behave like session tokens, and reliable dub subtitles
need a soft-sub path rather than Crunchyroll's normal hard-sub handling. This
userscript reimplements those ideas in a smaller form.
