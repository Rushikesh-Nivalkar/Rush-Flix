import { useState, useEffect, useRef, useCallback, memo } from "react";
import { imgUrl, isAnimeContent } from "../utils/api";
import {
  PlayIcon,
  FilmIcon,
  TVIcon,
  WatchedIcon,
  RatingShieldIcon,
  RatingLockIcon,
} from "./Icons";
import CardExpand from "./CardExpand";
import { pinInRow } from "../utils/tvNav";
import { metaLine, loadCardExtras } from "../utils/cardExtras";
import { tmdbFetch } from "../utils/api";
import { prefetchWatchOrder } from "../utils/watchOrder";

// Home page only: a focused card widens to ~3 cards and shows details (CardExpand).
const EXPAND_DELAY_MS = 350;
const WARM_DELAY_MS = 120;
// Match the CSS transitions in tv.css (.cards-row .card / .card--expanded).
const EXPAND_MS = 450;
const COLLAPSE_MS = 340;
// Focus resting this long on a Home poster looks up its Watch in Order list (data
// only). No hidden audio-language check here any more (3.4.1): on TVs it loaded the
// first server in the background while you browsed and stopped Cineby / Vidrock
// from starting. The movie / series page still runs its own check.
const PREFETCH_MS = 1500;

const MediaCard = memo(function MediaCard({
  item,
  onClick,
  progress,
  watched,
  onMarkWatched,
  onMarkUnwatched,
  ageRating,
  restricted,
  isUpNext,
  expandOnFocus = false,
  apiKey,
  onTrailer,
  rank, // Top 10 position: big number on the poster (moves to the corner when the card widens)
}) {
  // expanded = card is wide; detailsShown = details mounted (they stay mounted
  // while the card narrows again so they can fade out instead of vanishing).
  const [expanded, setExpanded] = useState(false);
  const [detailsShown, setDetailsShown] = useState(false);
  const expandTimer = useRef(null);
  const leaveTimer = useRef(null);
  const warmTimer = useRef(null);
  const audioTimer = useRef(null);
  const cardRef = useRef(null);
  const canExpand = expandOnFocus && !restricted;

  useEffect(() => () => {
    clearTimeout(expandTimer.current); clearTimeout(leaveTimer.current); clearTimeout(warmTimer.current);
    clearTimeout(audioTimer.current);
  }, []);

  const onCardFocus = useCallback(() => {
    if (!canExpand || expanded) return;
    // Warm up while we wait (only if focus rests briefly, not while scrolling fast):
    // details request + backdrop image, so the card opens complete.
    clearTimeout(warmTimer.current);
    warmTimer.current = setTimeout(() => {
      if (apiKey && item.id) {
        loadCardExtras(item.media_type === "tv" ? "tv" : "movie", item.id, (p) => tmdbFetch(p, apiKey)).catch(() => {});
      }
      if (item.backdrop_path) new Image().src = imgUrl(item.backdrop_path, "w780");
    }, WARM_DELAY_MS);
    clearTimeout(expandTimer.current);
    expandTimer.current = setTimeout(() => {
      clearTimeout(leaveTimer.current);
      setDetailsShown(true);
      setExpanded(true);
    }, EXPAND_DELAY_MS);
  }, [canExpand, expanded, apiKey, item.id, item.media_type, item.backdrop_path]);

  // Stay wide while focus is anywhere inside the card (e.g. on "See trailer").
  const onCardBlur = useCallback((e) => {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    clearTimeout(warmTimer.current);
    clearTimeout(expandTimer.current);
    setExpanded(false);
    clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setDetailsShown(false), COLLAPSE_MS);
  }, []);

  // While it widens, keep the card inside the row frame by frame (pinInRow), so
  // at the end of a row it opens leftwards in one smooth motion — no catch-up
  // scroll afterwards.
  useEffect(() => {
    const el = cardRef.current;
    if (!expanded || !el) return;
    return pinInRow(el, EXPAND_MS + 150);
  }, [expanded]);
  const title = item.title || item.name;
  const year = (item.release_date || item.first_air_date || "").slice(0, 4);
  const isTV = item.media_type === "tv";
  const isAnime = isAnimeContent(item);

  // Unreleased detection
  const rawDate = item.release_date || item.first_air_date;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const isUnreleased = rawDate ? new Date(rawDate) > today : false;

  const onFocusAny = useCallback((e) => {
    if (canExpand) onCardFocus(e);
    if (restricted || isUnreleased) return;
    clearTimeout(audioTimer.current);
    audioTimer.current = setTimeout(() => {
      // Home cards: the Watch in Order list (their details carry external_ids),
      // so the page opens with the row ready.
      if (canExpand && apiKey && item.id) {
        const type = item.media_type === "tv" ? "tv" : "movie";
        const tmdb = (p) => tmdbFetch(p, apiKey);
        loadCardExtras(type, item.id, tmdb).then((d) => prefetchWatchOrder(type, d, tmdb)).catch(() => {});
      }
    }, PREFETCH_MS);
  }, [canExpand, onCardFocus, restricted, isUnreleased, item, apiKey]);
  const onBlurAny = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) clearTimeout(audioTimer.current);
    if (canExpand) onCardBlur(e);
  }, [canExpand, onCardBlur]);

  // Build watched key for TV cards from Continue Watching we get season/episode
  const watchedKey = isTV
    ? item.season != null && item.episode != null
      ? `tv_${item.id}_s${item.season}e${item.episode}`
      : `tv_${item.id}`
    : `movie_${item.id}`;

  const isWatched = !!watched?.[watchedKey];

  // Context menu state
  const [menu, setMenu] = useState(null); // { x, y }
  const menuRef = useRef(null);

  // For TV series cards without a specific episode, watched marking is disabled
  const canMarkWatched = !isTV || (item.season != null && item.episode != null);

  const openMenu = useCallback(
    (e) => {
      if (!canMarkWatched) return; // no context menu for whole series
      e.preventDefault();
      e.stopPropagation();
      setMenu({ x: e.clientX, y: e.clientY });
    },
    [canMarkWatched],
  );

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    window.addEventListener("contextmenu", close);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("contextmenu", close);
    };
  }, [menu]);

  const handleMarkWatched = (e) => {
    e.stopPropagation();
    onMarkWatched?.(watchedKey);
    setMenu(null);
  };
  const handleMarkUnwatched = (e) => {
    e.stopPropagation();
    onMarkUnwatched?.(watchedKey);
    setMenu(null);
  };

  return (
    <>
      <div
        ref={cardRef}
        className={`card${isWatched ? " ep-watched" : ""}${isUnreleased ? " card--unreleased" : ""}${expanded ? " card--expanded" : ""}`}
        tabIndex={0}
        data-focusable
        onClick={onClick}
        onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onClick?.()}
        onContextMenu={isUnreleased ? undefined : openMenu}
        onFocus={onFocusAny}
        onBlur={onBlurAny}
      >
        <div className="card-poster">
          {detailsShown && <CardExpand item={item} apiKey={apiKey} onTrailer={onTrailer} leaving={!expanded} />}
          {rank != null && <span className="card-rank" aria-hidden="true">{rank}</span>}
          {item.poster_path ? (
            <img
              src={imgUrl(item.poster_path, "w342")}
              alt={title}
              loading="lazy"
            />
          ) : (
            <div className="no-poster">
              {isTV ? <TVIcon /> : <FilmIcon />}
              <span style={{ fontSize: 10, color: "var(--text3)" }}>
                No Image
              </span>
            </div>
          )}
          {ageRating && (
            <div
              className={`card-age-badge${restricted ? " card-age-badge--restricted" : ""}`}
            >
              {restricted ? (
                <RatingLockIcon size={9} />
              ) : (
                <RatingShieldIcon size={9} />
              )}
              {ageRating}
            </div>
          )}

          <div className="card-overlay">
            {isUnreleased ? (
              <div className="card-unreleased-overlay">
                <span className="card-unreleased-label">🔒 Unreleased</span>
              </div>
            ) : (
              <div className="card-play">
                <PlayIcon />
              </div>
            )}
          </div>
          {isUpNext ? (
            <div className="card-upnext-badge">▶ Up Next</div>
          ) : !isUnreleased && progress > 0 && !isWatched && (
            <div className="card-progress">
              <div
                className="card-progress-fill"
                style={{ width: `${Math.min(progress, 100)}%` }}
              />
            </div>
          )}
          {!isUnreleased && isWatched && (
            <div className="card-watched-badge">
              <WatchedIcon size={26} />
            </div>
          )}
        </div>
        <div className="card-info">
          <div className="card-title" title={title}>
            {title}
          </div>
          <div className="card-year">
            {expanded ? metaLine(item) : `${year} · ${isTV ? "Series" : "Movie"}`}
          </div>
        </div>
        <span
          className={`card-badge${isUnreleased ? " card-badge--unreleased" : ""}${isAnime && !isUnreleased ? " card-badge--anime" : ""}`}
        >
          {isUnreleased ? "SOON" : isAnime ? "ANIME" : isTV ? "TV" : "HD"}
        </span>
      </div>

      {menu && (
        <div
          ref={menuRef}
          className="context-menu"
          style={{ top: menu.y, left: menu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          {isWatched ? (
            <button className="context-menu-item" onClick={handleMarkUnwatched}>
              ↩ Mark as Unwatched
            </button>
          ) : (
            <button className="context-menu-item" onClick={handleMarkWatched}>
              ✓ Mark as Watched
            </button>
          )}
        </div>
      )}
    </>
  );
});
export default MediaCard;
