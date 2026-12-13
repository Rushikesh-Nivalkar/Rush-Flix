# Rush Flix: Development Guide

Everything for building, running and releasing Rush Flix. For installing and using the app, see the [README](../README.md).

---

## Requirements

| For | You need |
|---|---|
| Web app / dev server | Node.js ≥ 18 |
| Android APK | JDK **21** (Gradle 8.14 does not run on JDK 25), Android SDK Platform **36** + Build-Tools 36 |
| webOS IPK | Node.js only (pure-Node packager) |
| Installing on an LG TV | `npm install -g @webos-tools/cli` + a TV in Developer Mode (see README) |

---

## Run as a web app

```bash
git clone https://github.com/Rushikesh-Nivalkar/Rush-Flix.git
cd Rush-Flix
npm install
npm run dev          # http://localhost:5173
npm run serve        # build preview on your LAN (enables phone QR setup in the browser)
```

In the browser the embed player runs in an `<iframe>`; in the Android app it runs in a native overlay WebView (see [Architecture notes](#architecture-notes)).

---

## Build the Android APK

```bash
npm ci                        # exact versions from package-lock.json
npm run build                 # web bundle → dist/
npx cap sync android          # copy dist/ + generate android/capacitor-cordova-android-plugins/
cd android
./gradlew clean assembleRelease
```

Output: `android/app/build/outputs/apk/release/app-release.apk`

- **Use `cap sync`, not `cap copy`.** A fresh clone has no `android/capacitor-cordova-android-plugins/` (generated, not committed) and Gradle fails without it; only `sync` creates it. Rush Flix uses **no Capacitor plugins** on purpose — `sync` must leave `android/capacitor.settings.gradle` and `android/app/capacitor.build.gradle` unchanged. If `git status` shows them modified after a sync, a plugin crept into `package.json`.
- Back button / exit are native (`MainActivity` → `rushflix:backButton` event, `RushFlixBridge.exitApp()`); don't add `@capacitor/app` — its back listener would double-handle Back.
- **Always `clean`.** An incremental build once shipped stale web assets (wrong version shown in Settings).
- `android/local.properties` must point at your SDK: `sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk`
- Release signing needs `android/keystore.properties` (**never committed**):
  ```properties
  storeFile=../rush-flix-release.jks
  storePassword=…
  keyAlias=rush-flix
  keyPassword=…
  ```
- **Releases must be signed with the original `rush-flix-release.jks`.** Android refuses an update signed with a different key, so the in-app updater would fail and users would have to uninstall (losing their data). Check before publishing:
  ```bash
  apksigner verify --print-certs app-release.apk   # SHA-256 must start 63cfea24
  ```

To open the project in Android Studio instead: `npx cap open android`.

## Build the webOS IPK

```bash
npm run build:webos           # vite build + package → Rush-Flix_V<version>.ipk
npm run deploy:webos          # optional: ares-install + launch on the paired TV "lgtv"
```

---

## Release process

1. **Start from GitHub `main`.** Make sure your working copy matches it before changing anything.
2. Bump the version in **all four** places:
   - `package.json` → `version`
   - `appinfo.json` → `version` (webOS)
   - `android/app/build.gradle` → `versionCode` (+1) and `versionName`
   - `src/utils/updateChecker.js` → fallback `APP_VERSION`
3. Run the tests: `npm test` (Vitest, `tests/`). They also fail if the version numbers above disagree, and they run `PLAYER_SCRIPT` from `MainActivity.java` in a fake page, so a broken quote in the Java string shows up here.
   Check the YouTube core copy matches the shared core: `powershell -File ..\rush-youtube-core\scripts\sync-to-app.ps1 -App . -Check` (see [YouTube](#youtube-shared-rush-youtube-core)).
4. Refresh the ad blocklist: `npm run update:blocklist` (the lists in `SOURCES` + `scripts/adblock-custom.txt` → `android/app/src/main/assets/adblock/domains.txt`; commit it). HaGeZi Pro must download; an extra list that fails is skipped with a `! skipped` warning — check the output.
5. Build the APK (clean) as above (all four ABIs; never pass `-PtestAbi`, that's for emulator test builds only). If Gradle fails, **don't** reuse whatever APK is left in `build/outputs`. It's the previous version.
6. Verify the APK: signature SHA-256 starts `63cfea24`; `aapt2 dump badging` shows the new `versionCode`.
7. Commit, tag `vX.Y.Z`, push, and create the GitHub release with the APK named exactly `Rush-Flix_VX.Y.Z.apk` (one APK for every Android device). The in-app updater finds it by this name. LG webOS builds are paused from v3.0.0, so there's no `.ipk` (if they return, attach `Rush-Flix_VX.Y.Z.ipk` too).
8. **Run the release check:**
   ```bash
   npm run check:updater            # expects v<package.json version>
   npm run check:updater -- v2.7.3  # or a specific tag
   ```
   It runs the real update-check code in headless Chrome from a different origin (exactly like the app WebView) and fails unless it finds the release with its APK. **Never ship a change to the update checker without it passing.**

---

## Architecture notes

### Player
- Default embed source: **Cineby** (`api.cineby.homes/embed/{movie|tv}/…`). URLs come from `getSourceUrl()` in `src/utils/api.js`.
- The Android app follows domain moves automatically (`checkSourceRedirect` → saved override).
- VidSrc (`vsembed.ru`) was removed in v2.7.3: it serves a byte-identical page with the same player host. Cineby ignores `?lang=`, so there's no language option.
- **Backup servers (v2.11.0)** — `SERVERS` / `getServerUrls()` in `api.js`: Cineby → Vidrock → VixSrc → VidNest (FMHY-listed embeds, same `/movie/{id}` · `/tv/{id}/{s}/{e}` paths; tested streaming in desktop Chrome 2026-11-29). Only built-in player URLs get the list (`serverForUrl`); custom URLs stay single.
  - **Android:** `TVPlayer` calls `RushFlixBridge.openPlayerServers(json, seekTo)`. Java loads server 1; if nothing plays within `SERVER_WAIT_MS` (25 s) — or `PLAYER_SCRIPT` sees a short error page ("not found", "no sources"…) twice → `RushFlixProgress.notFound` — it loads the next server at the same position (`lastPlayTime`, else the resume point). Not while a puzzle / the pointer / the menu is up. Server menu (native `LinearLayout` on the decor view): **Back** before anything has played (Back again leaves), **hold Down** while playing, or tap the top-right server label on phones. The order is always the same, Cineby first (`SERVERS` in `api.js`; the session "last good server first" memory was removed in 3.4.1). A server picked from the menu (`manualServer`) is never skipped automatically: no 25 s move, and a "not found" page only shows a chip. `loadNextEpisode` rewrites every server URL to the new episode.
  - **LG / browser:** the iframe can't report playback, so there's no auto-switch — a Server button over the player instead.
- **Platforms page** (`PlatformsPage`, menu → Platforms, v2.11.2): top row of wide brand-coloured tiles with each platform's wordmark. The list is hand-picked in `utils/platforms.js` (`PLATFORMS`, best known first): TMDB has ~960 watch providers, mostly tiny or "… Amazon Channel" copies, ranked only per country. Each entry keeps the TMDB provider id (for "what's on it" later), the TMDB TV *network* id, that network's logo path (loaded from TMDB's image CDN, no API call, nothing bundled), a brand colour (`platformTileBg`, 8-digit hex so old webOS Chromium copes) and `white: true` where the TMDB logo is too dark for its tile. A logo that fails to load falls back to the name. Tiles in rows of 10, all on screen. The picked platform is saved as `platformSelected`.
  - **Lists under the logos** (same `MediaCard` rows as Home: expanding cards, trailers, age badges): one Top 10 row with a Movies / Series pill switch in its title (`platformTopPath`: popularity, released, `vote_count.gte=20`; tab = `platformMemory.topType`, Enter/click switches; `MediaCard rank` draws the big outlined number on the poster, which shrinks and slides to the wide card's bottom-right corner on `.card--expanded` — `.card-rank` in tv.css, timing matches the widening), Movies / Series by genre (`discoverPath(…, provider)`, 9 + Show More). All use `with_watch_providers` + `watch_region` = the platform's `region` (AU where TMDB has it there, else its home market) and `with_watch_monetization_types=flatrate|free|ads` (included in the plan, not rent/buy).
  - Show More opens `BrowsePage` with `browse.provider`; its cache key gets `_p<id>` (`browseKeyFor`) and App keys the page with it.
  - Focus: picking a logo moves to the first title of the first list that has any (waits for the lists above it to load). Back from a title or Show More returns to that card / tile (`platformMemory.returnFocus`). Genres are shared across platforms for the session (`platformMemory`).
  - `GenrePicker` and `ShowMoreTile` are shared with Home. The picker's ‹ › arrows are `data-nav-skip` (mouse only); the remote uses the genre name + Left/Right.
- **Trailers** (`TrailerModal`, v2.11.0): plain `<iframe>` portaled to `<body>` (the old Electron `<webview>` never loaded on Android/webOS/web). YouTube privacy player only (`youtube-nocookie.com`, IFrame API events, `utils/trailerSources.js` → `trailerUrl`); error or no start within 8 s → "No trailer found". Invidious fallbacks removed (unreleased, after v2.11.3).
- **Audio picker** (movie / series page, Android only; `components/AudioPicker.jsx`, `utils/audioLang.js`, `AudioProbe.java`): `RushFlixBridge.probeAudio(url, id)` loads the first server's player in a hidden, muted WebView behind the app, taps its Play, and `AUDIO_HOOK` (XHR / fetch hook in every frame) reads the HLS master playlist's `#EXT-X-MEDIA:TYPE=AUDIO` languages → `window.__rfAudioDone[id]("en,hi")`; 30 s limit, then the WebView is destroyed. Picker shows only with 2+ languages. Default: original language if en/hi/mr, else English. On Watch, `setAudioLang(code)`; the same hook in the overlay rewrites the playlist so that language is `DEFAULT=YES` → any hls.js / JW player starts in it. Cache 3 days (6 h when nothing found), choice per title/series. LG/browser: no picker (the iframe player can't be inspected). Verified headless on VixSrc (it/en switch); Cineby needs a real-device check. The check runs only while the Audio list is open (3.4.4; closing it stops an unfinished check). The 3.3.0 poster-rest check (1.5 s on a Home poster) was removed in 3.4.1, because on TVs it kept loading server 1 in the background while browsing and Cineby / Vidrock then wouldn't start; the page-open check that replaced it made movie / series pages crawl on the Chromecast (a hidden player decoding for up to 30 s), so it went too. The real player also reports the languages it sees (`storeFound`), so after one watch the list is ready at once.
- **Watch in Order** (movie + series page; `utils/watchOrder.js`, `components/WatchOrderRow.jsx`): Wikidata API (title's P179 series > P8345 franchise; members with TMDB P4947/P4983; release order), TMDB collection fallback, 1-week cache.

### Android overlay player (`MainActivity.java`)
- Embed URLs load as the **top-level page** of a second, native WebView (`RushFlixBridge.openPlayer`), not an iframe, so autoplay works.
- `PLAYER_SCRIPT` is injected into **every frame** (`WebViewCompat.addDocumentStartJavaScript`). It finds the `<video>`, autoplays, reports progress, and handles remote commands via `window.__rfCmd`.
- **Commands carry an id and are applied once per frame.** The embed pages forward parent messages to their player frame too; without the id every command arrived twice (pause → instant resume).
- Ad protection: popups refused (`onCreateWindow`), top-level navigation away from the player host blocked, `window.open` disabled in all frames.
- **Ad blocking (v2.7.5)** — the Cineby player loads ad scripts *inside* its frames (e.g. the "Confirm you're not a robot" QR scam overlay). Two layers:
  1. **Network** (`AdBlocker.java`, `shouldInterceptRequest`): every request from every frame is checked against `assets/adblock/domains.txt` (HaGeZi Pro + Pop-Up Ads + Threat Intel mini, FMHY Unsafe Sites, and `scripts/adblock-custom.txt` — ~350k domains since v2.11.2, kept as sorted 64-bit hashes). Both `update-blocklist.mjs` and `AdBlocker.java` have a `NEVER` list of player hosts (incl. the backup servers) that are never blocked; matches get an empty 204. Blocks trackers and known ad networks.
  2. **Script** (`PLAYER_SCRIPT`): refuses `<script src>` from third-party hosts on throwaway TLDs (`.cfd`, `.cyou`, `.rest`, `.space`…) — the ad loaders use random names there, faster than any list.
  - ⚠️ **Never block those TLDs at the network level**: the video streams come from throwaway domains too (e.g. `*.space` / `*.site` serving `/generate.php` + HLS) as fetch/XHR. Doing so broke playback in testing.
  - New ad domain seen? Check what it delivers first, then add it to `scripts/adblock-custom.txt` and run `npm run update:blocklist`.
  - Browser / LG webOS use a plain iframe and get none of this.
- **Autoplay waits for `loadedmetadata`** (v2.7.8). Playing the moment the `<video>` appears beat the player's own `play` listener, so it thought it was paused: on phones the pause button never appeared (touch layout shows centre controls only under `.jw.show-ui.playing`).
- **`wake()`** = synthetic `pointermove` on `#player` after every remote command. The Cineby player's 2.8 s auto-hide only restarts from pointer events, so without it the bar stuck on screen after pause → play. The timer also skips the hide if the video is paused when it fires and never re-arms — so a slow start (autoplay waits for `loadedmetadata`) or buffering left the bar + title up for the whole film (v2.7.9). Fix: `wake()` on every `playing` event + a 1.5 s watchdog that re-arms a bar still showing 4 s after the last input while playing.
- **Remote map** (`dispatchKeyEvent`, overlay up):

  | Key | Normal | Controls mode |
  |---|---|---|
  | OK / Enter | play/pause (native centre tap until a video exists) | press the highlighted button / menu row |
  | Play/Pause · Play · Pause | toggle · play · pause | same |
  | Left / Right | ±10 s (shows the bar) | move along the bar / menu |
  | Up / Down | enter controls mode (bar + highlight on Play) | move within an open menu |
  | Rewind / Fast-forward | ±30 s | same |
  | Back | close the player | close the open menu, else leave controls mode |

  Controls mode lives in `PLAYER_SCRIPT` (`ctl_enter/ctl_move/ctl_ok/ctl_back`, `.rf-focus` outline); the player frame reports it via `RushFlixProgress.controlsMode(bool)`. Navigable: visible `#controls button.jw-btn` + centre/Up Next buttons (Airplay/Cast/Fullscreen skipped), or the open `.jw-menu`'s rows. It ends by itself when the player hides its bar. **Other servers** (Vidrock, VixSrc = JW Player, VidNest; anything without Cineby's `#controls`, test `cb()`): generic mode — all visible buttons / menu items / pointer-cursor boxes on screen (no links, no seek bar, no cast/PiP/fullscreen/download), arrows move by position, OK clicks, a menu it opened keeps the arrows inside until Back (Escape, then the opener again); leaves after ~2.5 s once nothing highlighted is visible. Tested headless on Vidrock + VixSrc (VidNest and Cineby blank themselves under DevTools). Some titles' quality lists map rows oddly (720p → 1080p) — that's the player, a mouse click does the same.
- **Autoplay next episode + "Are you still watching?"** (Android, series only):
  - Cineby has its own auto-next (8 s countdown `#upnext`, switches episode **in place**) but ships it off (`CONFIG.autoNext:false`, URL params ignored). `PLAYER_SCRIPT` turns it on from its 1 s check (the page sets `CONFIG` after the `<video>` appears) **only to learn which episode is next** (`#upnextTitle` "S01 E04", season ends handled).
  - ⚠️ **Never use Cineby's in-place switch** (v2.8.0 did): each stream request needs a single-use `CONFIG.apiToken` (exp ≈ 61 s after page render), refreshed by re-fetching the page's `?vs=` URL, which soon answers 403 "Expired". After a real episode the switch failed → "This media is unavailable", and a play press then replayed the finished episode. v2.8.1: the script cancels Cineby's countdown (`#upnextCancel`), shows its own (`#rf-next`, 8 s, Play now / Cancel; OK/Play = Play now, Back = Cancel) and calls `RushFlixProgress.next(s, e, hold)` → Java `loadNextEpisode` reloads the overlay on `…/tv/{id}/{s}/{e}` (fresh page + pass, like opening it from the app) and `autoTap`s the landing Play (synthetic taps don't reset the count).
  - Java counts `autoStreak` = episodes finished (`RushFlixProgress.ended()`) with no remote press / tap; any key (`dispatchKeyEvent`) or real touch resets it, as does opening a player from the app. `AUTOPLAY_LIMIT = 3`.
  - At the limit `next(…, hold=true)`: Java stores a label; the new page's player frame reads it once (`takeHold()`), sets `hold` (every `play` paused) and shows `#rf-still` (Continue watching / Stop) over the loaded episode. No timeout. Continue → plays; Stop or Back → `RushFlixProgress.stop()` → player closes.
  - `next()` also posts `rushflix_episode` (and `TV_STATE` from Cineby's own episode menu is forwarded the same way) → `TVPage.handlePlayerEpisode` updates `playing`, so progress / Watched / Continue Watching follow the episode really playing. React never reopens the overlay (TVPlayer's `url` state is fixed after mount).
  - LG / browser: plain iframe, no script → no autoplay (episode just ends).

- **Pointer mode + puzzle log** (v2.10.0). Cineby sometimes shows a "Drag the slider to fit the puzzle" check before an episode. The app never solves it; the viewer does, with the remote:
  - While a puzzle is up (or before any `<video>` exists) any arrow shows a red pointer; holding OK (first key repeat, or ≥ 600 ms press-to-release for remotes without repeats) shows it anywhere. v2.10.2: until the video has really played (`everPlayed`, set by `playState(true)`) every arrow drives the pointer, so it no longer depends on spotting the puzzle text (Java `View` over the overlay). Arrows move it (faster when held; while dragging one press = 2 dp, held tops out at 8 dp, so pieces line up exactly — v2.10.3), OK = finger down / let go (real `MotionEvent`s on the overlay WebView, like `tapPlayerCentre`), Back hides it. It goes away once the video plays (`playState(true)`), on episode change and on close; `autoTap` pauses while it's up. v2.10.1: Cineby draws the puzzle over its player, so a `<video>` already exists; v2.10.0 treated that as "past the puzzle" and the pointer never came up (`puzzleUp` flag fixes it). The script checks ~3 min and stops once the video's `currentTime` > 0.5.
  - `PLAYER_SCRIPT` looks for puzzle / human-check text in every frame for ~60 s (stops once a video exists) and calls `RushFlixProgress.puzzle(host, path, thirdPartyHosts, text)`: no query strings. Java keeps the last 5 in the app's `localStorage` (`rushflix_player_diag`) and, on TVs (leanback), brings the pointer up. Bug reports from Settings → Feedback include them (`src/utils/playerDiag.js`), then the log is cleared. If the host is an ad network, add it to `scripts/adblock-custom.txt`.

- **Resume / start over** (Android only: LG's plain iframe can't seek). Movies: part-watched shows Resume + Start from beginning. Episodes: OK on a part-watched one opens `ResumeDialog` (`[data-nav-trap]` keeps tvNav inside it; Back closes it via `window.__dialogClose` or its key listener). Finished titles always start at 0. `fromStart` passes position 0 to `TVPlayer`. Cineby keeps its own movie position (`vs_mov_{id}` in localStorage) and resumes from it, so `PLAYER_SCRIPT` wipes those keys at document start; the app's saved time (`seek_abs`) is the only resume source. Episodes opened by direct URL don't self-resume.

### Picture-in-picture for movies (`MainActivity.java`)

Phones and tablets only (`pipAllowed()`: API 26+, not `DataFiles.isTv`, PiP feature). `MainActivity` is `supportsPictureInPicture`; while the overlay player is open `updatePip()` sets 16:9 params with auto-enter (Android 12+), older versions enter from `onUserLeaveHint()`. In PiP the server chip, skip bubble and pointer hide. No background play for movies: `onStop()` (window closed, phone locked, app left) sends the overlay `pause`. The YouTube player keeps its own PiP + background play.

### YouTube (shared `rush-youtube-core`)

The YouTube engine (SmartTube's, MIT), the native player and the JS bridge are shared with **Rush-Tube** and live in the `rush-youtube-core` project next to this one. This repo holds a **synced copy**; never edit these files here:

- `android/app/src/main/java/com/rush/youtube/` (`YouTubeBridge` → `window.RushYouTube`, `YouTubePlayerActivity` on SmartTube's ExoPlayer 2.10 fork with SABR, `StreamCache`, `PlaybackService` for phone background play, SABR / DASH error policies)
- `android/app/libs/youtube/` (engine and player `.aar` files, `ENGINE.txt`, `LICENSE-SmartTube.txt`, `LICENSE-ExoPlayer.txt`)
- `android/app/youtube-core.gradle` (engine dependencies, OkHttp 3.12.13 pin, compressed native libs; applied at the end of `build.gradle`)
- `src/youtube-core/youtube.js` (JS helpers)
- `youtube-core.lock` (core version + file hashes)

To change any of it: edit `rush-youtube-core`, bump its `CORE_VERSION`, run `rush-youtube-core\scripts\sync-to-app.ps1 -App <app>` for Rush Flix **and** Rush-Tube, then test both. Rush Flix's own part is the YouTube page (`src/pages/YouTubePage.jsx`), the player's manifest entry (fullUser: turns with a phone, the core keeps it landscape on a TV; picture-in-picture + the `PlaybackService` for phones — the player turns both off on a TV) and the backup rules.

### Phone held upright (`src/utils/layout.js`, `src/styles/phone.css`)

`startLayout()` sets `<html data-layout="portrait|tv">`: **portrait** only for a phone or tablet held upright (not a TV: `RushFlixBridge.isTv()` / webOS). Everything in `phone.css` is scoped to `[data-layout="portrait"]`, so TVs and sideways phones keep the TV layout untouched. Upright: posters 3 + a peek per row (`--tv-card-w`), stacked movie / series pages, Live TV genres and Settings tabs as sideways chip rows, 4 platform logos per row, 44px touch targets; the side menu stays. React reads it with `useLayout()` (Home / Platforms turn off the widening cards). Android: both activities are `fullUser`; `MainActivity` and the YouTube player lock TVs to landscape in code.

### TV navigation (`src/utils/tvNav.js`)
- Row-based: focusables are grouped into rows by vertical centre; Left/Right within a row, Up/Down to the nearest item of the next row.
- **Dropped focus** (`document.activeElement` = body, e.g. as Android hands focus back after the player overlay): the next press resumes on the last focused element (`lastFocused`, a `focusin` tracker) if it's still on the page, else the first page item on screen. It used to take the first focusable on the page, which is Back on a title page (3.4.4).
- **The menu is a side rail (v2.11.0) and its own zone.** Closed it's an icon strip (`--tv-rail-w`); it widens over the page on `:focus-within` / `:hover`. Left from the first item of a page row enters it (on the current page's item), Up/Down move through it, Right returns to the remembered page element (`rememberPageFocus`). Pages with their own key capture (Settings, Live TV) ignore keys while focus is in `.tv-navbar`. Arrow presses already `preventDefault`-ed by a control (genre picker) are left alone.
- **One absolute scroll per press** (`focus({preventScroll:true})` + `scrollMainToShow`): anything on the first screen → top; inside a `.section` / `.library-section` that fits → section top; else minimal. Inner vertical scroll boxes are scrolled too (`scrollInnerToShow`). Rows: `scrollRowToShow` + `applyRowBleed`.
- **Home expanding card** (v2.11.0): a focused Home card widens to the backdrop's 16:9 shape after 350 ms (`MediaCard expandOnFocus` → `CardExpand`); details prefetched after 120 ms (`loadCardExtras`); `pinInRow` keeps it in view frame by frame while it widens. Posters in rows have a fixed height so a narrowing card never pushes rows down.
- **Show More** (v2.11.0): genre rows + Recently Added / Trending / Top Rated → `BrowsePage` (`utils/genreBrowse.js`). Browsing lists show **released titles only** (`utils/release.js`).
- **Movies / Series switch** (v2.11.2, `components/TypeTabs.jsx`, `HomePage.renderTabbedRow`): My Watchlist, Recently Added, You Would Love This, Trending, Top Rated. Each row keeps both lists, deduped up front (`byType`), so flipping a switch never changes the rows below. Show More opens the one-type feed (`TABBED_FEEDS` → `FEEDS.recentlyAddedMovies` …); Watchlist → Library when that type has > 9. Tabs remembered for the session (`homeGenreMemory.tabs`). The two Trending rows became one layout id `trending`; `migrateLayout` (homeLayout.js) converts saved layouts. The switch has `data-no-top-snap`, so Up onto it never jumps the page to the top (see `scrollMainToShow`).

### Update checker (`src/utils/updateChecker.js`)
- Android: native HTTP (`CapacitorHttp.request`). Browser/webOS: `fetch` to **`api.github.com/repos/…/releases/latest`**.
- ⚠️ **Never use `github.com/…/releases.atom`.** It sends no CORS header, so the WebView blocks it. v2.5.0–v2.7.0 shipped with it and the update button never worked.

---

## Tech stack

| Layer | Technology |
|---|---|
| UI | React 18 + Vite 7 |
| TV navigation | Custom row-based D-pad navigation (`tvNav.js`) |
| Animations | [Motion](https://motion.dev/) |
| Android wrapper | [Capacitor 8](https://capacitorjs.com/) (+ `androidx.webkit` for the overlay player) |
| webOS packaging | Pure Node.js IPK builder (`scripts/package-webos.js`) |
| Metadata | [TMDB API](https://developer.themoviedb.org/), [AniList GraphQL](https://anilist.gitbook.io/anilist-apiv2-docs/) |
| Live TV | [iptv-org](https://github.com/iptv-org/iptv) M3U playlists + JSON API |
| Storage | `localStorage` (per profile, no backend) |

---

## Project structure

```
Rush-Flix/
├── src/
│   ├── components/
│   │   ├── TVPlayer.jsx          # Movie/TV player: direct video mode + iframe / native overlay bridge
│   │   ├── LivePlayer.jsx        # Live TV player: HLS + prev/next channel + geo-block hint
│   │   ├── TVNavBar.jsx          # Top navigation (incl. Live TV country/category/language tabs)
│   │   ├── MediaCard.jsx         # Poster card with progress bar + D-pad focus
│   │   ├── SetupScreen.jsx       # First-run TMDB setup (QR pairing / manual entry)
│   │   ├── UpdateDialog.jsx      # Update banner/dialog: APK download+install, IPK link on webOS
│   │   ├── FeedbackSection.jsx   # Settings → Feedback (sent via feedback-relay/ → GitHub Issues; no token in the app)
│   │   ├── SearchModal.jsx       # Full-screen search
│   │   └── TrailerModal.jsx      # YouTube trailer overlay
│   ├── pages/
│   │   ├── HomePage.jsx          # Card rows: Continue Watching, Trending, genres…
│   │   ├── MoviePage.jsx         # Movie detail + player
│   │   ├── TVPage.jsx            # Show detail + episodes + player
│   │   ├── LiveTVPage.jsx        # Live TV grid: search + filters
│   │   ├── LibraryPage.jsx       # Continue Watching, Watchlist, History
│   │   ├── SettingsPage.jsx      # Settings (5 tabs: General, Interface, Data, Live TV, Feedback)
│   │   ├── ProfileSelectPage.jsx # Profiles
│   │   └── PhoneSetupPage.jsx    # Page the phone opens after scanning the QR code
│   ├── utils/
│   │   ├── api.js                # TMDB, Cineby URL + redirect tracking, AniList
│   │   ├── updateChecker.js      # Update check (see notes above)
│   │   ├── m3uParser.js          # Live TV playlists + iptv-org metadata
│   │   ├── tvNav.js              # D-pad navigation
│   │   ├── storage.js            # localStorage helpers + STORAGE_KEYS
│   │   ├── platform.js           # isWebOS / isCapacitorNative
│   │   └── …                     # profiles, homeLayout, dataTransfer (Settings → Data backups), trailerSources, relay
│   └── App.jsx                   # Routing, profiles, back-button handling
├── android/app/src/main/java/com/rushflix/app/
│   ├── MainActivity.java         # Overlay player, PLAYER_SCRIPT, remote keys, back button
│   ├── AdBlocker.java            # Network-level ad/tracker blocking for the overlay player
│   ├── ApkUpdaterPlugin.java     # In-app APK download + install
│   └── TokenRelayServer.java     # Local server for phone QR setup (port 8080, else 8090/8181/8765 — JS asks RushFlixBridge.relayPort(), src/utils/relay.js); QR address from the Wi-Fi/Ethernet network
├── scripts/
│   ├── check-updater.mjs         # Release check (npm run check:updater)
│   ├── update-blocklist.mjs      # Refresh assets/adblock/domains.txt (npm run update:blocklist)
│   ├── adblock-custom.txt        # Our own extra ad domains (merged into the blocklist)
│   └── package-webos.js          # webOS IPK builder
│   (TV banner / icons / splash come from projects/rush-flix-website/brand/build_assets.py)
├── docs/
│   ├── feedback.html             # Feedback web form (GitHub Pages; posts to feedback-relay/)
│   └── DEVELOPMENT.md            # This file
└── appinfo.json                  # webOS manifest
```

## Details kept out of the README (moved 2026-12-11)

The README is a user guide only. Background that used to live there:
- **Ad blocker lists:** HaGeZi Pro, Pop-Up Ads and Threat Intel (mini), plus the FMHY filterlist (`npm run update:blocklist` before each release → `assets/adblock/domains.txt`).
- **Servers:** Cineby first, then Vidrock, VixSrc and VidNest (`src/utils/api.js getServerUrls`); the Android app follows Cineby's address changes by itself.
- **Updater bug in 2.5.0–2.7.0:** their in-app update can't reach GitHub; users on those versions install the latest APK once by hand.
- **LG:** paused from 3.0.0; v2.11.5 is the last IPK. LG's Developer Mode expiry removes the app.

