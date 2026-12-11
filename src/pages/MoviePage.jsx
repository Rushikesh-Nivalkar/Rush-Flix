import { useState, useEffect, useRef, useCallback } from "react";
import {
  tmdbFetch, imgUrl, fetchAnilistData, cleanAnilistDescription,
  isAnimeContent, getSourceUrl,
} from "../utils/api";
import AudioButton, { useAudioLanguage } from "../components/AudioPicker";
import { canProbeAudio, probeUrlFor } from "../utils/audioLang";
import {
  PlayIcon, BookmarkIcon, BookmarkFillIcon, BackIcon,
  StarIcon, FilmIcon, WatchedIcon, TrailerIcon,
} from "../components/Icons";
import TrailerModal from "../components/TrailerModal";
import MediaCard from "../components/MediaCard";
import WatchOrderRow from "../components/WatchOrderRow";
import { storage } from "../utils/storage";
import { fetchMovieRating, isRestricted, getAgeLimitSetting, getRatingCountry } from "../utils/ageRating";
import TVPlayer from "../components/TVPlayer";

export default function MoviePage({
  item,
  apiKey,
  onSave,
  isSaved,
  onHistory,
  progress,
  saveProgress,
  timestamps = {},
  saveTimestamp = null,
  onBack,
  onSettings,
  watched,
  onMarkWatched,
  onMarkUnwatched,
  onSelect,
}) {
  const [details, setDetails] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [fromStart, setFromStart] = useState(false);
  const [trailerKey, setTrailerKey] = useState(null);
  const [showTrailer, setShowTrailer] = useState(false);
  const [similar, setSimilar] = useState([]);
  const [ageRating, setAgeRating] = useState(null);
  const [anilistData, setAnilistData] = useState(null);

  const pageRef = useRef(null);
  useEffect(() => {
    if (playing) return;
    const t = setTimeout(() => {
      // Start on Watch / Resume (not Back); fall back to the first button.
      const root = pageRef.current;
      const el = root?.querySelector("[data-autofocus]")
        || root?.querySelector('button:not([disabled]), [tabindex]:not([tabindex="-1"])');
      el?.focus();
    }, 80);
    return () => clearTimeout(t);
  }, [playing]);

  const title = item.title || item.name;
  const progressKey = `movie_${item.id}`;
  const isWatched = !!watched[progressKey];
  const watchProgress = progress[progressKey] || 0;
  const isAnime = details ? isAnimeContent(item, details) : false;

  // Fetch movie details
  useEffect(() => {
    if (!apiKey) return;
    let mounted = true;
    tmdbFetch(`/movie/${item.id}?append_to_response=videos,credits,similar,external_ids`, apiKey)
      .then((data) => {
        if (!mounted) return;
        setDetails(data);
        // Trailer
        const vids = data.videos?.results || [];
        const trailer = vids.find((v) => v.type === "Trailer" && v.site === "YouTube")
          || vids.find((v) => v.site === "YouTube");
        if (trailer) setTrailerKey(trailer.key);
        // Similar
        setSimilar((data.similar?.results || []).slice(0, 12).map((m) => ({ ...m, media_type: "movie" })));
      })
      .catch(() => {});
    return () => { mounted = false; };
  }, [item.id, apiKey]);

  // Fetch age rating
  useEffect(() => {
    if (!apiKey) return;
    let mounted = true;
    const country = getRatingCountry(storage);
    fetchMovieRating(item.id, apiKey, country).then((r) => {
      if (mounted) setAgeRating(r);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [item.id, apiKey]);

  // AniList metadata for anime
  useEffect(() => {
    if (!isAnime || !title) return;
    let mounted = true;
    fetchAnilistData(title, "ANIME", item.id).then((d) => {
      if (mounted) setAnilistData(d);
    }).catch(() => {});
    return () => { mounted = false; };
  }, [isAnime, item.id, title]);

  // Finished movies start at the beginning; part-watched ones offer both (Android
  // only — the player can't seek elsewhere).
  const canResume = watchProgress > 2 && watchProgress < 95 && !isWatched;

  const play = useCallback((restart) => {
    onHistory({ ...item, media_type: "movie" });
    setFromStart(restart);
    setPlaying(true);
  }, [item, onHistory]);

  const handleProgress = useCallback((pct) => {
    saveProgress(progressKey, pct);
    if (pct > 90 && !isWatched) onMarkWatched(progressKey);
  }, [progressKey, saveProgress, isWatched, onMarkWatched]);

  const handleTimestamp = useCallback((t) => {
    saveTimestamp?.(progressKey, t);
  }, [progressKey, saveTimestamp]);

  const overview = anilistData
    ? cleanAnilistDescription(anilistData.description) || details?.overview
    : details?.overview;

  const restricted = isRestricted(ageRating?.minAge, getAgeLimitSetting(storage));

  // Audio button: picked per movie, there at once; the stream's real languages are
  // checked hidden in the background (Android). Restricted titles can't be played here.
  const audio = useAudioLanguage(
    progressKey,
    details?.original_language || item.original_language,
    !restricted && canProbeAudio() ? probeUrlFor("movie", item.id) : null,
  );

  if (playing) {
    return (
      <TVPlayer
        title={title}
        progressKey={progressKey}
        initialProgress={fromStart ? 0 : watchProgress}
        initialTimestamp={fromStart ? 0 : timestamps[progressKey] || 0}
        onProgress={handleProgress}
        onTimestamp={handleTimestamp}
        onClose={() => setPlaying(false)}
        apiKey={apiKey}
        tmdbId={item.id}
        mediaType="movie"
        prefilledUrl={getSourceUrl("movie", item.id)}
        skipGate={true}
        audioLang={audio.lang}
        audioKey={audio.key}
        audioOriginal={audio.original}
      />
    );
  }

  return (
    <div className="detail-page fade-in" ref={pageRef}>
      {/* Hero backdrop */}
      <div className="detail-hero">
        {(details?.backdrop_path || item.backdrop_path) && (
          <div
            className="detail-hero-bg"
            style={{ backgroundImage: `url(${imgUrl(details?.backdrop_path || item.backdrop_path, "original")})` }}
          />
        )}
        <div className="detail-hero-gradient" />
        <div className="detail-hero-content">
          <button className="tv-btn tv-btn-ghost back-btn tv-focusable" tabIndex={0} onClick={onBack}>
            <BackIcon /> Back
          </button>
          <div className="detail-poster-wrap">
            {item.poster_path ? (
              <img className="detail-poster" src={imgUrl(item.poster_path, "w342")} alt={title} />
            ) : (
              <div className="detail-poster detail-poster-empty"><FilmIcon /></div>
            )}
          </div>
          <div className="detail-info">
            <div className="detail-title">{title}</div>
            <div className="detail-meta">
              {details?.release_date?.slice(0, 4) && <span>{details.release_date.slice(0, 4)}</span>}
              {details?.runtime && <span>{Math.floor(details.runtime / 60)}h {details.runtime % 60}m</span>}
              {details?.vote_average > 0 && (
                <span className="detail-rating"><StarIcon /> {details.vote_average.toFixed(1)}</span>
              )}
              {ageRating?.cert && <span className="age-cert">{ageRating.cert}</span>}
            </div>
            {(details?.genres || []).length > 0 && (
              <div className="detail-genres">
                {details.genres.map((g) => <span key={g.id} className="genre-tag">{g.name}</span>)}
              </div>
            )}
            <div className="detail-overview">{overview}</div>
            <div className="detail-actions">
              {!restricted && (
                <button className="tv-btn tv-btn-primary tv-focusable" tabIndex={0} onClick={() => play(!canResume)} data-autofocus>
                  <PlayIcon />
                  {canResume ? "Resume" : "Watch"}
                  {canResume && (
                    <span className="resume-pct"> ({Math.round(watchProgress)}%)</span>
                  )}
                </button>
              )}
              {!restricted && canResume && window.RushFlixBridge && (
                <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={() => play(true)}>
                  Start from beginning
                </button>
              )}
              {trailerKey && (
                <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={() => setShowTrailer(true)}>
                  <TrailerIcon /> Trailer
                </button>
              )}
              {!restricted && <AudioButton audio={audio} />}
              <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={onSave}>
                {isSaved ? <BookmarkFillIcon /> : <BookmarkIcon />}
                {isSaved ? "Saved" : "Watchlist"}
              </button>
              <button
                className="tv-btn tv-btn-ghost tv-focusable"
                tabIndex={0}
                onClick={() => isWatched ? onMarkUnwatched(progressKey) : onMarkWatched(progressKey)}
              >
                <WatchedIcon /> {isWatched ? "Unwatch" : "Mark Watched"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Rest of the franchise, release order (only when this movie is part of one) */}
      <WatchOrderRow
        id={item.id}
        type="movie"
        details={details}
        apiKey={apiKey}
        onSelect={onSelect}
        watched={watched}
        onMarkWatched={onMarkWatched}
        onMarkUnwatched={onMarkUnwatched}
      />

      {/* Similar movies */}
      {similar.length > 0 && (
        <div className="section detail-section">
          <div className="section-title">More Like This</div>
          <div className="cards-row">
            {similar.map((m) => (
              <MediaCard
                key={m.id}
                item={m}
                onClick={() => onSelect(m)}
                progress={0}
                watched={watched}
                onMarkWatched={onMarkWatched}
                onMarkUnwatched={onMarkUnwatched}
              />
            ))}
          </div>
        </div>
      )}

      {showTrailer && trailerKey && (
        <TrailerModal trailerKey={trailerKey} onClose={() => setShowTrailer(false)} />
      )}
    </div>
  );
}
