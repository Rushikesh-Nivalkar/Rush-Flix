import { useEffect, useState } from "react";
import { imgUrl, tmdbFetch } from "../utils/api";
import { pickLogo, pickTrailer, castLine, loadCardExtras } from "../utils/cardExtras";

// If TMDB is slow, show what the card already has (title + description) after this.
const DETAILS_WAIT_MS = 1200;

// Details shown inside a Home-page card while it is focused and widened:
// backdrop, title logo (or title), main cast, description, "See trailer".
// One TMDB request per title (tmdbFetch caches it for 5 minutes).
// Animation (tv.css): the panel is drawn at the full wide size, so as the card
// widens it is revealed like a curtain instead of reflowing; backdrop and logo
// fade in once loaded; text slides up in sequence; `leaving` fades it all out.
const markLoaded = (setter) => (img) => { if (img && img.complete && img.naturalWidth) setter(true); };

export default function CardExpand({ item, apiKey, onTrailer, leaving = false }) {
  const type = item.media_type === "tv" ? "tv" : "movie";
  const title = item.title || item.name || "";
  const [extra, setExtra] = useState(null);
  const [bgReady, setBgReady] = useState(false);
  const [logoReady, setLogoReady] = useState(false);

  useEffect(() => {
    if (!apiKey || !item.id || item.isCustom || item.isArchive) { setExtra({}); return; }
    let alive = true;
    loadCardExtras(type, item.id, (path) => tmdbFetch(path, apiKey))
      .then((d) => { if (alive) setExtra(d); })
      .catch(() => { if (alive) setExtra({}); });
    const t = setTimeout(() => { if (alive) setExtra((e) => e || {}); }, DETAILS_WAIT_MS);
    return () => { alive = false; clearTimeout(t); };
  }, [apiKey, item.id, type, item.isCustom, item.isArchive]);

  const backdrop = item.backdrop_path || extra?.backdrop_path;
  const logo = pickLogo(extra?.images?.logos);
  const cast = castLine(extra?.credits?.cast);
  const overview = item.overview || extra?.overview || "";
  const trailerKey = pickTrailer(extra?.videos?.results);

  const playTrailer = (e) => {
    e.stopPropagation();
    e.preventDefault();
    onTrailer?.(trailerKey, title);
  };

  return (
    <div className={`card-expand${leaving ? " card-expand--leaving" : ""}`}>
      {backdrop
        ? <img className={`card-expand-bg${bgReady ? " is-ready" : ""}`} src={imgUrl(backdrop, "w780")} alt=""
            ref={markLoaded(setBgReady)} onLoad={() => setBgReady(true)} />
        : <div className="card-expand-bg card-expand-bg--none is-ready" />}
      <div className="card-expand-shade" />
      {/* Text waits for the details so it all slides in together (no jumps) */}
      {extra && <div className="card-expand-body">
        {logo
          ? <img className={`card-expand-logo${logoReady ? " is-ready" : ""}`} src={imgUrl(logo, "w500")} alt={title}
              ref={markLoaded(setLogoReady)} onLoad={() => setLogoReady(true)} />
          : <div className="card-expand-title">{title}</div>}
        {cast && <div className="card-expand-cast">{cast}</div>}
        {overview && <div className="card-expand-overview">{overview}</div>}
        {trailerKey && onTrailer && (
          <button
            className="card-expand-trailer"
            tabIndex={-1}
            data-nav-skip
            onClick={playTrailer}
            onKeyDown={(e) => { if (e.key === "Enter") playTrailer(e); }}
          >
            See trailer
          </button>
        )}
      </div>}
    </div>
  );
}
