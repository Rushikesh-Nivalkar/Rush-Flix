// YouTube inside Rush Flix — Android app only. The work is done natively by
// SmartTube's engine (MIT; android/app/libs/youtube, YouTubeBridge.java): it
// talks to YouTube directly, so there are no ads. LG / browser: not available.

export const youtubeAvailable = () => typeof window !== "undefined" && !!window.RushFlixYouTube;

let seq = 0;
function call(method, ...args) {
  return new Promise((resolve, reject) => {
    const bridge = typeof window !== "undefined" ? window.RushFlixYouTube : null;
    if (!bridge || typeof bridge[method] !== "function") {
      reject(new Error("YouTube is available in the Rush Flix Android app."));
      return;
    }
    const id = `y${Date.now()}_${++seq}`;
    const done = window.__rfYt = window.__rfYt || {};
    const timer = setTimeout(() => { delete done[id]; reject(new Error("YouTube didn't answer in time.")); }, 60000);
    done[id] = (ok, body) => {
      clearTimeout(timer);
      delete done[id];
      if (!ok) { reject(new Error(body || "Something went wrong with YouTube.")); return; }
      try { resolve(JSON.parse(body)); } catch { reject(new Error("Unexpected answer from YouTube.")); }
    };
    try { bridge[method](...args, id); } catch (e) { clearTimeout(timer); delete done[id]; reject(e); }
  });
}

// Each resolves to rows: [{ title, items: [{ videoId, title, author, thumb, durationMs, live, channelId }] }]
export const ytHome = () => call("home");
export const ytTrending = () => call("trending");
export const ytSearch = (query) => call("search", String(query || "").trim());
// Signed in only (same row shape).
export const ytSubscriptions = () => call("subscriptions");
export const ytHistory = () => call("history");
export const ytLibrary = () => call("library"); // Watch Later, Liked, playlists
// Topic sections: shorts | music | gaming | news | sports | live | kids | channels (signed in).
// Channel items come as { kind: "channel", channelId, title, author, thumb }.
export const ytSection = (name) => call("section", String(name));
export const ytChannel = (channelId) => call("channel", String(channelId));

// Account: { signed, accounts: [{ id, name, email, avatar, selected }] }
export const ytAccount = () => call("account");
export const ytSelectAccount = (accountId) => call("selectAccount", Number(accountId));
export const ytSignOut = () => call("signOut");

// TV-code sign-in. onEvent gets { type: "code", code, url, qr } (the code can be
// renewed while waiting), then { type: "signed" } or { type: "error", message }.
// Returns a cancel function.
export function ytSignIn(onEvent) {
  const bridge = typeof window !== "undefined" ? window.RushFlixYouTube : null;
  if (!bridge || typeof bridge.signInStart !== "function") {
    onEvent({ type: "error", message: "Sign-in is available in the Rush Flix Android app." });
    return () => {};
  }
  const handler = (e) => { if (window.__rfYtSignIn === handler) onEvent(e); };
  window.__rfYtSignIn = handler;
  try { bridge.signInStart(); } catch (e) { onEvent({ type: "error", message: e.message }); }
  return () => {
    if (window.__rfYtSignIn === handler) window.__rfYtSignIn = null;
    try { bridge.signInCancel(); } catch { /* older app */ }
  };
}

export function ytPlay(video) {
  const yt = window.RushFlixYouTube;
  try {
    // playAt also passes YouTube's "% watched" so the player can resume from it.
    if (typeof yt?.playAt === "function") yt.playAt(video.videoId, video.title || "", Math.round(video.percent || 0));
    else yt?.play(video.videoId, video.title || "");
  } catch { /* older app */ }
}

// Shorts: hand the player the whole row so Up / Down moves to the next / previous Short.
export function ytPlayShorts(videos, index) {
  const yt = window.RushFlixYouTube;
  try {
    if (typeof yt?.playShorts === "function") yt.playShorts(JSON.stringify(videos.map((v) => v.videoId)), index);
    else ytPlay(videos[index]);
  } catch { /* older app */ }
}

export function formatDuration(ms) {
  if (!ms || ms <= 0) return "";
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}
