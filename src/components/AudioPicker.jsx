import { useEffect, useState } from "react";
import {
  canProbeAudio, cachedAudio, probeAudio, cancelAudioProbe,
  defaultAudio, languageName, getAudioChoice, setAudioChoice,
} from "../utils/audioLang";

// Page state for the Audio picker. key = "movie_<id>" / "tv_<id>"; probeUrl = the
// player URL Watch would open first. Returns the languages found (only once the
// hidden check is done) and the language Watch should use — the default rule
// applies even before / without a list.
export function useAudioLanguage(key, original, probeUrl) {
  const [codes, setCodes] = useState(() => cachedAudio(key) || []);
  const [choice, setChoice] = useState(() => getAudioChoice(key));
  useEffect(() => {
    if (!probeUrl || !canProbeAudio()) return;
    let live = true;
    probeAudio(key, probeUrl).then((c) => { if (live) setCodes(c); });
    return () => { live = false; cancelAudioProbe(); };
  }, [key, probeUrl]);
  const lang = choice && (!codes.length || codes.includes(choice)) ? choice : defaultAudio(original, codes);
  const pick = (c) => { setChoice(c); setAudioChoice(key, c); };
  return { codes, lang, pick };
}

// "Audio  [ English | Hindi ]" — only when the stream really has 2+ languages.
export default function AudioPicker({ codes, value, onChange }) {
  if (!codes || codes.length < 2) return null;
  return (
    <div className="detail-audio">
      <span className="detail-audio-label">Audio</span>
      <div className="top-tabs" role="tablist" aria-label="Audio language">
        {codes.map((c) => (
          <button
            key={c}
            className={`top-tab${value === c ? " top-tab--active" : ""}`}
            role="tab"
            aria-selected={value === c}
            tabIndex={0}
            onClick={() => onChange(c)}
          >{languageName(c)}</button>
        ))}
      </div>
    </div>
  );
}
