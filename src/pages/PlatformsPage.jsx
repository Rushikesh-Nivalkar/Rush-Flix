import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MediaCard from "../components/MediaCard";
import TrailerModal from "../components/TrailerModal";
import GenrePicker from "../components/GenrePicker";
import ShowMoreTile from "../components/ShowMoreTile";
import TypeTabs from "../components/TypeTabs";
import { imgUrl, tmdbFetch } from "../utils/api";
import { PLATFORMS, platformTileBg } from "../utils/platforms";
import { discoverPath, platformTopPath, platformMemory } from "../utils/genreBrowse";
import { onlyReleased } from "../utils/release";
import { useRatings } from "../utils/useRatings";
import { isRestricted } from "../utils/ageRating";
import { focusAndShow } from "../utils/tvNav";
import { storage } from "../utils/storage";
import { useLayout } from "../utils/layout";

// Platforms page (menu → Platforms).
//  - Top: every platform as a brand-coloured logo tile, rows of 10 (all on screen).
//  - Picking one shows its lists, which look and behave like the Home rows
//    (expanding cards, trailers, genre picker, Show More):
//      Top 10 (Movies / Series tabs) · Movies by genre · Series by genre
//    and moves focus to the first title of the first list.
// Each platform's titles come from TMDB for its `region` (utils/platforms.js).

// 10 logo tiles per row on a TV / sideways phone, 4 on a phone held upright.
const platformRows = (perRow) => Array.from({ length: Math.ceil(PLATFORMS.length / perRow) },
  (_, i) => PLATFORMS.slice(i * perRow, (i + 1) * perRow));
const PLATFORM_ROWS_TV = platformRows(10);
const PLATFORM_ROWS_PORTRAIT = platformRows(4);
const TOP_N = 10;
const GENRE_ROW_TITLES = 9; // + Show More = 10 cards, like Home
const LIST_ORDER = ["top", "genreMovies", "genreSeries"];

const tag = (results, type) => (results || []).map((i) => ({ ...i, media_type: type }));

// One list's titles. path null = nothing to load. Returns null while loading,
// [] when the platform has none (or the request failed).
function useTitles(apiKey, path, type, limit) {
  const [state, setState] = useState({ path: null, items: null });
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    tmdbFetch(path, apiKey)
      .then((d) => { if (!cancelled) setState({ path, items: onlyReleased(tag(d.results, type)).slice(0, limit) }); })
      .catch(() => { if (!cancelled) setState({ path, items: [] }); });
    return () => { cancelled = true; };
  }, [apiKey, path, type, limit]);
  // Results for an older path (previous platform / genre) count as loading.
  return path && state.path === path ? state.items : null;
}

