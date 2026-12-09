<p align="center"><img src="src/assets/brand/rushflix-lockup.png" alt="Rush Flix" width="360"></p>

# Rush Flix

[![Latest release](https://img.shields.io/github/v/release/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest)
[![Issues](https://img.shields.io/github/issues/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](https://github.com/Rushikesh-Nivalkar/Rush-Flix/issues)
[![License](https://img.shields.io/github/license/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](LICENSE)

**A Netflix-style app for your TV.** Browse trending movies and shows, keep a watchlist, pick up where you left off, watch Live TV and ad-free YouTube, all driven by your TV remote.

> **For personal/educational use only.** Rush Flix does not host, store, or distribute any video. All playback comes from a third-party embed player. See the [Legal Disclaimer](#legal-disclaimer).

**Jump to your TV:** [📺 Android TV / Google TV / phones](#-android-tv-google-tv--android-phones) · [LG Smart TVs: paused](#lg-smart-tvs-webos-paused)

---

## Which TV can I install it on?

| Device | Supported | Instructions |
|---|---|---|
| Android TV / Google TV (Sony, TCL, Hisense, Philips and others) | ✅ | [Android →](#-android-tv-google-tv--android-phones) |
| Chromecast with Google TV, Nvidia Shield | ✅ | [Android →](#-android-tv-google-tv--android-phones) |
| Android phones (Android 7.0 or newer) | ✅ | [Android →](#-android-tv-google-tv--android-phones) |
| LG Smart TVs (webOS) | ⏸️ Paused from v3.0.0 | [LG →](#lg-smart-tvs-webos-paused) |
| Amazon Fire TV | ⚠️ Untested (runs Android, so it may work) | [Android →](#-android-tv-google-tv--android-phones) |
| Samsung (Tizen), Roku, Apple TV | ❌ Not supported | |

**Not sure which you have?** On the TV open **Settings → About** (or **Settings → System → About**). If it mentions *Android TV* or *Google TV*, use the Android section.

---

## Before you start: get your free TMDB token

Rush Flix gets its movie and show information from [TMDB](https://www.themoviedb.org/). Each person needs their own free token. Do this on a phone or computer; it takes about 5 minutes.

1. Create a free account at [themoviedb.org/signup](https://www.themoviedb.org/signup) and confirm your email.
2. Open [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) and request an API key. Choose **Developer** / personal use and fill in the short form. Anything sensible works, e.g. *Application name: Rush Flix, Use: personal TV app*.
3. On the same page, copy the **API Read Access Token**. It's the **long** one, starting with `eyJ…`.
   - ⚠️ Don't copy the short **API Key**. Rush Flix will reject it.

Keep the token handy (e.g. in your phone's notes). You'll paste it during setup.

---

## 📺 Android TV, Google TV & Android phones

### 1. Install

**On a TV (Android TV / Google TV / Chromecast / Shield)**

1. On the TV, open the **Play Store**, search for **Downloader** (by AFTVnews), and install it.
2. Allow Downloader to install apps:
   - **Google TV:** Settings → System → … → Install unknown apps → Downloader → **Allow**
   - **Android TV:** Settings → Apps → Security & restrictions → Unknown sources → **Downloader** on
   - Can't find it? Skip this. Android asks during the install; tap **Settings → Allow**.
3. Open **Downloader**, type this address in the URL box and press **Go**:
   ```
   github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest
   ```
4. Scroll to **Assets** and select **`Rush-Flix_V….apk`**. When it's downloaded, choose **Install**.
5. Open **Rush Flix** from your apps. Downloader offers to delete the APK file afterwards; that's fine.

**On an Android phone**

1. On the phone, open the [latest release](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest) and tap **`Rush-Flix_V….apk`** under **Assets**.
2. Open the downloaded file. If asked, allow your browser to **install unknown apps**, then tap **Install**.
3. Open **Rush Flix**. It always opens in landscape; that's by design.

### 2. Set up

1. On first launch Rush Flix shows **Connect to TMDB** with a **QR code**.
2. Make sure your phone is on the **same Wi-Fi** as the TV, then **scan the QR code** with your phone's camera.
3. A page opens on your phone. **Paste your TMDB token** (see [Before you start](#before-you-start-get-your-free-tmdb-token)) and submit.
4. The TV checks the token and continues on its own. No typing with the remote.
   - Prefer typing? Choose **Enter Manually** on the TV and paste/type the token.
   - "Invalid token"? You probably copied the short API Key. Copy the long `eyJ…` **Read Access Token** instead.
5. **Create a profile:** pick a name and an emoji. Add one per person; watch history and lists are kept separate.
6. You're done. Pick something and press **Watch**.

**Using the remote while watching:** **OK** = play/pause · **Left/Right** = back/forward 10 s · **Rewind/Fast-forward** = 30 s · **Up/Down** = show the player's buttons (subtitles, quality…): move with the arrows, **OK** to choose, **Back** to close · **Back** = leave the player.

**If a puzzle shows before the video** ("Drag the slider to fit the puzzle"): press any arrow for a red pointer (it may already be there; if not, **hold OK** for a second). Until the video starts, the arrows always move the pointer. Move it onto the slider button, press **OK** to grab, tap or hold **Right** to drag (single taps move a tiny step for lining the piece up), **OK** to let go. **Back** hides the pointer. Then please send a Bug Report from Settings → Feedback: it includes which site showed the puzzle.

### 3. Updating

- Rush Flix checks for updates by itself (a banner appears on the Home screen), or go to **Settings → General → Check for updates**.
- Choose update and it downloads and installs **inside the app**. Your profiles, history and watchlist are kept.
- **On version 2.5.0 – 2.7.0?** Those versions' update button doesn't work. Install the latest version once using [step 1](#1-install); it installs over the top and keeps your data. After that, updates work from inside the app.
- ⚠️ **Never uninstall Rush Flix to update.** Uninstalling deletes your profiles and history.

---

## LG Smart TVs (webOS): paused

From **v3.0.0**, Rush Flix concentrates on Android only and LG builds are paused. If you already have Rush Flix on an LG TV, it keeps working as it is (v2.11.5 was the last LG version, still on the [Releases page](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/tag/v2.11.5)), but it won't get new versions for now. An "update available" message on LG has no LG download, so you can ignore it.

---

## What Rush Flix can do

- **Browse & search** trending movies and TV shows, with posters, ratings, cast, trailers and "more like this". Anime gets richer details from [AniList](https://anilist.co/).
- **Platforms.** A menu page listing the streaming platforms (Netflix, Prime Video, Disney+, Apple TV+, HBO Max, Hulu, AMC+, Crunchyroll, JioHotstar and more) by logo. Pick one to see its Top 10 (switch between Movies and Series) and its movies and series by genre. Australian catalogues where the platform is available in Australia, otherwise its home country's (e.g. Hulu: US, JioHotstar: India).
- **Preview without opening.** On the Home page, a title you rest on widens to show its backdrop, cast and description, and a **See trailer** button: on a TV remote press **Down** to reach it and **Enter** to play the trailer right there (Down again goes on to the next list). Browsing lists only show titles that are already released.
- **Backup servers.** If the main player (Cineby) doesn't start a title, the Android app moves to the next server by itself (Vidrock, VixSrc, VidNest) at the same spot. Change server yourself any time: on a TV press **Back** while it's loading, or **hold Down** while it plays; on a phone tap the server label. LG TVs and browsers get a **Server** button.
- **Movies / Series switch.** My Watchlist, Recently Added, You Would Love This, Trending and Top Rated each have a **Movies | Series** switch in their title instead of separate rows, so the Home page is much shorter.
- **Show More on every list.** Home rows show 9 titles. At the end of Recently Added, Trending, Top Rated and the genre rows (Action, Crime…), **Show More** opens the full list of what's shown (movies or series); more load as you scroll down, and Back returns you to the same spot. On Continue Watching and My Watchlist it opens your Library.
- **Pick up where you left off.** Continue Watching remembers the exact second, plus a Watchlist and Watch History.
- **Profiles** for everyone in the house (plus a Guest mode), each with their own progress and lists.
- **TV-first controls:** everything works with the remote, including play/pause, ±10 s skip, an episode list while watching, and a Next Episode button. The menu sits on the left as a slim icon strip: press Left from the start of a row to open it.
- **Resume or start over (Android):** part-watched movies and episodes let you pick up where you left off or start from the beginning.
- **Autoplay next episode (Android):** series keep playing like Netflix. After 3 episodes in a row without touching the remote, the next one waits behind *Are you still watching?*
- **YouTube, ad-free (Android):** a YouTube page in the menu with Home, Search, Shorts, Music, Gaming, News, Sports, Live and Kids. No ads, ever, with or without YouTube Premium. Optionally **sign in** with a code on your phone (yt.be/activate) for your Subscriptions, Channels, Library and History, and switch between accounts. Videos play in up to 1080p and usually start within a few seconds, in the video's original language (not YouTube's dubbed versions). They resume where you stopped, sponsor segments are skipped automatically ([SponsorBlock](https://sponsor.ajay.app/)), and captions (CC) stay on once you turn them on. Remote: **Left/Right** = back/forward 10 s, **OK** = pause, **Up/Down** = the player's buttons (quality, captions); in Shorts **Up/Down** = previous/next Short.
- **YouTube on a phone:** press **Back** or the minimise button and the video shrinks into a floating window (picture-in-picture) while you browse; the sound keeps going with the screen off, with Play / Pause in the notification. Not on TVs.
- **Live TV** from free [iptv-org](https://github.com/iptv-org/iptv) channels: search, filter by country, category or language, hide adult channels, and see the region when a channel is geo-blocked.
- **Parental limit:** hide titles above an age rating.
- **Your Home page:** reorder or hide the Home rows (Settings → Interface).
- **Feedback** straight from the app (Settings → Feedback).

## What it can't do

- **No downloads** or offline viewing.
- **Some titles won't play.** Streaming exclusives (Netflix/Disney+/Amazon originals) often have no working stream, and new releases can take a while to appear.
- **Players are third-party.** Rush Flix plays through Cineby, with Vidrock, VixSrc and VidNest as backups. If all four are down, nothing plays until one is back. The Android app follows Cineby automatically if it moves to a new web address.
- **No single audio-language or quality menu.** That's decided by each player; switching server is the way to try a different language or quality.
- **Subtitles come from the player.** Turn them on with the player's CC button; there are no subtitle settings in the app (and none for your own direct video links).
- **Trailers come from YouTube.** If YouTube won't play one, the app says *No trailer found*.
- **No YouTube quality setting yet:** the player picks the best quality your connection can keep up with (up to 1080p).
- **Ads inside the player:** the Android app (TV, phone, Fire TV) has a built-in ad blocker — pop-ups, ad overlays (like fake "Confirm you're not a robot" QR codes), trackers and known scam or malware sites are blocked. New ad networks appear all the time, so one may occasionally slip through until the next update. On LG TVs and in browsers, ads may still appear.
- **Live TV:** many channels are region-locked (a VPN on your router helps), and there's no TV guide or recording.
- **Data stays on the device.** There's no cloud account; uninstalling deletes your profiles and history.
- **No casting** to other screens.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| **"Invalid token"** during setup | You copied the short API Key. Copy the long `eyJ…` **API Read Access Token**. |
| **QR code scanned but nothing happens** | Phone and TV must be on the **same Wi-Fi**. Or use **Enter Manually**. |
| **"App not installed"** on Android | Don't uninstall first. Install the newer APK over the existing app. If it persists, open an [issue](https://github.com/Rushikesh-Nivalkar/Rush-Flix/issues). |
| **"Could not reach GitHub"** when checking for updates | On 2.5.0–2.7.0 that's a known bug. Install the latest version once by hand ([Android step 1](#1-install)). |
| **A title won't play** | Try again later. The player may not have that title yet, or it may be a streaming exclusive. |
| **A QR code / "Confirm you're not a robot" box appears** | It's a scam ad — **never scan it**. Update to the latest version (it blocks these); if it still appears, report it via Settings → Feedback. |
| **Rush Flix disappeared from my LG TV** | LG's Developer Mode expired. LG builds are [paused](#lg-smart-tvs-webos-paused); v2.11.5 is the last LG version. |
| **YouTube is slow to start or looks blurry** | Update to v3.2.0 or newer: a new YouTube player starts in a few seconds and plays in up to 1080p. |
| **A YouTube video plays in the wrong language** | Update to v3.2.0 or newer: it plays the video's original audio instead of a dubbed version. |
| **Cineby shows "server maintenance" on the TV** | Update to v3.2.0 or newer: an older version could save Cineby's new address without the player part. |
| **YouTube sound stops when the phone locks** | Update to v3.2.0 or newer. If it still stops, set Rush Flix's battery use to **No restrictions** / **Unrestricted** in the phone's Settings → Apps → Rush Flix → Battery. |
| **Live TV channel won't load** | It's probably region-locked (the app shows the country). Try another channel or a VPN. |

Still stuck? Use **Settings → Feedback** in the app or open an [issue](https://github.com/Rushikesh-Nivalkar/Rush-Flix/issues).

---

## What's new

Release notes for every version are on the [Releases page](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases).

## For developers

Building from source, project structure, tech stack and the release process: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

---

## Legal Disclaimer

Rush Flix is a personal project intended for **educational and private use only**.

- Rush Flix does **not** host, store, cache, or distribute any video content
- All video streams come from a **third-party embed player** that Rush Flix has no affiliation with
- Responsibility for the legality of streamed content rests entirely with that third-party service and the end user
- Streaming copyrighted content without authorisation may be illegal in your country
- This project is **not affiliated** with Netflix, TMDB, LG, Google, YouTube, or any streaming service

The author provides this code for educational purposes. **Use at your own risk.**

## Acknowledgements

- [TMDB](https://www.themoviedb.org/): movie and TV metadata
- [AniList](https://anilist.co/): anime metadata
- [iptv-org](https://github.com/iptv-org/iptv): free Live TV channel lists
- [HaGeZi DNS Blocklists](https://github.com/hagezi/dns-blocklists) (GPL-3.0): the ad, pop-up and malware lists built into the Android app (Pro, Pop-Up Ads, Threat Intel mini)
- [FMHY Filterlist](https://github.com/fmhy/FMHYFilterlist): known unsafe and fake streaming sites, also blocked in the Android app
- [StreamBert](https://github.com/truelockmc/streambert): original inspiration and architecture reference
- [SmartTube](https://github.com/yuliskov/SmartTube) (MIT, © yuliskov): inspiration for the ad-free YouTube page, whose engine is built on SmartTube's open-source engine (licence: [android/app/libs/youtube/LICENSE-SmartTube.txt](android/app/libs/youtube/LICENSE-SmartTube.txt))
- [ExoPlayer](https://github.com/google/ExoPlayer) (Apache 2.0, © Google): the YouTube video player, in [SmartTube's version](https://github.com/yuliskov/SmartTube/tree/master/exoplayer-amzn-2.10.6) with YouTube's SABR streaming (licence: [android/app/libs/youtube/LICENSE-ExoPlayer.txt](android/app/libs/youtube/LICENSE-ExoPlayer.txt))
- [SponsorBlock](https://sponsor.ajay.app/): community-marked sponsor segments skipped in YouTube videos
