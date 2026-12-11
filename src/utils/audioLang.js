// Movie / series page "Audio" button (Android app: TV + phone, one APK).
// The viewer picks the audio language per title — a movie, or a whole series (all
// its episodes). Nothing is picked → the title's own (original) language.
// The list is there the moment the page opens. Meanwhile the app checks, hidden in
// the background, which languages the stream really has (RushFlixBridge.probeAudio →
// AudioProbe.java) and marks them. Watch opens the player in the picked language
// (RushFlixBridge.setAudioLang → AudioProbe.AUDIO_HOOK makes it the stream's default
// track); a stream without it plays its default audio and the app says so.

import { getServerUrls } from "./api";

const CACHE_KEY = "rushflix_audioCache"; // "Cache" in the name: left out of backups
const CHOICE_KEY = "rushflix_audioChoice";
const TTL = 3 * 24 * 3600 * 1000;
const MAX_ENTRIES = 300;
const PROBE_JS_TIMEOUT_MS = 45000; // native gives up after 30 s; this is the safety net

// Always offered, in this order, after the title's own language.
export const COMMON_LANGS = [
  "en", "hi", "mr", "ta", "te", "ml", "kn", "bn",
  "es", "fr", "de", "it", "ja", "ko", "zh", "pt", "ru", "ar", "tr",
];

const isCode = (c) => typeof c === "string" && /^[a-z]{2}$/.test(c);

export const canProbeAudio = () => typeof window !== "undefined" && typeof window.RushFlixBridge?.probeAudio === "function";
// The Audio button only makes sense where the player can switch tracks (the Android app).
export const canPickAudio = () => typeof window !== "undefined" && typeof window.RushFlixBridge?.setAudioLang === "function";

// TMDB original_language → our code. TMDB says "cn" for Cantonese; "xx" = no language.
export function originalCode(original) {
  const c = String(original || "").toLowerCase();
  if (c === "cn") return "zh";
  return isCode(c) && c !== "xx" ? c : "en";
}

const FALLBACK_NAMES = { en: "English", hi: "Hindi", mr: "Marathi", ta: "Tamil", te: "Telugu", ml: "Malayalam", kn: "Kannada",
  bn: "Bengali", es: "Spanish", fr: "French", de: "German", it: "Italian", ja: "Japanese", ko: "Korean", zh: "Chinese",
  pt: "Portuguese", ru: "Russian", ar: "Arabic", tr: "Turkish" };
export function languageName(code) {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    if (n && n !== code) return n;
  } catch { /* old webview */ }
  return FALLBACK_NAMES[code] || String(code || "").toUpperCase();
}

// The list in the Audio dialog: the title's own language first, then the usual ones,
// then anything else the stream has. The order never changes while the check runs —
// what's available is shown with marks, buttons don't jump around.
export function languageList(original, found = null) {
  const out = [];
  for (const c of [originalCode(original), ...COMMON_LANGS, ...(found || [])]) {
    if (isCode(c) && !out.includes(c)) out.push(c);
  }
  return out;
}

// Is this language in the stream? "yes" | "no" | "unknown".
// found: null = not checked (yet); [] = the stream has one audio track only (taken
// as the original — it can't be confirmed); ["en","hi"] = its languages.
export function availability(code, found, original) {
  if (!found) return "unknown";
  if (!found.length) return code === originalCode(original) ? "unknown" : "no";
  return found.includes(code) ? "yes" : "no";
}

// Shown over the player when the stream it loaded hasn't got the picked language.
export function missingNotice(picked, found, original) {
  if (!isCode(picked) || availability(picked, found, original) !== "no") return "";
  return `${languageName(picked)} isn't available for this title, playing its default audio`;
}

// Native answer → codes. "" = couldn't check (timeout / no stream) → null;
// "none" = the stream has a single audio track → [].
export function parseFound(csv) {
  const s = String(csv ?? "").trim();
  if (!s) return null;
  if (s === "none") return [];
  return [...new Set(s.split(",").map((c) => c.trim().toLowerCase()).filter(isCode))];
}

const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };
const capped = (obj) => { const keys = Object.keys(obj); if (keys.length > MAX_ENTRIES) delete obj[keys[0]]; return obj; };

