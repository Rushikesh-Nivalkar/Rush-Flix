// "Show More" grids: the home genre rows and the Recently Added / Trending /
// Top Rated rows open a full, paged grid (BrowsePage). Paging + a session cache
// so opening a title and pressing Back returns to the same spot.

import { todayISO, onlyReleased } from "./release";

// TMDB refuses list pages above 500.
export const MAX_DISCOVER_PAGES = 500;

// Only what the platform includes (subscription, free or with ads) — not titles
// it merely rents or sells.
const providerQuery = (provider) => provider
  ? `&with_watch_providers=${encodeURIComponent(provider.id)}&watch_region=${encodeURIComponent(provider.region)}` +
    "&with_watch_monetization_types=flatrate%7Cfree%7Cads"
  : "";

// Same sort/filter as the home genre rows, so the grid starts with the row's titles.
// Released titles only (TMDB filters by date, so pages stay full).
// provider = { id, region } limits it to one platform (Platforms page).
export function discoverPath(type, genreId, page, today = todayISO(), provider = null) {
  const kind = type === "tv" ? "tv" : "movie";
  const dateField = kind === "tv" ? "first_air_date.lte" : "primary_release_date.lte";
  return `/discover/${kind}?with_genres=${encodeURIComponent(genreId)}` +
    `&sort_by=vote_average.desc&vote_count.gte=100&${dateField}=${today}${providerQuery(provider)}&page=${page}`;
}

// A platform's Top 10: most popular released titles on it right now.
// vote_count.gte keeps out obscure entries with a popularity spike.
export function platformTopPath(type, provider, today = todayISO()) {
  const kind = type === "tv" ? "tv" : "movie";
  const dateField = kind === "tv" ? "first_air_date.lte" : "primary_release_date.lte";
  return `/discover/${kind}?sort_by=popularity.desc&vote_count.gte=20&${dateField}=${today}` +
    `${providerQuery(provider)}&page=1`;
}

// Fixed home rows that can be opened in full. Sources match the row's own fetch
// (HomePage / App), so the grid starts with what the row showed.
export const FEEDS = {
  recentlyAdded: {
    title: "Recently Added",
    sub: "New in cinemas and series on air now",
    sources: [{ type: "movie", path: "/movie/now_playing" }, { type: "tv", path: "/tv/on_the_air" }],
  },
  trendingMovies: {
    title: "Trending Movies",
    sub: "Most watched this week",
    sources: [{ type: "movie", path: "/trending/movie/week" }],
  },
  trendingTV: {
    title: "Trending Series",
    sub: "Most watched this week",
    sources: [{ type: "tv", path: "/trending/tv/week" }],
  },
  topRated: {
    title: "Top Rated",
    sub: "Highest rated movies and series",
    sources: [{ type: "movie", path: "/movie/top_rated" }, { type: "tv", path: "/tv/top_rated" }],
  },
  // One type each: Show More from Home rows with a Movies / Series switch.
  recentlyAddedMovies: {
    title: "Recently Added Movies",
    sub: "New in cinemas",
    sources: [{ type: "movie", path: "/movie/now_playing" }],
  },
  recentlyAddedTV: {
    title: "Recently Added Series",
    sub: "Series on air now",
    sources: [{ type: "tv", path: "/tv/on_the_air" }],
  },
  topRatedMovies: {
    title: "Top Rated Movies",
    sub: "Highest rated movies",
    sources: [{ type: "movie", path: "/movie/top_rated" }],
  },
  topRatedTV: {
    title: "Top Rated Series",
    sub: "Highest rated series",
    sources: [{ type: "tv", path: "/tv/top_rated" }],
  },
};

// Home rows with a Movies / Series switch → the Show More feed for each tab.
export const TABBED_FEEDS = {
  recentlyAdded: { movie: "recentlyAddedMovies", tv: "recentlyAddedTV" },
  trending: { movie: "trendingMovies", tv: "trendingTV" },
  topRated: { movie: "topRatedMovies", tv: "topRatedTV" },
};

const kindOf = (type) => (type === "tv" ? "tv" : "movie");
const itemKey = (i, fallback) => `${kindOf(i.media_type || fallback)}_${i.id}`;

