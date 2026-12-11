import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { trailerUrl } from "../utils/trailerSources";
import { ytPlay } from "../youtube-core/youtube";

// Trailer player: a plain <iframe> with YouTube's privacy-enhanced player
// (youtube-nocookie.com), so it works in the Android app (phone + TV), the LG
// webOS app and the browser. It talks to us via the IFrame API, so we know when
// it's ready, fails, or ends. If it errors or doesn't start within
// LOAD_TIMEOUT_MS: "No trailer found". (Invidious fallbacks were removed.)

const LOAD_TIMEOUT_MS = 8000;
const YT_ORIGINS = ["https://www.youtube-nocookie.com", "https://www.youtube.com"];
const NOT_FOUND = "No trailer found.";

// Android app: the trailer plays in the app's own YouTube player (full screen; Back
// returns here) instead of a YouTube web frame inside the app's page. A frame there
// could call the app's Android functions (install, open player, …) — so the Android
// app never creates one. Browser / LG keep the frame below.
const nativePlayer = () => typeof window !== "undefined" && typeof window.RushYouTube?.play === "function";

export default function TrailerModal(props) {
  return nativePlayer() ? <NativeTrailer {...props} /> : <WebTrailer {...props} />;
}

function NativeTrailer({ trailerKey, title, onClose }) {
  useEffect(() => {
    if (/^[\w-]{11}$/.test(String(trailerKey || ""))) {
      ytPlay({ videoId: trailerKey, title: title ? `${title} — Trailer` : "Trailer" });
    }
    onClose?.(); // nothing to show here; focus goes back where it was
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function WebTrailer({ trailerKey, title, onClose }) {
  const url = useRef(trailerUrl(trailerKey, window.location.origin)).current;
  const [status, setStatus] = useState(url ? "Loading trailer…" : NOT_FOUND);
  const [failed, setFailed] = useState(!url);
  const [paused, setPaused] = useState(false);
  const frameRef = useRef(null);
  const closeRef = useRef(null);

  const fail = useCallback(() => {
    setFailed(true);
    setStatus(NOT_FOUND);
  }, []);

  // Back (Android remote/phone) and Escape close the trailer.
  useEffect(() => {
    const prev = window.__dialogClose;
    window.__dialogClose = onClose;
    const onKey = (e) => { if (e.key === "Escape" || e.key === "GoBack") { e.preventDefault(); onClose(); } };
    window.addEventListener("keydown", onKey);
    setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 50);
    return () => {
      window.__dialogClose = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Give up if the player hasn't started (status still showing) in time.
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    if (failed) return;
    const t = setTimeout(() => { if (statusRef.current) fail(); }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [failed, fail]);

  // YouTube IFrame API messages: ready / playing / ended / error.
  useEffect(() => {
    if (failed) return;
    const onMsg = (e) => {
      if (!YT_ORIGINS.includes(e.origin) || e.source !== frameRef.current?.contentWindow) return;
      let d = e.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
      if (!d || typeof d !== "object") return;
      if (d.event === "onReady") setStatus(null);
      if (d.event === "onError") fail();                          // 100/101/150/153: not embeddable here
      const state = d.event === "onStateChange" ? d.info : d.info?.playerState;
      if (state === 1) { setStatus(null); setPaused(false); }    // playing
      if (state === 2) setPaused(true);                           // paused
      if (state === 0) setTimeout(onClose, 1000);                 // ended
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [failed, fail, onClose]);

  // Ask the player to start sending events.
  const onFrameLoad = () => {
    frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*");
  };

  const togglePause = () => {
    frameRef.current?.contentWindow?.postMessage(
      JSON.stringify({ event: "command", func: paused ? "playVideo" : "pauseVideo", args: [] }), "*");
    setPaused((p) => !p);
  };

  // Rendered straight into <body>: pages animate in with a transform (.fade-in),
  // which turns position:fixed into "fixed to the page", not the screen — the
  // trailer then played off-screen (heard, not seen) when the page was scrolled.
  return createPortal(
    <div className="trailer-overlay" onClick={onClose} data-nav-trap>
      <div className="trailer-modal" onClick={(e) => e.stopPropagation()}>
        <div className="trailer-modal-header">
          <span className="trailer-modal-title">{title ? `${title} — Trailer` : "Trailer"}</span>
          <div className="trailer-controls">
            {!failed && !status && (
              <button className="trailer-btn" tabIndex={0} onClick={togglePause}>{paused ? "Play" : "Pause"}</button>
            )}
            <button ref={closeRef} className="trailer-close-btn" tabIndex={0} onClick={onClose} title="Close" aria-label="Close trailer">
              <CloseIcon />
            </button>
          </div>
        </div>
        <div className="trailer-embed-wrap" style={{ background: "#000", position: "relative" }}>
          {(status || failed) && (
            <div className={`trailer-status${failed ? " trailer-status--failed" : ""}`}>
              {status}
            </div>
          )}
          {url && !failed && (
            <iframe
              ref={frameRef}
              src={url}
              title={title ? `${title} trailer` : "Trailer"}
              onLoad={onFrameLoad}
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              // Always fully visible: the status box (z-index 2, black) covers it
              // while loading. Fading it in from opacity 0 left the video black
              // (sound only) on some Fire TV sticks.
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
            />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
