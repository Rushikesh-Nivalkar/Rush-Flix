import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  canPickAudio, canProbeAudio, cachedAudio, probeAudio, cancelAudioProbe,
  originalCode, languageName, languageList, defaultLanguage, audioLabel,
  getAudioChoice, setAudioChoice,
} from "../utils/audioLang";
import { AudioIcon } from "./Icons";

// Page state for the Audio button. key = "movie_<id>" / "tv_<id>" (a series shares
// one choice across its episodes); probeUrl = the player URL Watch would open first.
// The language is there at once (the pick, else the title's own language); once the
// hidden check knows what the stream has (found: null = not known yet), only those
// languages are offered and a pick the stream lacks falls back to its default.
// The hidden check (a muted player loading the stream) runs ONLY while the Audio
// list is open — never in the background when a page opens (3.4.4): on TVs it made
// movie / series pages crawl (user: the page must be all there in one go).
export function useAudioLanguage(key, original, probeUrl) {
  const [found, setFound] = useState(() => cachedAudio(key));
  const [checking, setChecking] = useState(false);
  const [choice, setChoice] = useState(() => getAudioChoice(key));
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    if (!wanted || !probeUrl || !canProbeAudio() || cachedAudio(key)) return;
    let live = true;
    setChecking(true);
    probeAudio(key, probeUrl).then((codes) => {
      if (!live) return;
      setChecking(false);
      if (codes) setFound(codes);
    });
    return () => { live = false; setChecking(false); cancelAudioProbe(key); };
  }, [key, probeUrl, wanted]);

  // The real player also reports the stream's languages (audioLang.storeFound).
  useEffect(() => {
    const onFound = (e) => {
      if (e.detail?.key !== key) return;
      setFound(cachedAudio(key));
      setChecking(false);
    };
    window.addEventListener("rf-audio-found", onFound);
    return () => window.removeEventListener("rf-audio-found", onFound);
  }, [key]);

  const orig = originalCode(original);
  // One unlabelled track ([]): nothing to choose, it plays the stream's own track.
  const choiceOk = !!choice && (found == null || found.includes(choice));
  const lang = choiceOk ? choice : defaultLanguage(original, found);
  const pick = useCallback((c) => { setChoice(c); setAudioChoice(key, c); }, [key]);
  // Opening the list: "Checking…" shows from its first frame (no "couldn't check" flash).
  const setCheck = useCallback((on) => {
    setWanted(on);
    if (on && probeUrl && canProbeAudio() && !cachedAudio(key)) setChecking(true);
  }, [key, probeUrl]);
  return { key, found, checking, lang, original: orig, pick, setCheck };
}

// "Audio · Hindi" next to Watch / Trailer. Opens the language list at once and
// checks the stream while it's open (closing it stops an unfinished check).
export default function AudioButton({ audio }) {
  const [open, setOpen] = useState(false);
  const { setCheck } = audio;
  const close = useCallback(() => { setOpen(false); setCheck(false); }, [setCheck]);
  if (!canPickAudio()) return null;
  return (
    <>
      <button
        className="tv-btn tv-btn-ghost tv-focusable audio-btn"
        tabIndex={0}
        aria-haspopup="dialog"
        onClick={() => { setCheck(true); setOpen(true); }}
      >
        <AudioIcon /> Audio · {audioLabel(audio.lang)}
      </button>
      {open && <AudioDialog audio={audio} onClose={close} />}
    </>
  );
}

// Only languages the stream really has are listed (user choice, 2026-12-11).
function statusLine(audio) {
  if (audio.checking && !audio.found) return "Checking which languages this title has…";
  if (!audio.found) return "Couldn't check the other languages; it plays in its own language.";
  if (!audio.found.length) return "This stream has one audio track, and it doesn't say which language it is. It plays that track.";
  if (audio.found.length === 1) return "This title has one audio language.";
  return `${audio.found.length} languages available`;
}

// The language list. data-nav-trap keeps the remote inside (tvNav); Back closes it
// (keys here, window.__dialogClose on Android). Picking closes it too.
function AudioDialog({ audio, onClose }) {
  const listRef = useRef(null);

  useEffect(() => {
    const opener = document.activeElement;
    const box = listRef.current;
    (box?.querySelector(".audio-opt--on") || box?.querySelector(".audio-opt"))?.focus({ preventScroll: false });
    return () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, []);

  useEffect(() => {
    window.__dialogClose = onClose;
    const handler = (e) => {
      if (e.key !== "Escape" && e.key !== "Backspace" && e.key !== "GoBack") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => {
      if (window.__dialogClose === onClose) window.__dialogClose = null;
      window.removeEventListener("keydown", handler, true);
    };
  }, [onClose]);

  const list = languageList(audio.original, audio.found);
  return createPortal(
    <div
      className="audio-panel"
      role="dialog"
      aria-modal="true"
      aria-label="Audio language"
      data-nav-trap
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="audio-panel-box">
        <div className="audio-panel-title">Audio language</div>
        <div className="audio-panel-sub">
          {audio.checking && !audio.found && <span className="audio-spinner" aria-hidden="true" />}
          {statusLine(audio)}
        </div>
        <p className="audio-panel-note">
          Languages come from the stream's own labels, which can be wrong, so we can't guarantee the audio will be in that language.
        </p>
        <div className="audio-grid" ref={listRef}>
          {!list.length && (
            <button className="audio-opt audio-opt--on tv-focusable" tabIndex={0} aria-pressed="true" onClick={onClose}>
              <span className="audio-opt-name">Default</span>
              <span className="audio-opt-tag">The stream's own audio</span>
            </button>
          )}
          {list.map((c) => {
            const tags = c === audio.original ? ["Original"] : [];
            return (
              <button
                key={c}
                className={`audio-opt tv-focusable${c === audio.lang ? " audio-opt--on" : ""}`}
                tabIndex={0}
                aria-pressed={c === audio.lang}
                onClick={() => { audio.pick(c); onClose(); }}
              >
                <span className="audio-opt-name">{languageName(c)}</span>
                {tags.length > 0 && <span className="audio-opt-tag">{tags.join(" · ")}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