// key = "movie_<id>" / "tv_<id>". v:2 entries only — older ones mixed up "one track"
// with "couldn't check".
export function cachedAudio(key) {
  const hit = read(CACHE_KEY)[key];
  if (!hit || hit.v !== 2 || !Array.isArray(hit.codes) || Date.now() - hit.at >= TTL) return null;
  return hit.codes;
}

// Saves what a check (or the real player) found and tells an open page.
export function storeFound(key, codes) {
  if (!key || !Array.isArray(codes)) return;
  const cache = read(CACHE_KEY);
  delete cache[key]; // re-insert at the end: newest last, oldest dropped first
  cache[key] = { v: 2, at: Date.now(), codes };
  write(CACHE_KEY, capped(cache));
  try { window.dispatchEvent(new CustomEvent("rf-audio-found", { detail: { key } })); } catch { /* no window */ }
}

export function getAudioChoice(key) {
  const c = read(CHOICE_KEY)[key];
  return isCode(c) ? c : null;
}
export function setAudioChoice(key, code) {
  if (!isCode(code)) return;
  const c = read(CHOICE_KEY);
  delete c[key];
  c[key] = code;
  write(CHOICE_KEY, capped(c));
}

// One hidden check at a time (the native side drops a running one when a new one
// starts). A page's own check is never replaced by an early one from a poster.
let seq = 0;
let inflight = null; // { key, id, early, promise, settle }

function dropInflight() {
  const f = inflight;
  inflight = null;
  f?.settle(null);
}

// Resolves to the stream's languages ([] = one track), or null if it couldn't be checked.
export function probeAudio(key, url, { early = false } = {}) {
  const hit = cachedAudio(key);
  if (hit) return Promise.resolve(hit);
  if (!canProbeAudio() || !url) return Promise.resolve(null);
  if (inflight?.key === key) {
    if (!early) inflight.early = false; // the page now owns it
    return inflight.promise;
  }
  if (early && inflight && !inflight.early) return Promise.resolve(null);
  dropInflight();

  const id = `a${Date.now()}_${++seq}`;
  const done = window.__rfAudioDone = window.__rfAudioDone || {};
  const entry = { key, id, early };
  entry.promise = new Promise((resolve) => {
    let timer = null;
    entry.settle = (r) => { clearTimeout(timer); delete done[id]; resolve(r); };
    timer = setTimeout(() => { if (inflight === entry) inflight = null; entry.settle(null); }, PROBE_JS_TIMEOUT_MS);
  });
  done[id] = (csv) => {
    if (inflight === entry) inflight = null;
    const codes = parseFound(csv);
    if (codes) storeFound(key, codes);
    entry.settle(codes);
  };
  inflight = entry;
  try {
    window.RushFlixBridge.probeAudio(url, id);
  } catch {
    if (inflight === entry) inflight = null;
    entry.settle(null);
  }
  return entry.promise;
}

// Stops the hidden check — only if it's this title's (a page leaving must not
// stop the check another page / poster started).
export function cancelAudioProbe(key) {
  if (!inflight || (key && inflight.key !== key)) return;
  dropInflight();
  try { window.RushFlixBridge?.cancelAudioProbe?.(); } catch { /* older app */ }
}

export const audioKey = (item) => `${item?.media_type === "tv" ? "tv" : "movie"}_${item?.id}`;

// The player URL the check loads: the first server for the movie / the episode
// Watch would start (series: the resume episode, else S1E1 — one result per show).
export function probeUrlFor(type, id, season = 1, episode = 1) {
  if (!id) return null;
  return (type === "tv" ? getServerUrls("tv", id, season, episode) : getServerUrls("movie", id))[0]?.url || null;
}

// A poster the remote rests on gets its check early, so its page opens with the
// marks already there. Never replaces a page's own check.
export function prefetchAudio(item) {
  if (!canProbeAudio() || !item?.id) return;
  const key = audioKey(item);
  if (cachedAudio(key) || inflight?.key === key) return;
  const tv = item.media_type === "tv";
  probeAudio(key, probeUrlFor(tv ? "tv" : "movie", item.id, item.season ?? 1, item.episode ?? 1), { early: true });
}
