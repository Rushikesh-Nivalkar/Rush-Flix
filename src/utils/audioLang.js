// Movie / series page "Audio" picker (Android app only).
// The app checks, hidden in the background, which audio languages the stream really
// has (RushFlixBridge.probeAudio → AudioProbe.java) and the player starts in the one
// picked (RushFlixBridge.setAudioLang). No languages found / not Android → no picker.

const CACHE_KEY = "rushflix_audioCache"; // "Cache" in the name: left out of backups
const CHOICE_KEY = "rushflix_audioChoice";
const TTL = 3 * 24 * 3600 * 1000;
const KEEP_ORIGINAL = ["en", "hi", "mr"];

export const canProbeAudio = () => typeof window !== "undefined" && typeof window.RushFlixBridge?.probeAudio === "function";

// Default: the title's own language when it's English, Hindi or Marathi; else English.
// With a known list: only a language that's actually there.
export function defaultAudio(original, available = null) {
  const pref = KEEP_ORIGINAL.includes(original) ? original : "en";
  if (!available || !available.length) return pref;
  if (available.includes(pref)) return pref;
  if (available.includes("en")) return "en";
  return available.includes(original) ? original : available[0];
}

const FALLBACK_NAMES = { en: "English", hi: "Hindi", mr: "Marathi", ta: "Tamil", te: "Telugu", ml: "Malayalam", kn: "Kannada",
  bn: "Bengali", es: "Spanish", fr: "French", de: "German", it: "Italian", ja: "Japanese", ko: "Korean", zh: "Chinese", pt: "Portuguese", ru: "Russian" };
export function languageName(code) {
  try {
    const n = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    if (n && n !== code) return n;
  } catch { /* old webview */ }
  return FALLBACK_NAMES[code] || code.toUpperCase();
}

const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "{}"); } catch { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

export function cachedAudio(key) {
  const hit = read(CACHE_KEY)[key];
  // "Nothing found" may be a one-off (slow network, a check page): retry sooner.
  const ttl = hit?.codes?.length ? TTL : 6 * 3600 * 1000;
  return hit && Date.now() - hit.at < ttl ? hit.codes : null;
}

export function getAudioChoice(key) { return read(CHOICE_KEY)[key] || null; }
export function setAudioChoice(key, code) {
  const c = read(CHOICE_KEY);
  c[key] = code;
  const keys = Object.keys(c);
  if (keys.length > 300) delete c[keys[0]];
  write(CHOICE_KEY, c);
}

let seq = 0;
// Resolves to the stream's audio language codes (["en","hi"]), [] if none found.
export function probeAudio(key, url) {
  const hit = cachedAudio(key);
  if (hit) return Promise.resolve(hit);
  if (!canProbeAudio() || !url) return Promise.resolve([]);
  return new Promise((resolve) => {
    const id = `a${Date.now()}_${++seq}`;
    const done = window.__rfAudioDone = window.__rfAudioDone || {};
    const finish = (csv) => {
      clearTimeout(timer);
      delete done[id];
      const codes = [...new Set(String(csv || "").split(",").filter((c) => /^[a-z]{2}$/.test(c)))];
      const cache = read(CACHE_KEY);
      cache[key] = { at: Date.now(), codes };
      const keys = Object.keys(cache);
      if (keys.length > 300) delete cache[keys[0]];
      write(CACHE_KEY, cache);
      resolve(codes);
    };
    const timer = setTimeout(() => { delete done[id]; resolve([]); }, 45000);
    done[id] = finish;
    try { window.RushFlixBridge.probeAudio(url, id); } catch { clearTimeout(timer); resolve([]); }
  });
}

export function cancelAudioProbe() {
  try { window.RushFlixBridge?.cancelAudioProbe?.(); } catch { /* older app */ }
}
