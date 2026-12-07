const M3U_URL      = "https://iptv-org.github.io/iptv/index.m3u";
const COUNTRY_M3U  = (code) => `https://iptv-org.github.io/iptv/countries/${code.toLowerCase()}.m3u`;

const CHANNELS_API   = "https://iptv-org.github.io/api/channels.json";
const GUIDES_API     = "https://iptv-org.github.io/api/guides.json";

const CACHE_TTL = 6 * 60 * 60 * 1000;  // 6h — M3U playlists
const META_TTL  = 24 * 60 * 60 * 1000; // 24h — slowly-changing JSON metadata

// ── In-memory caches ──────────────────────────────────────────────────────────
let _channels = null, _fetchTime = 0, _fetchPromise = null;

const _countryChannels = {}, _countryFetchTimes = {}, _countryFetchPromises = {};

let _channelsMeta = null, _channelsMetaTime = 0, _channelsMetaPromise = null;
let _guides = null, _guidesTime = 0, _guidesPromise = null;

// ── M3U parser ────────────────────────────────────────────────────────────────
export function parseM3U(text) {
  const lines = text.split("\n");
  const channels = [];
  let meta = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith("#EXTINF:")) {
      const name  = (line.match(/,(.+)$/)               || [])[1]?.trim() || "Unknown";
      const logo  = (line.match(/tvg-logo="([^"]+)"/)   || [])[1]         || null;
      const group = (line.match(/group-title="([^"]+)"/) || [])[1]?.trim() || "Uncategorized";
      const tvgId = (line.match(/tvg-id="([^"]+)"/)     || [])[1]         || null;
      const language = (line.match(/tvg-language="([^"]+)"/) || [])[1]?.trim() || "";
      const country  = (line.match(/tvg-country="([^"]+)"/)  || [])[1]?.trim() || "";
      meta = { name, logo, group, tvgId, language, country };
    } else if (line && !line.startsWith("#") && meta) {
      if (line.startsWith("http")) channels.push({ ...meta, url: line });
      meta = null;
    }
  }
  return channels;
}

// ── Genres ────────────────────────────────────────────────────────────────────
// iptv-org puts all of a channel's genres in one group-title, joined with ";"
// ("Animation;Kids;Music"). Each one is its own genre: the channel is listed
// under all of them — never under a combined "Animation;Kids;Music" entry.
const OTHER = "Other";
export function channelGenres(group) {
  const out = [];
  for (const raw of String(group || "").split(";")) {
    const g = raw.trim();
    if (!g) continue;
    const name = /^(uncategorized|undefined|other|none)$/i.test(g) ? OTHER : g.charAt(0).toUpperCase() + g.slice(1).toLowerCase();
    if (!out.includes(name)) out.push(name);
  }
  return out.length ? out : [OTHER];
}

