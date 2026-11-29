import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { storage, STORAGE_KEYS, getCurrentPStore } from "../utils/storage";
import {
  getSourceUrl, checkSourceRedirect, saveSourceRedirect,
  getServerUrls, serverForUrl, rememberGoodServer,
} from "../utils/api";
import { fetchAniSkipTimings } from "../utils/aniSkip";
import { fetchSubtitleUrl, revokeSubtitleUrl } from "../utils/subtitleFetch";
import { SUBTITLE_LANGUAGES } from "../utils/subtitles";
import { keepAwake } from "../utils/platform";

const UP_NEXT_DELAY = 10;

function detectMode(u) {
  if (!u) return "input";
  if (/\.(mp4|mkv|webm|m3u8|ts|mov|avi)(\?|$)/i.test(u)) return "video";
  return "iframe";
}

export default function TVPlayer({
  title,
  progressKey,
  initialProgress = 0,
  initialTimestamp = 0,
  onProgress,
  onTimestamp = null,
  onClose,
  apiKey,
  tmdbId,
  mediaType,
  season,
  episode,
  prefilledUrl = "",
  // Episode navigation
  episodeList = [],
  currentEpIndex = -1,
  onNextEpisode = null,
  onEpisodeChange = null,
  // AniSkip
  malId = null,
  // Network
  offline = false,
  skipGate = false,
}) {
  const [url, setUrl] = useState(() => {
    const initUrl = prefilledUrl || (storage.get(STORAGE_KEYS.CUSTOM_SOURCES) || {})[progressKey] || "";
    return initUrl;
  });
  const [urlInput, setUrlInput] = useState("");
  const [mode, setMode] = useState(() => {
    const initUrl = prefilledUrl || (storage.get(STORAGE_KEYS.CUSTOM_SOURCES) || {})[progressKey] || "";
    return detectMode(initUrl);
  });
  const [buffering, setBuffering] = useState(false);
  const [videoError, setVideoError] = useState(false);
  const [showEpList, setShowEpList] = useState(false);
  const [upNextCountdown, setUpNextCountdown] = useState(null);
  const [skipIntroSegment, setSkipIntroSegment] = useState(null);
  const [showSkipIntro, setShowSkipIntro] = useState(false);
  // Subtitles
  const [subtitleUrl, setSubtitleUrl] = useState(null);
  const [subtitleEnabled, setSubtitleEnabled] = useState(false);
  const [subtitleLang, setSubtitleLang] = useState(
    () => getCurrentPStore().get(STORAGE_KEYS.SUBTITLE_LANG) || "en",
  );
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [subtitleLoading, setSubtitleLoading] = useState(false);
  const [iframeActive, setIframeActive] = useState(skipGate);
  const [showDebug, setShowDebug] = useState(false);

  useEffect(() => {
    window.__tvPlayerActive = true;
    const handler = () => onClose();
    window.addEventListener("rushflix:closeTVPlayer", handler);
    return () => {
      window.__tvPlayerActive = false;
      window.removeEventListener("rushflix:closeTVPlayer", handler);
    };
  }, [onClose]);

  const subtitleSize = getCurrentPStore().get(STORAGE_KEYS.SUBTITLE_SIZE) || "medium";
  const subtitlePosition = getCurrentPStore().get(STORAGE_KEYS.SUBTITLE_POSITION) || "bottom";

  const videoRef = useRef(null);
  const iframeRef = useRef(null);
  const progressInterval = useRef(null);
  const countdownInterval = useRef(null);
  const inputRef = useRef(null);
  const positionRestored = useRef(false);

  const introSkipMode = getCurrentPStore().get(STORAGE_KEYS.INTRO_SKIP_MODE) || "prompt";
  const introSkipDuration = getCurrentPStore().get(STORAGE_KEYS.INTRO_SKIP_DURATION) || 90;
  const hasNextEp = currentEpIndex >= 0 && currentEpIndex < episodeList.length - 1;
  const nextEp = hasNextEp ? episodeList[currentEpIndex + 1] : null;
  const hasNextEpRef = useRef(false);
  const startUpNextRef = useRef(null);

  // Auto-focus URL input
  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, []);

  // Cleanup intervals on unmount
  useEffect(() => {
    return () => {
      clearInterval(progressInterval.current);
      clearInterval(countdownInterval.current);
    };
  }, []);

  // Keep refs in sync for use inside event listeners
  useEffect(() => { hasNextEpRef.current = hasNextEp; }, [hasNextEp]);
  useEffect(() => { startUpNextRef.current = startUpNext; });

  // postMessage listener: auto-trigger Up Next when iframe player signals end
  useEffect(() => {
    if (mode !== "iframe") return;
    function onMsg(e) {
      if (!hasNextEpRef.current) return;
      const d = e.data;
      const ended =
        d === "ended" ||
        d?.event === "ended" ||
        d?.type === "ended" ||
        d?.data?.ended === true;
      if (ended) startUpNextRef.current?.();
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [mode]);

  // Keyboard: back, skip ±10s, toggle episode list
  useEffect(() => {
    const handler = (e) => {
      if (e.key === "d" || e.key === "D") { setShowDebug((v) => !v); return; }
      if (e.key === "Backspace" || e.key === "Escape" || e.key === "GoBack") {
        if (showEpList) { e.preventDefault(); setShowEpList(false); return; }
        if (upNextCountdown !== null) { e.preventDefault(); cancelUpNext(); return; }
        e.preventDefault();
        onClose();
        return;
      }
      // In iframe mode: seek via native bridge (APK) or postMessage fallback (browser)
      if (mode === "iframe") {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          e.stopImmediatePropagation();
          const delta = e.key === "ArrowRight" ? 10 : -10;
          if (window.RushFlixBridge) {
            try { window.RushFlixBridge.seekRelative(delta); } catch {}
          } else {
            try { iframeRef.current?.contentWindow?.postMessage({ type: "rushflix_seek_relative", delta }, "*"); } catch {}
          }
        }
        return;
      }

      if (mode !== "video" || !videoRef.current) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        videoRef.current.currentTime = Math.min(
          videoRef.current.currentTime + 10,
          videoRef.current.duration || Infinity,
        );
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        videoRef.current.currentTime = Math.max(videoRef.current.currentTime - 10, 0);
      }
      if (e.key === "ArrowDown" && episodeList.length > 1) {
        e.preventDefault();
        setShowEpList((v) => !v);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, mode, showEpList, upNextCountdown, episodeList.length]);

  // Fetch intro timings: AniSkip for anime, fixed window for all other content
  useEffect(() => {
    if (introSkipMode === "off") { setSkipIntroSegment(null); return; }
    if (malId && episode) {
      fetchAniSkipTimings(malId, episode).then((timings) => {
        if (timings?.intro) setSkipIntroSegment(timings.intro);
      }).catch(() => {});
    } else {
      setSkipIntroSegment({ startTime: 0, endTime: introSkipDuration });
    }
  }, [malId, episode, introSkipMode, introSkipDuration]);

  // Apply subtitle size CSS var
  useEffect(() => {
    const sizeMap = { small: "1.1rem", medium: "1.6rem", large: "2.2rem" };
    document.documentElement.style.setProperty("--sub-size", sizeMap[subtitleSize] || "1.6rem");
    return () => document.documentElement.style.removeProperty("--sub-size");
  }, [subtitleSize]);

  // Apply subtitle cue position after track loads
  useEffect(() => {
    if (!subtitleUrl || !videoRef.current) return;
    const video = videoRef.current;
    const applyPosition = () => {
      const track = video.textTracks[0];
      if (!track || !track.cues) return;
      const lineVal = subtitlePosition === "top" ? 10 : 90;
      for (const cue of track.cues) {
        cue.line = lineVal;
        cue.snapToLines = false;
      }
    };
    const onLoad = () => applyPosition();
    video.addEventListener("loadedmetadata", onLoad);
    applyPosition();
    return () => video.removeEventListener("loadedmetadata", onLoad);
  }, [subtitleUrl, subtitlePosition]);

  // Fetch subtitles when video mode active and TMDB ID known
  useEffect(() => {
    if (mode !== "video" || !tmdbId) return;
    const subtitlePref = getCurrentPStore().get(STORAGE_KEYS.SUBTITLE_ENABLED);
    if (subtitlePref === false) return;
    let cancelled = false;
    setSubtitleLoading(true);
    fetchSubtitleUrl(tmdbId, mediaType, season, episode, subtitleLang).then((url) => {
      if (cancelled) return;
      if (url) {
        setSubtitleUrl(url);
        setSubtitleEnabled(true);
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setSubtitleLoading(false); });
    return () => { cancelled = true; };
  }, [mode, tmdbId, mediaType, season, episode, subtitleLang]);

  // Revoke blob URLs on unmount
  useEffect(() => {
    return () => { if (subtitleUrl) revokeSubtitleUrl(subtitleUrl); };
  }, [subtitleUrl]);

  // Progress save interval (every 5s when playing)
  const saveProgress = useCallback(() => {
    const v = videoRef.current;
    if (!v || !v.duration) return;
    onProgress?.((v.currentTime / v.duration) * 100);
  }, [onProgress]);

  useEffect(() => {
    if (mode !== "video") return;
    progressInterval.current = setInterval(saveProgress, 5000);
    return () => clearInterval(progressInterval.current);
  }, [mode, saveProgress]);

  // Reset iframe gate on source/url change so the Watch button reappears.
  useEffect(() => { if (!skipGate) setIframeActive(false); }, [url, skipGate]);

  // Direct-video mode: release the screen-on hold when the player closes.
  // (Embed playback is handled natively by the overlay player in MainActivity.)
  useEffect(() => () => keepAwake("video", false), []);

  // APK only: probe the player's base URL for redirects. If the domain changed,
  // silently save the new base and reload the player URL. Transparent to user.
  useEffect(() => {
    if (mode !== "iframe" || !tmdbId) return;
    let cancelled = false;
    checkSourceRedirect().then((newOrigin) => {
      if (cancelled || !newOrigin || !saveSourceRedirect(newOrigin)) return;
      const newUrl = getSourceUrl(mediaType, tmdbId, season, episode);
      console.log(`[RF] redirect auto-update: → ${newOrigin} | url="${newUrl}"`);
      setUrl(newUrl);
    });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-focus iframe on mount so TV D-pad input hits the embedded player immediately.
  useEffect(() => {
    if (mode !== "iframe") return;
    const t = setTimeout(() => iframeRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [mode, url]);

  // Debug: log url/mode on every change
  useEffect(() => {
    console.log(`[RF] state url="${url}" mode=${mode} bridge=${!!window.RushFlixBridge} skipGate=${skipGate} iframeActive=${iframeActive}`);
  }, [url, mode, skipGate, iframeActive]);

  // Backup servers: the built-in player (Cineby URL for this title) gets the full
  // server list; custom URLs (Sources, direct links) stay single.
  // Frozen per title/episode: remembering a good server must not reorder the list
  // under a server that's already playing.
  const servers = useMemo(
    () => (tmdbId && serverForUrl(url) === "cineby" ? getServerUrls(mediaType, tmdbId, season, episode) : null),
    [url, tmdbId, mediaType, season, episode],
  );
  const [serverIdx, setServerIdx] = useState(0);
  const [showServers, setShowServers] = useState(false);
  useEffect(() => { setServerIdx(0); setShowServers(false); }, [url]);
  const iframeSrc = servers ? servers[Math.min(serverIdx, servers.length - 1)].url : url;

  // Open native overlay WebView when an embed URL is active (APK only).
  // Falls back gracefully — browser keeps using the <iframe> below.
  // With servers, Android switches to the next one by itself if nothing plays.
  useEffect(() => {
    if (mode !== "iframe" || !url) return;
    const bridge = window.RushFlixBridge;
    if (!bridge) return;
    const seekTo = initialTimestamp > 30 ? Math.floor(initialTimestamp) : 0;
    if (servers && typeof bridge.openPlayerServers === "function") {
      bridge.openPlayerServers(JSON.stringify(servers), seekTo);
    } else {
      bridge.openPlayer(url, seekTo);
    }
    return () => { try { bridge.closePlayer(); } catch {} };
  }, [url, mode]); // initialTimestamp / servers excluded — don't reopen on prop update

  // Listen for progress and player-closed messages from the native bridge.
  // rushflix_progress: relayed by RushFlixProgress JavascriptInterface every 5s.
  // rushflix_player_closed: fired when user presses Back on the TV remote.
  // rushflix_episode: the player moved to another episode in place (autoplay next).
  useEffect(() => {
    if (mode !== "iframe") return;
    const handler = (e) => {
      const d = e.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "rushflix_progress") {
        const { currentTime, duration } = d;
        if (!duration) return;
        onProgress?.((currentTime / duration) * 100);
        onTimestamp?.(currentTime);
      }
      if (d.type === "rushflix_player_closed") {
        onClose();
      }
      if (d.type === "rushflix_episode") {
        onEpisodeChange?.(d.season, d.episode);
      }
      // A server actually played → start with it for the rest of this session.
      if (d.type === "rushflix_server_ok" && typeof d.id === "string") {
        rememberGoodServer(d.id);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [mode, onProgress, onTimestamp, onClose, onEpisodeChange]);

  // Browser fallback: focus iframe on load (no postMessage — no injected script in browser).
  const handleIframeLoad = useCallback(() => {
    console.log(`[RF] iframe loaded url="${url}"`);
    iframeRef.current?.focus();
  }, [url]);

  // Restore seek position once video metadata is loaded
  const handleCanPlay = useCallback(() => {
    setBuffering(false);
    setVideoError(false);
    if (!positionRestored.current && initialProgress > 5) {
      const v = videoRef.current;
      if (v && v.duration > 0) {
        v.currentTime = (initialProgress / 100) * v.duration;
        positionRestored.current = true;
      }
    }
  }, [initialProgress]);

  // Time update: skip intro detection
  const handleTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v || !skipIntroSegment || introSkipMode === "off") return;
    const t = v.currentTime;
    const { startTime, endTime } = skipIntroSegment;
    if (t >= startTime && t <= endTime) {
      if (introSkipMode === "auto") {
        v.currentTime = endTime;
        setShowSkipIntro(false);
      } else {
        setShowSkipIntro(true);
      }
    } else {
      setShowSkipIntro(false);
    }
  }, [skipIntroSegment, introSkipMode]);

  // Up Next countdown
  function startUpNext() {
    if (!hasNextEp || !nextEp) return;
    setUpNextCountdown(UP_NEXT_DELAY);
    let remaining = UP_NEXT_DELAY;
    countdownInterval.current = setInterval(() => {
      remaining -= 1;
      setUpNextCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(countdownInterval.current);
        playNextEp();
      }
    }, 1000);
  }

  function cancelUpNext() {
    clearInterval(countdownInterval.current);
    setUpNextCountdown(null);
  }

  function playNextEp() {
    cancelUpNext();
    if (nextEp && onNextEpisode) onNextEpisode(nextEp);
  }

  function handleVideoEnded() {
    onProgress?.(100);
    if (hasNextEp) startUpNext();
  }

  function handlePlay() {
    const target = urlInput.trim() || url;
    if (!target) return;
    console.log(`[RF] play: "${target}" → mode=${detectMode(target)}`);
    const sources = storage.get(STORAGE_KEYS.CUSTOM_SOURCES) || {};
    sources[progressKey] = target;
    storage.set(STORAGE_KEYS.CUSTOM_SOURCES, sources);
    setUrl(target);
    setMode(detectMode(target));
    setVideoError(false);
    positionRestored.current = false;
  }

  // ── Up Next overlay ────────────────────────────────────────────────────────
  const UpNextOverlay = upNextCountdown !== null && nextEp ? (
    <div className="up-next-overlay">
      <div className="up-next-label">Up Next</div>
      <div className="up-next-ep">E{nextEp.episode_number} · {nextEp.name}</div>
      <div className="up-next-countdown">{upNextCountdown}s</div>
      <div className="up-next-actions">
        <button className="tv-btn tv-btn-primary tv-focusable" tabIndex={0} onClick={playNextEp}>
          Play Now
        </button>
        <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={cancelUpNext}>
          Cancel
        </button>
      </div>
    </div>
  ) : null;

  const NextEpButton = mode === "iframe" && hasNextEp && nextEp && upNextCountdown === null ? (
    <div className="next-ep-btn-wrap">
      <button
        className="tv-btn tv-btn-ghost tv-focusable next-ep-btn"
        tabIndex={0}
        onClick={playNextEp}
      >
        Next: E{nextEp.episode_number} · {nextEp.name} →
      </button>
    </div>
  ) : null;

  // ── Episode list overlay ───────────────────────────────────────────────────
  const EpListOverlay = showEpList && episodeList.length > 0 ? (
    <div className="ep-list-overlay">
      <div className="ep-list-overlay-title">Episodes</div>
      <div className="ep-list-overlay-scroll">
        {episodeList.map((ep, i) => (
          <button
            key={ep.id || ep.episode_number}
            className={`ep-list-overlay-item tv-focusable${i === currentEpIndex ? " current" : ""}`}
            tabIndex={0}
            onClick={() => {
              setShowEpList(false);
              cancelUpNext();
              if (i !== currentEpIndex && onNextEpisode) onNextEpisode(ep);
            }}
          >
            {i === currentEpIndex && <span className="ep-list-playing">▶</span>}
            <span className="ep-list-num">E{ep.episode_number}</span>
            <span className="ep-list-name">{ep.name}</span>
          </button>
        ))}
      </div>
      <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={() => setShowEpList(false)}>
        Close
      </button>
    </div>
  ) : null;

  return (
    <div className="tv-player-overlay">
      {offline && (
        <div className="player-offline-banner">No internet · Playback may fail</div>
      )}

      {/* ── Debug overlay (press D to toggle) ────────────────────────────── */}
      {showDebug && (
        <div style={{
          position: "fixed", top: 60, right: 20, zIndex: 9999,
          background: "rgba(0,0,0,0.88)", color: "#0f0", fontFamily: "monospace",
          fontSize: 13, padding: "12px 16px", borderRadius: 8, maxWidth: 440,
          border: "1px solid #333", pointerEvents: "none", lineHeight: 1.7,
        }}>
          <div style={{ color: "#ff0", marginBottom: 6, fontWeight: "bold" }}>[RF DEBUG] — D to hide</div>
          <div>mode: <b>{mode}</b></div>
          <div>source: <b>{servers ? servers[serverIdx]?.name : (serverForUrl(url) || "custom")}</b></div>
          <div>skipGate: <b>{String(skipGate)}</b></div>
          <div>iframeActive: <b>{String(iframeActive)}</b></div>
          <div>bridge: <b>{String(!!window.RushFlixBridge)}</b></div>
          <div>offline: <b>{String(offline)}</b></div>
          <div>buffering: <b>{String(buffering)}</b></div>
          <div>videoError: <b>{String(videoError)}</b></div>
          <div>introMode: <b>{introSkipMode}</b></div>
          <div>skipSeg: <b>{skipIntroSegment ? `${skipIntroSegment.startTime}–${skipIntroSegment.endTime}s` : "none"}</b></div>
          <div style={{ marginTop: 6, wordBreak: "break-all", color: "#8ff" }}>url: {url || "(none)"}</div>
        </div>
      )}

      {/* ── URL input screen ─────────────────────────────────────────────── */}
      {mode === "input" && (
        <div className="tv-player-input-screen">
          <div className="tv-player-title">{title}</div>
          {season != null && (
            <div className="tv-player-episode">Season {season} · Episode {episode}</div>
          )}
          <div className="tv-player-hint">
            Enter a direct video URL (MP4, HLS) or embed URL to play
          </div>
          <div className="tv-player-url-row">
            <input
              ref={inputRef}
              className="tv-input tv-player-url-input"
              type="url"
              placeholder="https://example.com/video.mp4"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handlePlay();
                if (e.key === "Escape") onClose();
              }}
            />
            <button className="tv-btn tv-btn-primary tv-focusable" tabIndex={0} onClick={handlePlay}>
              Play
            </button>
          </div>
          <button className="tv-btn tv-btn-ghost tv-focusable mt-lg" tabIndex={0} onClick={onClose}>
            Cancel
          </button>
          <div className="tv-player-tip">
            Tip: Add video sources in Sources to skip this step.
          </div>
        </div>
      )}

      {/* ── Native video player ──────────────────────────────────────────── */}
      {mode === "video" && (
        <div className="tv-video-wrap">
          <video
            ref={videoRef}
            className="tv-video"
            src={url}
            autoPlay
            controls
            onTimeUpdate={handleTimeUpdate}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => { setBuffering(false); setVideoError(false); keepAwake("video", true); }}
            onPause={() => keepAwake("video", false)}
            onCanPlay={handleCanPlay}
            onError={() => {
              const v = videoRef.current;
              const code = v?.error?.code;
              const msg = v?.error?.message || "unknown";
              console.error(`[RF] video error: code=${code} msg="${msg}" url="${url}"`);
              setVideoError(true);
              setBuffering(false);
              keepAwake("video", false);
            }}
            onEnded={(e) => { keepAwake("video", false); handleVideoEnded(e); }}
          >
            {subtitleUrl && (
              <track
                kind="subtitles"
                src={subtitleUrl}
                default={subtitleEnabled}
                label={SUBTITLE_LANGUAGES.find((l) => l.code === subtitleLang)?.label || subtitleLang}
                srcLang={subtitleLang}
              />
            )}
          </video>

          {buffering && !videoError && (
            <div className="player-buffering"><div className="spinner" /></div>
          )}

          {videoError && (
            <div className="player-error">
              <div className="player-error-title">Playback error</div>
              <div className="player-error-sub">Cannot load video. Check URL or network.</div>
              <div className="player-error-actions">
                <button
                  className="tv-btn tv-btn-primary tv-focusable"
                  tabIndex={0}
                  onClick={() => {
                    setVideoError(false);
                    positionRestored.current = false;
                    const v = videoRef.current;
                    if (v) { v.load(); v.play().catch(() => {}); }
                  }}
                >
                  Retry
                </button>
                <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={() => { setMode("input"); setVideoError(false); }}>
                  Change URL
                </button>
                <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={onClose}>
                  Close
                </button>
              </div>
            </div>
          )}

          {/* Subtitle controls */}
          {tmdbId && mode === "video" && (
            <div className="subtitle-controls">
              <button
                className={`subtitle-toggle-btn tv-focusable${subtitleEnabled && subtitleUrl ? " active" : ""}`}
                tabIndex={0}
                disabled={subtitleLoading || !subtitleUrl}
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  const track = v.textTracks[0];
                  if (track) {
                    const next = !subtitleEnabled;
                    track.mode = next ? "showing" : "hidden";
                    setSubtitleEnabled(next);
                    getCurrentPStore().set(STORAGE_KEYS.SUBTITLE_ENABLED, next);
                  }
                }}
              >
                {subtitleLoading ? "CC …" : subtitleUrl ? (subtitleEnabled ? "CC On" : "CC Off") : "CC N/A"}
              </button>
              {subtitleUrl && (
                <button
                  className="subtitle-lang-btn tv-focusable"
                  tabIndex={0}
                  onClick={() => setShowLangPicker((v) => !v)}
                >
                  {SUBTITLE_LANGUAGES.find((l) => l.code === subtitleLang)?.label || subtitleLang}
                </button>
              )}
              {showLangPicker && (
                <div className="subtitle-lang-picker">
                  {SUBTITLE_LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      className={`subtitle-lang-option tv-focusable${l.code === subtitleLang ? " selected" : ""}`}
                      tabIndex={0}
                      onClick={() => {
                        setSubtitleLang(l.code);
                        getCurrentPStore().set(STORAGE_KEYS.SUBTITLE_LANG, l.code);
                        setShowLangPicker(false);
                        setSubtitleUrl(null);
                      }}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {showSkipIntro && introSkipMode === "prompt" && (
            <button
              className="skip-intro-btn tv-focusable"
              tabIndex={0}
              onClick={() => {
                if (videoRef.current && skipIntroSegment) {
                  videoRef.current.currentTime = skipIntroSegment.endTime;
                }
                setShowSkipIntro(false);
              }}
            >
              Skip Intro →
            </button>
          )}

          {hasNextEp && upNextCountdown === null && (
            <button className="next-ep-btn tv-focusable" tabIndex={0} onClick={playNextEp}>
              Next: E{nextEp.episode_number} →
            </button>
          )}

          {episodeList.length > 1 && (
            <button className="ep-list-toggle-btn tv-focusable" tabIndex={0} onClick={() => setShowEpList((v) => !v)}>
              ☰ Episodes
            </button>
          )}

          <button className="tv-player-close tv-focusable" tabIndex={0} onClick={onClose}>
            ✕ Close
          </button>

          {UpNextOverlay}
          {NextEpButton}
          {EpListOverlay}
        </div>
      )}

      {/* ── Iframe embed player ──────────────────────────────────────────── */}
      {mode === "iframe" && (
        <div className="tv-iframe-wrap">
          {!window.RushFlixBridge && (
            <iframe
              key={iframeSrc}
              ref={iframeRef}
              className="tv-iframe"
              src={iframeSrc}
              allow="autoplay; fullscreen; picture-in-picture"
              onLoad={handleIframeLoad}
            />
          )}
          {/* LG / browser: can't see inside the player to switch by itself, so a
              Server button is always there. (Android has its own native menu.) */}
          {!window.RushFlixBridge && servers && servers.length > 1 && (
            <div className="server-switch">
              <button
                className="server-switch-btn tv-focusable"
                tabIndex={0}
                onClick={() => setShowServers((v) => !v)}
              >
                Server: {servers[serverIdx]?.name}
              </button>
              {showServers && (
                <div className="server-switch-list" data-nav-trap>
                  {servers.map((s, i) => (
                    <button
                      key={s.id}
                      className={`server-switch-item tv-focusable${i === serverIdx ? " current" : ""}`}
                      tabIndex={0}
                      onClick={() => {
                        setServerIdx(i);
                        setShowServers(false);
                        rememberGoodServer(s.id);
                      }}
                    >
                      {i === serverIdx ? "▶ " : ""}{s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
