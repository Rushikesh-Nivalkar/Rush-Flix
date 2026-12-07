// Settings → Data: backup files.
//  - Phone (and a normal browser): Export saves a .json file (Android app: to
//    Downloads, via RushFlixBridge.saveDownload; browser: a normal download),
//    Import opens the file picker.
//  - TV (Android TV / Google TV / Fire TV / LG webOS): TVs can't save or pick
//    files, so they restore from a URL instead — put the file somewhere the TV
//    can reach (e.g. a NAS web share) and type its address.
import { isWebOS } from "./platform";

const bridge = () => (typeof window !== "undefined" ? window.RushFlixBridge : null);

export function deviceKind() {
  if (isWebOS) return "tv";
  const b = bridge();
  if (b && typeof b.isTv === "function") {
    try { return b.isTv() ? "tv" : "phone"; } catch { /* fall through */ }
  }
  return b ? "phone" : "web";
}

export const todayStamp = () => new Date().toISOString().slice(0, 10);

// Save a JSON file. Resolves to where it went ("Downloads/…") or throws.
export async function saveJsonFile(name, obj) {
  const text = JSON.stringify(obj, null, 2);
  const b = bridge();
  if (b && typeof b.saveDownload === "function") {
    const res = JSON.parse(b.saveDownload(name, text) || "{}");
    if (!res.ok) throw new Error(res.error || "Could not save the file.");
    return res.where;
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "your Downloads folder";
}

export function readJsonFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try { resolve(JSON.parse(reader.result)); } catch { reject(new Error("That file isn't a Rush Flix backup.")); }
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsText(file);
  });
}

// Load JSON from a URL. The Android app fetches natively (RushFlixBridge.fetchText),
// so a plain NAS web share works without CORS headers or https.
let fetchSeq = 0;
export function fetchJsonFromUrl(url) {
  const u = (url || "").trim();
  if (!/^https?:\/\//i.test(u)) return Promise.reject(new Error("Enter a full address starting with http:// or https://"));
  const b = bridge();
  const parse = (text) => {
    try { return JSON.parse(text); } catch { throw new Error("That address didn't return a Rush Flix backup file."); }
  };
  if (b && typeof b.fetchText === "function") {
    return new Promise((resolve, reject) => {
      const id = `f${Date.now()}_${++fetchSeq}`;
      const done = window.__rfFetchDone = window.__rfFetchDone || {};
      const timer = setTimeout(() => { delete done[id]; reject(new Error("The address didn't answer in time.")); }, 25000);
      done[id] = (ok, body) => {
        clearTimeout(timer);
        delete done[id];
        if (!ok) { reject(new Error(body || "Could not load that address.")); return; }
        try { resolve(parse(body)); } catch (e) { reject(e); }
      };
      b.fetchText(u, id);
    });
  }
  return fetch(u, { cache: "no-store" })
    .then((r) => { if (!r.ok) throw new Error(`The address answered with an error (HTTP ${r.status}).`); return r.text(); })
    .then(parse, (e) => { throw e instanceof Error && e.message.startsWith("The address") ? e : new Error("Could not load that address."); });
}

// ── Full backup ───────────────────────────────────────────────────────────────
// Everything Rush Flix keeps on this device (all profiles: settings, watchlist,
// history, progress, sources), except the TMDB token and throw-away caches.
const PREFIX = "rushflix_";
const SKIP = (key) => key === `${PREFIX}apikey` || /cache/i.test(key) || key === `${PREFIX}player_diag`;

export function collectBackupData(ls = localStorage) {
  const data = {};
  for (let i = 0; i < ls.length; i++) {
    const key = ls.key(i);
    if (key && key.startsWith(PREFIX) && !SKIP(key)) data[key] = ls.getItem(key);
  }
  return data;
}

// Replaces this device's Rush Flix data with the backup (keeps its TMDB token).
export function restoreBackupData(data, ls = localStorage) {
  if (!data || typeof data !== "object") throw new Error("That file isn't a Rush Flix backup.");
  const entries = Object.entries(data).filter(([k, v]) => k.startsWith(PREFIX) && !SKIP(k) && typeof v === "string");
  if (!entries.length) throw new Error("That backup is empty.");
  const old = [];
  for (let i = 0; i < ls.length; i++) {
    const key = ls.key(i);
    if (key && key.startsWith(PREFIX) && !SKIP(key)) old.push(key);
  }
  old.forEach((k) => ls.removeItem(k));
  entries.forEach(([k, v]) => ls.setItem(k, v));
  return entries.length;
}

export function makeBackup() {
  return { app: "rush-flix", kind: "backup", version: 2, exportedAt: new Date().toISOString(), data: collectBackupData() };
}

// ── Watchlist ─────────────────────────────────────────────────────────────────
// Stored per profile as { "<movie|tv>_<id>": item } plus an order list.
export function normalizeWatchlist(file) {
  const raw = file?.watchlist;
  let saved = null;
  if (Array.isArray(raw)) {
    saved = {};
    raw.forEach((it) => {
      if (it && it.id != null) saved[`${it.media_type === "tv" ? "tv" : "movie"}_${it.id}`] = it;
    });
  } else if (raw && typeof raw === "object") {
    saved = raw;
  }
  if (!saved) throw new Error("That file isn't a Rush Flix watchlist.");
  const keys = Object.keys(saved);
  const order = Array.isArray(file.order) ? file.order.filter((k) => saved[k]) : [];
  keys.forEach((k) => { if (!order.includes(k)) order.push(k); });
  return { saved, order };
}
