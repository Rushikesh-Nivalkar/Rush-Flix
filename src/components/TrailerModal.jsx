import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { storage } from "../utils/storage";
import { trailerSources } from "../utils/trailerSources";

// Trailer player: a plain <iframe>, so it works in the Android app (phone + TV),
// the LG webOS app and the browser. (The old version used Electron's <webview>
// tag, which doesn't exist on those platforms — it stayed on "Loading…".)
//
// Sources, in order (utils/trailerSources.js):
//   1. YouTube privacy-enhanced player (youtube-nocookie.com) — talks to us via
//      the IFrame API, so we know when it's ready, fails, or ends.
//   2. Invidious (YouTube front-ends, as listed on fmhy.net) — the Settings choice
//      first, then fallbacks. No API, so these are shown as soon as they load.
// A source that errors or doesn't start within LOAD_TIMEOUT_MS is skipped.

export const DEFAULT_INVIDIOUS_BASE = "https://inv.nadeko.net";

function getInvidiousBase() {
  return (storage.get("invidiousBase") || DEFAULT_INVIDIOUS_BASE).replace(/\/$/, "");
}

const LOAD_TIMEOUT_MS = 8000;
const YT_ORIGINS = ["https://www.youtube-nocookie.com", "https://www.youtube.com"];

export default function TrailerModal({ trailerKey, title, onClose }) {
  const sources = useRef(trailerSources(trailerKey, getInvidiousBase(), window.location.origin)).current;
  const [idx, setIdx] = useState(0);
  const [status, setStatus] = useState("Loading trailer…");
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const frameRef = useRef(null);
  const closeRef = useRef(null);
  const src = sources[idx];

  const next = useCallback(() => {
    setIdx((i) => {
      if (i + 1 >= sources.length) {
        setFailed(true);
        setStatus("This trailer isn't available right now.");
        return i;
      }
      setStatus("Trying another source…");
      return i + 1;
    });
  }, [sources.length]);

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

  // Give up on a source that hasn't started (status still showing) in time.
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    if (failed || !src) return;
    setPaused(false);
    const t = setTimeout(() => { if (statusRef.current) next(); }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [idx, failed, src, next]);

  // YouTube IFrame API messages: ready / playing / ended / error.
  useEffect(() => {
    if (!src || src.kind !== "youtube") return;
    const onMsg = (e) => {
      if (!YT_ORIGINS.includes(e.origin) || e.source !== frameRef.current?.contentWindow) return;
      let d = e.data;
      if (typeof d === "string") { try { d = JSON.parse(d); } catch { return; } }
      if (!d || typeof d !== "object") return;
      if (d.event === "onReady") setStatus(null);
      if (d.event === "onError") next();                         // 100/101/150/153: not embeddable here
      const state = d.event === "onStateChange" ? d.info : d.info?.playerState;
      if (state === 1) { setStatus(null); setPaused(false); }    // playing
      if (state === 2) setPaused(true);                           // paused
      if (state === 0) setTimeout(onClose, 1000);                 // ended
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [src, next, onClose]);

  const onFrameLoad = () => {
    if (src?.kind === "youtube") {
      // Ask the player to start sending events.
      frameRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*");
    } else {
      setStatus(null); // Invidious: no API — show it once loaded
    }
  };

  const togglePause = () => {
    if (src?.kind !== "youtube") return;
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
            {src?.kind === "youtube" && !failed && !status && (
              <button className="trailer-btn" tabIndex={0} onClick={togglePause}>{paused ? "Play" : "Pause"}</button>
            )}
            {!failed && idx + 1 < sources.length && (
              <button className="trailer-btn" tabIndex={0} onClick={next}>Other source</button>
            )}
            <button ref={closeRef} className="trailer-close-btn" tabIndex={0} onClick={onClose} title="Close" aria-label="Close trailer">
              <CloseIcon />
            </button>
          </div>
        </div>
        <div className="trailer-embed-wrap" style={{ background: "#000", position: "relative" }}>
          {(status || failed) && (
            <div className={`trailer-status${failed ? " trailer-status--failed" : ""}`}>
              {failed ? "⚠ " : ""}{status}
            </div>
          )}
          {src && !failed && (
            <iframe
              key={src.url}
              ref={frameRef}
              src={src.url}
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