// browse = { kind: "genre", type, genreId, genreName, provider? } | { kind: "feed", feed }
// provider = { id, name, region } (Platforms page genre rows)
export function browseSources(browse) {
  if (browse?.kind === "feed") return FEEDS[browse.feed]?.sources || [];
  const kind = kindOf(browse?.type);
  // The released-only date filter stays in the path; &page is re-added per page.
  return [{ type: kind, path: discoverPath(kind, browse?.genreId, 1, todayISO(), browse?.provider).replace(/&page=1$/, "") }];
}

export function browseTitle(browse) {
  if (browse?.kind === "feed") {
    const f = FEEDS[browse.feed];
    return { title: f?.title || "", sub: f?.sub || "", noun: f?.title || "" };
  }
  const label = `${browse?.genreName || ""} ${browse?.type === "tv" ? "Series" : "Movies"}`.trim();
  const on = browse?.provider?.name ? ` on ${browse.provider.name}` : "";
  return { title: label + on, sub: "Top rated first", noun: label + on };
}

const pagePath = (path, page) => `${path}${path.includes("?") ? "&" : "?"}page=${page}`;

// Alternate items from several lists (movie, series, movie, …), like the home rows.
export function interleave(lists) {
  const out = [];
  const n = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < n; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

// Appends a page of results, tagging media_type and dropping titles already
// shown (TMDB pages can repeat a title when rankings shift between requests).
// Movies and series can share an id, so the key includes the type.
export function mergeResults(existing, results, type) {
  const seen = new Set(existing.map((i) => itemKey(i, type)));
  const added = [];
  for (const r of results || []) {
    if (!r || r.id == null) continue;
    const k = itemKey(r, type);
    if (seen.has(k)) continue;
    seen.add(k);
    added.push({ ...r, media_type: kindOf(r.media_type || type) });
  }
  return added.length ? existing.concat(added) : existing;
}

export function lastPage(totalPages) {
  const n = Number(totalPages) || 1;
  return Math.max(1, Math.min(n, MAX_DISCOVER_PAGES));
}

// Fetch page N of every source, tag types, interleave. totalPages = the longest source.
export async function fetchBrowsePage(browse, page, fetcher) {
  const sources = browseSources(browse);
  const pages = await Promise.all(sources.map((s) =>
    fetcher(pagePath(s.path, page))
      .then((d) => ({ items: (d.results || []).map((r) => ({ ...r, media_type: s.type })), total: d.total_pages }))
      .catch((e) => (sources.length > 1 ? { items: [], total: 0, error: e } : Promise.reject(e)))));
  if (pages.length && pages.every((p) => p.error)) throw pages[0].error;
  return {
    // Released titles only (Recently Added / Trending can include upcoming ones).
    results: onlyReleased(interleave(pages.map((p) => p.items))),
    totalPages: lastPage(Math.max(...pages.map((p) => Number(p.total) || 0))),
  };
}

// ── Session state (cleared on app restart) ───────────────────────────────────
const _browse = new Map(); // key → { items, page, totalPages, focusIdx }
const MAX_KEPT = 6;

export const browseKey = (type, genreId, providerId) =>
  `${kindOf(type)}_${genreId}${providerId != null ? `_p${providerId}` : ""}`;
export const browseKeyFor = (browse) =>
  browse?.kind === "feed" ? `feed_${browse.feed}` : browseKey(browse?.type, browse?.genreId, browse?.provider?.id);

export function getBrowseState(key) {
  return _browse.get(key) || null;
}

export function saveBrowseState(key, state) {
  _browse.delete(key);
  _browse.set(key, state);
  while (_browse.size > MAX_KEPT) _browse.delete(_browse.keys().next().value);
}

// Home remembers the picked genres and which "Show More" tile to refocus on Back.
// tabs: Movies / Series pick per switch row ({ recentlyAdded: "movie", … }).
const _home = { movieGenreId: null, tvGenreId: null, focusShowMore: null, tabs: {} };
export const homeGenreMemory = _home;

// Platforms page (session): picked genres and Top 10 tab (shared by all
// platforms), and where to put focus after Back.
export const platformMemory = { movieGenreId: null, tvGenreId: null, topType: "movie", returnFocus: null };
