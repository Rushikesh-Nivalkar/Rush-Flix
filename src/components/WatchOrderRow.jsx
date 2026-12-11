import { useEffect, useState } from "react";
import MediaCard from "./MediaCard";
import { tmdbFetch } from "../utils/api";
import { loadWatchOrder, cachedWatchOrder } from "../utils/watchOrder";

const PLACEHOLDERS = 5;

// Movie / series page: the rest of this title's franchise in release order.
// It shows the moment the page opens (like the Audio button): the list if it's
// already known (opened before, or another film of the franchise was), otherwise
// placeholder cards while it loads — a movie's TMDB collection fills in first, the
// full Wikidata list follows. Not part of a franchise → the row folds away.
// The current title is left out; each card keeps its place number in the full
// sequence (Avatar Aang page: 1 The Last Airbender, 3 The Legend of Korra…).
export default function WatchOrderRow({ type, id, details, apiKey, onSelect, watched, onMarkWatched, onMarkUnwatched }) {
  const titleId = id ?? details?.id;
  const [list, setList] = useState(() => cachedWatchOrder(type, titleId)); // null = loading
  const [loading, setLoading] = useState(() => cachedWatchOrder(type, titleId) == null);

  useEffect(() => {
    if (!details?.id || !apiKey || !loading) return;
    let live = true;
    loadWatchOrder(type, details, (p) => tmdbFetch(p, apiKey), {
      onPartial: (l) => { if (live) setList((cur) => (cur && cur.length ? cur : l)); },
    })
      .then((l) => { if (live) { setList(l); setLoading(false); } })
      .catch(() => { if (live) { setList((cur) => cur || []); setLoading(false); } });
    return () => { live = false; };
  }, [type, details, apiKey, loading]);

  const others = (list || []).map((m, i) => ({ m, n: i + 1 }))
    .filter(({ m }) => !(m.media_type === type && m.id === titleId));
  if (!others.length && !loading) return null;
  return (
    <div className="section detail-section">
      <div className="section-title">
        Watch in Order
        {loading && <span className="watch-order-note">finding the order…</span>}
      </div>
      <div className="cards-row" aria-busy={loading}>
        {others.length ? others.map(({ m, n }) => (
          <MediaCard
            key={`${m.media_type}_${m.id}`}
            item={m}
            rank={n}
            onClick={() => onSelect(m)}
            progress={0}
            watched={watched}
            onMarkWatched={onMarkWatched}
            onMarkUnwatched={onMarkUnwatched}
          />
        )) : Array.from({ length: PLACEHOLDERS }, (_, i) => (
          <div key={i} className="card watch-order-ph" aria-hidden="true"><div className="card-poster" /></div>
        ))}
      </div>
    </div>
  );
}
