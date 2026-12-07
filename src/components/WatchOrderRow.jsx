import { useEffect, useState } from "react";
import MediaCard from "./MediaCard";
import { tmdbFetch } from "../utils/api";
import { loadWatchOrder } from "../utils/watchOrder";

// Movie / series page: the rest of this title's franchise in release order. Only
// shown when the title is part of one. The current title is left out; each card
// keeps its place number in the full sequence (Avatar Aang page: 1 The Last
// Airbender, 3 The Legend of Korra…).
export default function WatchOrderRow({ type, details, apiKey, onSelect, watched, onMarkWatched, onMarkUnwatched }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    if (!details?.id || !apiKey) return;
    let live = true;
    setList([]);
    loadWatchOrder(type, details, (p) => tmdbFetch(p, apiKey)).then((l) => { if (live) setList(l); }).catch(() => {});
    return () => { live = false; };
  }, [type, details, apiKey]);

  const others = list.map((m, i) => ({ m, n: i + 1 })).filter(({ m }) => !(m.media_type === type && m.id === details?.id));
  if (!others.length) return null;
  return (
    <div className="section" style={{ padding: "0 48px" }}>
      <div className="section-title">Watch in Order</div>
      <div className="cards-row">
        {others.map(({ m, n }) => (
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
        ))}
      </div>
    </div>
  );
}
