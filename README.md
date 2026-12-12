<p align="center"><img src="src/assets/brand/rushflix-lockup.png" alt="Rush Flix" width="360"></p>

# Rush Flix

[![Latest release](https://img.shields.io/github/v/release/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest)
[![Issues](https://img.shields.io/github/issues/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](https://github.com/Rushikesh-Nivalkar/Rush-Flix/issues)
[![License](https://img.shields.io/github/license/Rushikesh-Nivalkar/Rush-Flix?style=for-the-badge)](LICENSE)

**A Netflix-style app for your TV and phone.** Browse movies and shows, pick up where you left off, watch Live TV and ad-free YouTube, all with your TV remote or your fingers.

> **For personal/educational use only.** Rush Flix does not host, store, or distribute any video. All playback comes from third-party players. See the [Legal Disclaimer](#legal-disclaimer).

---

## Which devices?

| Device | Supported |
|---|---|
| Android TV / Google TV (Sony, TCL, Hisense, Philips and others) | ✅ |
| Chromecast with Google TV, Nvidia Shield, Amazon Fire TV | ✅ |
| Android phones and tablets (Android 7.0 or newer) | ✅ |
| LG Smart TVs (webOS) | ⏸️ Paused (see [LG](#lg-smart-tvs)) |
| Samsung (Tizen), Roku, Apple TV, iPhone | ❌ |

**Not sure which TV you have?** Open **Settings → About** on the TV. If it says *Android TV* or *Google TV*, you're good.

---

## Before you start: your free TMDB token

Rush Flix gets its movie and show information from [TMDB](https://www.themoviedb.org/). Everyone needs their own free token (about 5 minutes, on a phone or computer):

1. Create a free account at [themoviedb.org/signup](https://www.themoviedb.org/signup) and confirm your email.
2. Open [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) and request an API key (**Developer**, personal use; e.g. *Rush Flix, personal TV app*).
3. Copy the **API Read Access Token**: the **long** one starting with `eyJ…` (not the short API Key).

---

## Install

**On a TV (Android TV, Google TV, Chromecast, Shield, Fire TV)**

1. Install **Downloader** (by AFTVnews) from the TV's app store.
2. Allow it to install apps (Settings → Apps / System → **Install unknown apps** → Downloader → Allow). Can't find it? Android asks during the install.
3. In Downloader, enter `github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest` and press **Go**.
4. Under **Assets** pick **`Rush-Flix_V….apk`** and choose **Install**.

**On a phone**

1. Open the [latest release](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/latest) on the phone and tap **`Rush-Flix_V….apk`** under **Assets**.
2. Open the file and tap **Install** (allow your browser to install apps if asked).

## Set up

1. Open Rush Flix. It shows **Connect to TMDB** with a **QR code**.
2. Scan it with your phone (same Wi-Fi as the TV), paste your token on the page that opens, and send. The TV carries on by itself. Prefer typing? Choose **Enter Manually**.
3. Create a **profile** for each person: history and lists stay separate.

## Updating

Rush Flix tells you when there's a new version (a banner on Home, or **Settings → General → Check for updates**) and installs it inside the app. Your profiles and history are kept. **Never uninstall to update:** that deletes them.

---

## Using Rush Flix

**With a TV remote:** OK = play/pause · Left/Right = 10 s back/forward · Rewind/Fast-forward = 30 s · Up/Down = the player's buttons (subtitles, quality) · Back = leave the player. Press Left at the start of a row to open the menu.

**On a phone:** hold it upright for the phone layout, sideways for the full TV layout (turn on Auto-rotate). While a movie plays, **double-tap** the right side to jump 10 s forward, the left side to go 10 s back. Press **Home** while it plays and it shrinks into a small floating window; it pauses when you lock the phone or close the window.

**If a puzzle appears before a video** ("Drag the slider to fit the puzzle"): on a TV, press an arrow for the red pointer, move it onto the slider, press OK to grab, hold Right to drag, OK to let go. Or switch server (Back while it loads). Then send a Bug Report from Settings → Feedback.

## What Rush Flix does

- **Browse & search** movies and shows with posters, ratings, cast and trailers; anime gets extra details from [AniList](https://anilist.co/).
- **Home that keeps up with you:** **Continue Watching** shows what you watched most recently first, and titles you've already watched (or started) drop out of the other rows. A finished series comes back when a new season arrives, opening on its first new episode.
- **Watch in Order:** every movie and series page shows the rest of its franchise in release order.
- **Audio language:** pick the audio for each movie or series (next to Watch and Trailer). It's remembered per title and plays straight away in that language when the stream has it.
- **Platforms:** Netflix, Prime Video, Disney+, Apple TV+, HBO Max and more by logo, each with its Top 10 and genres.
- **Backup servers:** if a title won't start, Rush Flix tries the next server by itself, always in the same order (Cineby first). Change server any time (TV: Back while loading or hold Down; phone: tap the server label). A server you pick stays on: it isn't skipped.
- **Pick up where you left off**, to the second, with a Watchlist and History per profile; autoplay of the next episode, with *Are you still watching?* after three.
- **YouTube, ad-free:** Home, Search, Shorts, Music, Gaming, News, Sports, Live and Kids. Optionally sign in for your Subscriptions and Library. Up to 1080p, original audio, sponsors skipped. On a phone: double-tap to skip, a floating window and background play.
- **Live TV** from free [iptv-org](https://github.com/iptv-org/iptv) channels, by country, genre and language.
- **Built-in ad blocker** for pop-ups, fake "confirm you're not a robot" QR codes and known scam sites.
- **Parental limit**, **your own Home row order** (Settings → Interface), and **Feedback** from the app (Settings → Feedback, or scan the QR to send from your phone).

## What it can't do

- No downloads or casting.
- Some titles won't play: streaming exclusives often have no working stream, and new releases take a while.
- Videos come from third-party players. If they're all down, nothing plays until one is back.
- Audio languages and subtitles depend on what the stream offers; most titles only have their original audio.
- Live TV channels are often region-locked; there's no TV guide or recording.
- Everything stays on the device: no cloud account, and uninstalling deletes your profiles.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| **"Invalid token"** | You copied the short API Key: copy the long `eyJ…` **Read Access Token**. |
| **QR scanned but nothing happens** | Phone and TV must be on the same Wi-Fi. The QR expires after 10 minutes: show a new one, or use **Enter Manually**. |
| **"App not installed"** | Install the new APK over the old app; don't uninstall first. |
| **A title won't play** | Try another server or try later; it may not be available yet. |
| **A "Confirm you're not a robot" QR box appears** | It's a scam ad: **never scan it**. Update the app; if it still shows, send Feedback. |
| **YouTube stops when the phone locks** | Settings → Apps → Rush Flix → Battery → **Unrestricted**. |
| **The app doesn't turn with my phone** | Turn on **Auto-rotate** in the phone's quick settings. TVs always stay landscape. |
| **Live TV channel won't load** | It's probably region-locked (the app shows the country). |

Still stuck? **Settings → Feedback** in the app, or open an [issue](https://github.com/Rushikesh-Nivalkar/Rush-Flix/issues).

## LG Smart TVs

LG builds are paused. If Rush Flix is already on your LG TV it keeps working as it is ([v2.11.5](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/tag/v2.11.5) is the last LG version); ignore "update available" messages there.

---

**What's new:** see the [Releases page](https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases). **Developers:** building, project structure and release process are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Legal Disclaimer

Rush Flix is a personal project intended for **educational and private use only**.

- Rush Flix does **not** host, store, cache, or distribute any video content
- All video streams come from **third-party players** that Rush Flix has no affiliation with
- Responsibility for the legality of streamed content rests entirely with that third-party service and the end user
- Streaming copyrighted content without authorisation may be illegal in your country
- This project is **not affiliated** with Netflix, TMDB, LG, Google, YouTube, or any streaming service

The author provides this code for educational purposes. **Use at your own risk.**

## Acknowledgements

- [TMDB](https://www.themoviedb.org/): movie and TV metadata
- [AniList](https://anilist.co/): anime metadata
- [Wikidata](https://www.wikidata.org/): franchise order for Watch in Order
- [iptv-org](https://github.com/iptv-org/iptv): free Live TV channel lists
- [HaGeZi DNS Blocklists](https://github.com/hagezi/dns-blocklists) (GPL-3.0) and the [FMHY Filterlist](https://github.com/fmhy/FMHYFilterlist): the built-in ad, pop-up and unsafe-site lists
- [StreamBert](https://github.com/truelockmc/streambert): original inspiration and architecture reference
- [SmartTube](https://github.com/yuliskov/SmartTube) (MIT, © yuliskov): the ad-free YouTube engine (licence: [android/app/libs/youtube/LICENSE-SmartTube.txt](android/app/libs/youtube/LICENSE-SmartTube.txt))
- [ExoPlayer](https://github.com/google/ExoPlayer) (Apache 2.0, © Google): the YouTube player, in [SmartTube's version](https://github.com/yuliskov/SmartTube/tree/master/exoplayer-amzn-2.10.6) (licence: [android/app/libs/youtube/LICENSE-ExoPlayer.txt](android/app/libs/youtube/LICENSE-ExoPlayer.txt))
- [SponsorBlock](https://sponsor.ajay.app/): community-marked sponsor segments skipped in YouTube videos
