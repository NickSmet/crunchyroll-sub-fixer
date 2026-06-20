import { defineConfig } from "vite";
import monkey from "vite-plugin-monkey";

const repo = "https://github.com/NickSmet/crunchyroll-sub-fixer";
const userJsUrl = `${repo}/releases/latest/download/crunchyroll-sub-fixer.user.js`;

export default defineConfig({
  plugins: [
    monkey({
      entry: "src/main.ts",
      userscript: {
        name: "Crunchyroll Sub Fixer",
        namespace: repo,
        description:
          "Fixes Crunchyroll subtitles the player won't show (e.g. same-language audio + subs) by feeding its native player the full subtitle tracks.",
        // version is inherited from package.json — bump with `npm version`.
        match: ["https://www.crunchyroll.com/*"],
        "run-at": "document-start",
        homepage: repo,
        supportURL: `${repo}/issues`,
        downloadURL: userJsUrl,
        updateURL: userJsUrl,
        grant: ["unsafeWindow", "GM_xmlhttpRequest"],
        // CR serves subtitle files / playback from crunchyroll.com + its CDN.
        // Wildcard keeps GM_xmlhttpRequest unblocked; narrow once stable.
        connect: ["*"],
      },
    }),
  ],
});