export default function PlatformsPage({ apiKey, offline, onSelect, watched, onMarkWatched, onMarkUnwatched, onShowMore }) {
  const [selectedId, setSelectedId] = useState(() => storage.get("platformSelected") ?? null);
  const platform = PLATFORMS.find((p) => p.id === selectedId) || null;

  // ── Genres (shared by all platforms, remembered for the session) ──────────
  const [movieGenres, setMovieGenres] = useState([]);
  const [tvGenres, setTvGenres] = useState([]);
  const [movieGenreId, setMovieGenreId] = useState(() => platformMemory.movieGenreId);
  const [tvGenreId, setTvGenreId] = useState(() => platformMemory.tvGenreId);
  useEffect(() => { platformMemory.movieGenreId = movieGenreId; }, [movieGenreId]);
  useEffect(() => { platformMemory.tvGenreId = tvGenreId; }, [tvGenreId]);
  useEffect(() => {
    if (!apiKey || offline) return;
    let cancelled = false;
    Promise.all([tmdbFetch("/genre/movie/list", apiKey), tmdbFetch("/genre/tv/list", apiKey)]).then(([m, t]) => {
      if (cancelled) return;
      const mg = (m.genres || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      const tg = (t.genres || []).slice().sort((a, b) => a.name.localeCompare(b.name));
      setMovieGenres(mg);
      setTvGenres(tg);
      setMovieGenreId((prev) => prev ?? (mg[0]?.id ?? null));
      setTvGenreId((prev) => prev ?? (tg[0]?.id ?? null));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [apiKey, offline]);

  // ── Lists: null = loading, [] = nothing on this platform ──────────────────
  const provider = platform ? { id: platform.id, region: platform.region } : null;
  const live = !!apiKey && !offline;
  const [refocusTick, setRefocusTick] = useState(0);
  // Top 10: one row, Movies / Series tabs in its title (remembered for the session).
  const [topType, setTopType] = useState(() => platformMemory.topType || "movie");
  useEffect(() => { platformMemory.topType = topType; }, [topType]);
  const lists = {
    top: useTitles(apiKey, live && provider ? platformTopPath(topType, provider) : null, topType, TOP_N),
    genreMovies: useTitles(apiKey, live && provider && movieGenreId
      ? discoverPath("movie", movieGenreId, 1, undefined, provider) : null, "movie", GENRE_ROW_TITLES),
    genreSeries: useTitles(apiKey, live && provider && tvGenreId
      ? discoverPath("tv", tvGenreId, 1, undefined, provider) : null, "tv", GENRE_ROW_TITLES),
  };

  // ── Age ratings (badge + restricted), as on Home ───────────────────────────
  const { top, genreMovies, genreSeries } = lists;
  const allItems = useMemo(() => [top, genreMovies, genreSeries].flatMap((l) => l || []),
    [top, genreMovies, genreSeries]);
  const { ratingsMap, ageLimitSetting } = useRatings(allItems);
  const ratingFor = (item) => {
    const r = ratingsMap[`${item.media_type === "tv" ? "tv" : "movie"}_${item.id}`] || {};
    return { cert: r.cert, restricted: isRestricted(r.minAge, ageLimitSetting) };
  };

  // ── Trailers from the expanding cards, as on Home ──────────────────────────
  const [trailer, setTrailer] = useState(null); // { key, title, returnTo }
  const openTrailer = useCallback((key, title) => {
    setTrailer({ key, title, returnTo: document.activeElement?.closest?.(".card") || null });
  }, []);
  const closeTrailer = useCallback(() => {
    setTrailer((t) => {
      if (t?.returnTo?.isConnected) setTimeout(() => focusAndShow(t.returnTo), 0);
      return null;
    });
  }, []);
  // Upright phone: a tap opens the title (no widening card — that's the TV remote's look).
  const layout = useLayout();
  const PLATFORM_ROWS = layout === "portrait" ? PLATFORM_ROWS_PORTRAIT : PLATFORM_ROWS_TV;
  const expandProps = useMemo(() => ({ expandOnFocus: layout !== "portrait", apiKey, onTrailer: openTrailer }), [apiKey, openTrailer, layout]);

  // ── Focus ──────────────────────────────────────────────────────────────────
  // pendingFocus: "first" = first title of the first list that has any (after
  // picking a platform); a selector = where to return to after Back (a title or
  // Show More tile opened from here). Applied once the lists have loaded.
  const pendingFocus = useRef(platformMemory.returnFocus || null);
  useEffect(() => { platformMemory.returnFocus = null; }, []);

  // Opening: back to where we were, else the picked logo (or the first one).
  useEffect(() => {
    if (pendingFocus.current) return;
    const el = document.querySelector(
      selectedId != null ? `.platform-tile[data-platform="${selectedId}"]` : ".platform-tile",
    );
    el?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Focus one frame later: focus given in the same commit that first renders the
  // card never reached the card's onFocus, so it didn't widen.
  const focusSoon = (el) => requestAnimationFrame(() => { if (el.isConnected) focusAndShow(el); });
  useEffect(() => {
    const want = pendingFocus.current;
    if (!want || !platform) return;
    if (want === "first") {
      for (const key of LIST_ORDER) {
        const items = lists[key];
        if (items === null) return; // still loading: wait, the order matters
        if (items.length) {
          const card = document.querySelector(`[data-list="${key}"] .card`);
          if (card) { pendingFocus.current = null; focusSoon(card); }
          return;
        }
      }
      pendingFocus.current = null; // nothing on this platform: stay on the logo
      return;
    }
    const el = document.querySelector(want);
    if (el) { pendingFocus.current = null; focusSoon(el); }
    else if (LIST_ORDER.every((k) => lists[k] !== null)) pendingFocus.current = null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [top, genreMovies, genreSeries, platform, refocusTick]);

  const selectPlatform = (id) => {
    setSelectedId(id);
    storage.set("platformSelected", id);
    pendingFocus.current = "first";
    // Same platform again: the lists don't reload, so run the focus step now.
    setRefocusTick((n) => n + 1);
  };

  const openTitle = (key, index, item) => {
    platformMemory.returnFocus = `[data-list="${key}"] > .card:nth-child(${index + 1})`;
    onSelect?.(item);
  };

  // ── Rows ───────────────────────────────────────────────────────────────────
  const renderCards = (key, items, extra = null) => (
    <div className="cards-row" data-list={key}>
      {items.map((item, i) => {
        const r = ratingFor(item);
        return (
          <MediaCard {...expandProps}
            key={`${item.media_type}_${item.id}`}
            item={item}
            onClick={() => openTitle(key, i, item)}
            progress={0}
            watched={watched}
            onMarkWatched={onMarkWatched}
            onMarkUnwatched={onMarkUnwatched}
            ageRating={r.cert}
            restricted={r.restricted}
            rank={key === "top" ? i + 1 : undefined}
          />
        );
      })}
      {extra}
    </div>
  );

  const rowBody = (key, items, extra) => {
    if (items === null) return <div className="platform-list-note">Loading…</div>;
    if (!items.length) return <div className="platform-list-note">Nothing here on {platform.name} right now.</div>;
    return renderCards(key, items, extra);
  };

  // "Top 10  [ Movies | Series ]" — Enter / click on a tab swaps the row in place.
  const renderTopRow = () => (
    <div key="top" className="section">
      {/* Up from the Movies/Series switch → back to the picked platform's logo */}
      <div className="section-title row-title-tabs" data-nav-up=".platform-tile--selected">
        <span>Top 10 on {platform.name}</span>
        <TypeTabs value={topType} onChange={setTopType} label="Top 10" />
      </div>
      {rowBody("top", top)}
    </div>
  );

  const renderGenreRow = (key, title, type, genres, genreId, setGenreId) => {
    if (!genres.length) return null;
    const genreName = genres.find((g) => g.id === genreId)?.name || "";
    const more = () => {
      platformMemory.returnFocus = `[data-show-more="${key}"]`;
      onShowMore?.({ kind: "genre", type, genreId, genreName, provider: { id: platform.id, name: platform.name, region: platform.region } });
    };
    const items = lists[key];
    return (
      <div key={key} className="section">
        <div className="section-title" style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span>{title}</span>
          <GenrePicker genres={genres} selectedId={genreId} onSelect={setGenreId} />
        </div>
        {rowBody(key, items, items?.length >= GENRE_ROW_TITLES && onShowMore
          ? <ShowMoreTile rowKey={key} sub={`All ${genreName} on ${platform.name}`} onOpen={more} />
          : null)}
      </div>
    );
  };

  return (
    <div className="platforms-page">
      <section className="section">
        <h2 className="section-title">Platforms</h2>
        {PLATFORM_ROWS.map((row, r) => (
          <div className="cards-row platform-row" key={r}>
            {row.map((p) => (
              <button
                key={p.id}
                className={`platform-tile tv-focusable${p.id === selectedId ? " platform-tile--selected" : ""}`}
                style={{ background: platformTileBg(p.color) }}
                data-platform={p.id}
                tabIndex={0}
                aria-label={p.name}
                aria-pressed={p.id === selectedId}
                onClick={() => selectPlatform(p.id)}
              >
                <img
                  className={p.icon ? "platform-tile-icon" : `platform-tile-logo${p.white ? " platform-tile-logo--white" : ""}`}
                  src={imgUrl(p.logo, p.icon ? "w154" : "w300")}
                  alt=""
                  loading="lazy"
                  onError={(e) => { e.currentTarget.style.display = "none"; e.currentTarget.nextSibling.hidden = false; }}
                />
                <span className="platform-tile-name" hidden>{p.name}</span>
              </button>
            ))}
          </div>
        ))}
      </section>

      {platform && (offline ? (
        <div className="platform-list-note">You&apos;re offline — {platform.name}&apos;s lists will show when you&apos;re back online.</div>
      ) : (
        <div className="platform-lists" data-no-top-snap>
          {renderTopRow()}
          {renderGenreRow("genreMovies", `Movies on ${platform.name}`, "movie", movieGenres, movieGenreId, setMovieGenreId)}
          {renderGenreRow("genreSeries", `Series on ${platform.name}`, "tv", tvGenres, tvGenreId, setTvGenreId)}
        </div>
      ))}

      {trailer && <TrailerModal trailerKey={trailer.key} title={trailer.title} onClose={closeTrailer} />}
    </div>
  );
}
