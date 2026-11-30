// ── Home Page Layout Utilities ────────────────────────────────────────────────
// Shared between SettingsPage (editing) and HomePage (reading).

import { storage } from "./storage";

export const HOME_ROWS = [
  { id: "continue",      label: "Continue Watching" },
  { id: "watchlist",     label: "My Watchlist" },
  { id: "recentlyAdded", label: "Recently Added" },
  { id: "sharedLibrary", label: "Shared Library" },
  { id: "personalMedia", label: "Personal Media" },
  { id: "publicDomain",  label: "Free to Watch" },
  { id: "friendsMedia",  label: "Friends' Picks" },
  { id: "similar",       label: "You Would Love This" },
  { id: "trending",      label: "Trending" },
  { id: "topRated",      label: "Top Rated" },
  { id: "genreMovies",      label: "Movies" },
  { id: "genreSeries",      label: "Series" },
  { id: "jsonCatalogue",    label: "My Catalogue" },
];

const DEFAULT_ROW_ORDER = HOME_ROWS.map((r) => r.id);
const DEFAULT_ROW_VISIBLE = Object.fromEntries(
  HOME_ROWS.map((r) => [r.id, r.id !== "publicDomain"]),
);

// v2.11.2: "Trending Movies" + "Trending Series" became one "Trending" row
// (Movies / Series switch). A saved layout keeps its place (where the first of
// the two was) and stays shown if either was shown.
const OLD_TRENDING = ["trendingMovies", "trendingTV"];

export function migrateLayout(savedOrder, savedVisible) {
  let order = savedOrder;
  if (Array.isArray(order) && order.some((id) => OLD_TRENDING.includes(id))) {
    const out = [];
    for (const id of order) {
      const next = OLD_TRENDING.includes(id) ? "trending" : id;
      if (!out.includes(next)) out.push(next);
    }
    order = out;
  }
  let visible = savedVisible;
  if (visible && OLD_TRENDING.some((id) => id in visible)) {
    const { trendingMovies, trendingTV, ...rest } = visible;
    visible = { ...rest, trending: trendingMovies !== false || trendingTV !== false };
  }
  return { order, visible };
}

export function loadHomeLayout() {
  const { order: savedOrder, visible: savedVisible } =
    migrateLayout(storage.get("homeRowOrder"), storage.get("homeRowVisible"));
  const knownIds = new Set(HOME_ROWS.map((r) => r.id));

  const order = savedOrder
    ? [
        ...savedOrder.filter((id) => knownIds.has(id)),
        ...DEFAULT_ROW_ORDER.filter((id) => !savedOrder.includes(id)),
      ]
    : DEFAULT_ROW_ORDER;

  const visible = savedVisible
    ? { ...DEFAULT_ROW_VISIBLE, ...savedVisible }
    : DEFAULT_ROW_VISIBLE;

  return { order, visible };
}