// Most-watched kinds first, niche ones later, then anything unknown A–Z, "Other" last.
export const GENRE_ORDER = [
  "News", "Entertainment", "Movies", "Series", "Sports", "Kids", "Animation", "Music",
  "Documentary", "Comedy", "Family", "Lifestyle", "Cooking", "Travel", "Outdoor", "Science",
  "Education", "Business", "Culture", "Classic", "Religious", "Weather", "Auto", "Shop",
  "Legislative", "Relax", "General",
];
export function orderGenres(genres) {
  const rank = (g) => (g === OTHER ? 2000 : GENRE_ORDER.includes(g) ? GENRE_ORDER.indexOf(g) : 1000);
  return [...new Set(genres)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// ── Languages (country page language picker) ──────────────────────────────────
// The playlists carry no language. iptv-org's feeds.json does, per channel feed
// ("AajTak.in@SD" → ["hin"]). It's ~8 MB, so it's downloaded once per app run
// and only the languages of the chosen country's channels are kept, for a week.
const FEEDS_API = "https://iptv-org.github.io/api/feeds.json";
const LANG_TTL = 7 * 24 * 60 * 60 * 1000;
const langCacheKey = (cc) => `rushflix_liveLangCache_${String(cc).toLowerCase()}`; // "Cache": not in backups
let _feedsPromise = null;
function fetchFeeds() {
  if (!_feedsPromise) {
    _feedsPromise = fetch(FEEDS_API)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .catch((e) => { _feedsPromise = null; throw e; });
  }
  return _feedsPromise;
}

// Resolves to { [tvgId]: ["hin", "eng"] } for the given channels.
export async function channelLanguages(countryCode, channels) {
  try {
    const hit = JSON.parse(localStorage.getItem(langCacheKey(countryCode)) || "null");
    if (hit && Date.now() - hit.at < LANG_TTL && hit.map) return hit.map;
  } catch { /* no cache */ }
  const feeds = await fetchFeeds();
  const byFeed = new Map(), byChannel = new Map();
  for (const f of feeds) {
    const langs = (f.languages || []).filter((l) => l && l !== "und");
    byFeed.set(`${f.channel}@${f.id}`, langs);
    if (f.is_main || !byChannel.has(f.channel)) byChannel.set(f.channel, langs);
  }
  const map = {};
  for (const c of channels) {
    if (!c.tvgId) continue;
    const langs = byFeed.get(c.tvgId) || byChannel.get(c.tvgId.split("@")[0]);
    if (langs?.length) map[c.tvgId] = langs;
  }
  try { localStorage.setItem(langCacheKey(countryCode), JSON.stringify({ at: Date.now(), map })); } catch { /* full */ }
  return map;
}

const LANG_NAMES = { hin: "Hindi", eng: "English", tam: "Tamil", tel: "Telugu", mal: "Malayalam", kan: "Kannada",
  ben: "Bengali", mar: "Marathi", guj: "Gujarati", pan: "Punjabi", urd: "Urdu", ori: "Odia", ory: "Odia",
  asm: "Assamese", bho: "Bhojpuri", kok: "Konkani", gom: "Konkani", nep: "Nepali", spa: "Spanish", fra: "French",
  deu: "German", ita: "Italian", por: "Portuguese", ara: "Arabic", zho: "Chinese", jpn: "Japanese", kor: "Korean",
  rus: "Russian", tur: "Turkish" };
// Readable language name, or null when it's not a real language name we can show.
export function languageLabel(code) {
  if (LANG_NAMES[code]) return LANG_NAMES[code];
  try {
    const n = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    if (n && n.toLowerCase() !== code && n !== "root") return n;
  } catch { /* old webOS: no Intl.DisplayNames */ }
  return null;
}

// Channel → its language names (["Hindi", "English"]); [] when unknown.
export function channelLanguageNames(channel, langMap) {
  const out = [];
  for (const code of langMap?.[channel.tvgId] || []) {
    const n = languageLabel(code);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

// Picker entries: languages with at least `min` channels, most channels first;
// everything else (rare or unknown) is "Other". [] when there's nothing to choose.
export const LANG_OTHER = "Other";
export function languageOptions(channels, langMap, min = 3) {
  const count = new Map();
  for (const c of channels) for (const n of channelLanguageNames(c, langMap)) count.set(n, (count.get(n) || 0) + 1);
  const main = [...count.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([l]) => l);
  const hasOther = channels.some((c) => !channelLanguageNames(c, langMap).some((n) => main.includes(n)));
  const opts = hasOther ? [...main, LANG_OTHER] : main;
  return opts.length >= 2 ? opts : [];
}

export function channelInLanguage(channel, langMap, lang, options) {
  if (!lang) return true;
  const names = channelLanguageNames(channel, langMap);
  if (lang === LANG_OTHER) return !names.some((n) => options.includes(n));
  return names.includes(lang);
}

// ── Generic M3U fetcher (shared pattern) ─────────────────────────────────────
function makeMFetcher(cache, times, promises, urlFn) {
  return async function fetchByKey(key) {
    const k = key.toLowerCase();
    if (cache[k] && Date.now() - (times[k] || 0) < CACHE_TTL) return cache[k];
    if (promises[k]) return promises[k];
    promises[k] = fetch(urlFn(k))
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
      .then((text) => { cache[k] = parseM3U(text); times[k] = Date.now(); delete promises[k]; return cache[k]; })
      .catch((err) => { delete promises[k]; throw err; });
    return promises[k];
  };
}

// ── M3U playlist fetchers ─────────────────────────────────────────────────────
export async function fetchChannels() {
  if (_channels && Date.now() - _fetchTime < CACHE_TTL) return _channels;
  if (_fetchPromise) return _fetchPromise;
  _fetchPromise = fetch(M3U_URL)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); })
    .then((text) => { _channels = parseM3U(text); _fetchTime = Date.now(); _fetchPromise = null; return _channels; })
    .catch((err) => { _fetchPromise = null; throw err; });
  return _fetchPromise;
}

export const fetchChannelsByCountry  = makeMFetcher(_countryChannels, _countryFetchTimes, _countryFetchPromises, COUNTRY_M3U);

// ── JSON metadata fetchers ────────────────────────────────────────────────────
// channels.json → Map<tvgId, {is_nsfw, logo, ...}> for enrichment
export async function fetchChannelsMeta() {
  if (_channelsMeta && Date.now() - _channelsMetaTime < META_TTL) return _channelsMeta;
  if (_channelsMetaPromise) return _channelsMetaPromise;
  _channelsMetaPromise = fetch(CHANNELS_API)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => {
      const map = new Map(data.map((c) => [c.id, c]));
      _channelsMeta = map; _channelsMetaTime = Date.now(); _channelsMetaPromise = null;
      return _channelsMeta;
    })
    .catch((err) => { _channelsMetaPromise = null; throw err; });
  return _channelsMetaPromise;
}

// guides.json → Map<channelId, guideEntry> for EPG availability detection
export async function fetchGuidesJson() {
  if (_guides && Date.now() - _guidesTime < META_TTL) return _guides;
  if (_guidesPromise) return _guidesPromise;
  _guidesPromise = fetch(GUIDES_API)
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((data) => {
      const map = new Map();
      for (const g of data) {
        if (!map.has(g.channel)) map.set(g.channel, g);
      }
      _guides = map; _guidesTime = Date.now(); _guidesPromise = null;
      return _guides;
    })
    .catch((err) => { _guidesPromise = null; throw err; });
  return _guidesPromise;
}

// ── Enrichment ────────────────────────────────────────────────────────────────
export function enrichChannels(channels, metaMap) {
  if (!metaMap) return channels;
  return channels.map((ch) => {
    const meta = ch.tvgId ? metaMap.get(ch.tvgId) : null;
    if (!meta) return ch;
    return {
      ...ch,
      isNsfw: meta.is_nsfw || false,
      logo:   ch.logo || meta.logo || null,
    };
  });
}
