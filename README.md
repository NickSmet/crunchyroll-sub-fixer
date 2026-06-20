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
Crunchyroll's `playback/v3` response. For a dubbed version it:

1. Reads the `versions` list to find the **original** version's id.
2. Asks Crunchyroll for that version's playback data once (via
   `GM_xmlhttpRequest`, reusing the auth token from the page's own request),
   which carries the full subtitle tracks for every language. The result is
   cached per episode, and the temporary playback token it opens is released
   right after.
3. Splices those full subtitle URLs back into the original response and hands the
   modified response to Crunchyroll.

From there Crunchyroll's own player does the rest.


## Acknowledgements 
Looking at [crunchyroll-dual-subs](https://github.com/AndyNoob/crunchyroll-dual-subs)
helped me understand the underlying plumbing.