import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import MediaCard from "../components/MediaCard";
import { tmdbFetch } from "../utils/api";
import { useRatings } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import { focusAndShow } from "../utils/tvNav";
import { isHiddenOnHome } from "../utils/watchState";
import { storage, STORAGE_KEYS } from "../utils/storage";
import {
  fetchBrowsePage,
  mergeResults,
  lastPage,
  browseKeyFor,
  browseTitle,
  getBrowseState,
  saveBrowseState,
} from "../utils/genreBrowse";

// Full grid opened from a home row's "Show More" tile: a genre (Movies / Series
// rows) or a fixed list (Recently Added, Trending Movies/Series, Top Rated).
// Loads ~20 titles per TMDB page, fetching the next page as the grid nears the
// bottom (the Show More button at the end does the same).
export default function BrowsePage({
  browse,
  apiKey,
  offline,
  onSelect,
  homeHide = null,
  watched,
  onMarkWatched,
  onMarkUnwatched,
}) {
  const key = browseKeyFor(browse);
  const { title, sub, noun } = browseTitle(browse);

  const [state, setState] = useState(
    () => getBrowseState(key) || { items: [], page: 0, totalPages: 1, focusIdx: 0 },
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const focusIdxRef = useRef(state.focusIdx || 0);
  const busy = useRef(false);
  const alive = useRef(true);
  const restored = useRef(false);
  const gridRef = useRef(null);
  const moreRef = useRef(null);

  // Keep what was loaded (and the focused card) for when Back returns here.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      saveBrowseState(key, { ...stateRef.current, focusIdx: focusIdxRef.current });
    };
  }, [key]);

  const done = state.page > 0 && state.page >= lastPage(state.totalPages);

  const loadMore = useCallback(async () => {
    const s = stateRef.current;
    if (busy.current || !apiKey || offline || !browse) return;
    if (s.page > 0 && s.page >= lastPage(s.totalPages)) return;
    const next = s.page + 1;
    busy.current = true;
    setLoading(true);
    setError(false);
    try {
      const d = await fetchBrowsePage(browse, next, (path) => tmdbFetch(path, apiKey));
      if (!alive.current) return;
      setState((prev) => (prev.page >= next ? prev : {
        ...prev,
        items: mergeResults(prev.items, d.results),
        page: next,
        totalPages: d.totalPages,
      }));
    } catch {
      if (alive.current) setError(true);
    } finally {
      busy.current = false;
      if (alive.current) setLoading(false);
    }
  // browse is fixed for this page instance (App keys BrowsePage by it)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, offline, key]);

  // First page.
  useEffect(() => {
    if (stateRef.current.page === 0) loadMore();
  }, [loadMore]);

  // Fetch the next page once the bottom of the grid comes within ~a screen.
  useEffect(() => {
    const el = moreRef.current;
    const main = document.querySelector(".tv-main");
    if (!el || !main || loading || error || done) return;
    const check = () => {
      if (el.getBoundingClientRect().top < main.getBoundingClientRect().bottom + 800) loadMore();
    };
    check();
    main.addEventListener("scroll", check, { passive: true });
    return () => main.removeEventListener("scroll", check);
  }, [state.page, loading, error, done, loadMore]);

  // Focus the first card, or the card that was open before Back.
  useEffect(() => {
    if (restored.current || !state.items.length) return;
    restored.current = true;
    setTimeout(() => {
      if (!alive.current) return;
      const cards = gridRef.current?.querySelectorAll(".card");
      if (!cards?.length) return;
      const idx = Math.min(Math.max(focusIdxRef.current, 0), cards.length - 1);
      focusAndShow(cards[idx]);
    }, 60);
  }, [state.items.length]);

  const onGridFocus = (e) => {
    const cards = gridRef.current ? Array.from(gridRef.current.querySelectorAll(".card")) : [];
    const i = cards.indexOf(e.target);
    if (i >= 0) focusIdxRef.current = i;
  };

  // Same as the Home rows this grid extends: what you've watched / are watching
  // stays out (utils/watchState.isHiddenOnHome; new-season info from Home's check).
  const shown = useMemo(() => {
    if (!homeHide) return state.items;
    const ctx = { ...homeHide, aired: storage.get(STORAGE_KEYS.SERIES_AIRED_CACHE) || {} };
    return state.items.filter((i) => !isHiddenOnHome(i, ctx));
  }, [state.items, homeHide]);

  const { ratingsMap, ageLimitSetting } = useRatings(state.items);
  const ratings = useMemo(() => {
    const out = {};
    for (const [k, v] of Object.entries(ratingsMap)) {
      out[k] = { cert: v.cert, restricted: isRestricted(v.minAge, ageLimitSetting) };
    }
    return out;
  }, [ratingsMap, ageLimitSetting]);

  return (
    <div className="fade-in genre-page">
      <div className="library-header">
        <div className="library-title">{title}</div>
        <div className="library-sub">
          {sub}{shown.length > 0 ? ` · ${shown.length} shown` : ""}
        </div>
      </div>

      {offline && state.items.length === 0 ? (
        <div className="empty-state">You&apos;re offline. Connect to the internet to browse.</div>
      ) : (
        <>
          <div className="genre-grid" ref={gridRef} onFocus={onGridFocus}>
            {shown.map((item) => {
              const type = item.media_type === "tv" ? "tv" : "movie";
              const rd = ratings[`${type}_${item.id}`] || {};
              return (
                <MediaCard
                  key={`${type}_${item.id}`}
                  item={item}
                  onClick={() => onSelect(item)}
                  progress={0}
                  watched={watched}
                  onMarkWatched={onMarkWatched}
                  onMarkUnwatched={onMarkUnwatched}
                  ageRating={rd.cert}
                  restricted={rd.restricted}
                />
              );
            })}
          </div>

          <div className="genre-more" ref={moreRef}>
            {done ? (
              <span className="genre-more-end">
                {state.items.length > 0 ? `That's everything in ${noun}.` : `Nothing in ${noun} right now.`}
              </span>
            ) : (
              // Stays mounted while loading so a remote focused on it keeps focus.
              <button
                className="tv-btn tv-btn-ghost tv-focusable"
                tabIndex={0}
                aria-busy={loading}
                onClick={loadMore}
              >
                {loading ? "Loading…" : error ? "Couldn't load. Try again" : "Show More"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
