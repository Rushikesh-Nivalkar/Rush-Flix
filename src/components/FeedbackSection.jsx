import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { APP_VERSION } from "../utils/updateChecker";
import { getPlayerDiag, clearPlayerDiag, formatPlayerDiag } from "../utils/playerDiag";
import { sendFeedback, feedbackFormLink } from "../utils/feedback";

const ISSUE_TYPES = [
  { value: "bug", label: "Bug Report", emoji: "🐛" },
  { value: "feature", label: "Feature Request", emoji: "✨" },
  { value: "feedback", label: "General Feedback", emoji: "💬" },
];

// Phone form: the app version only in the link (no token — the relay holds it).
const FORM_LINK = feedbackFormLink(APP_VERSION);

export default function FeedbackSection() {
  const [type, setType] = useState("bug");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState("idle"); // idle | submitting | success | error
  const [errorMsg, setErrorMsg] = useState("");
  const [issueUrl, setIssueUrl] = useState("");

  const diag = type === "bug" ? formatPlayerDiag(getPlayerDiag()) : "";

  async function handleSubmit() {
    if (!body.trim()) return;
    setStatus("submitting");
    setErrorMsg("");
    try {
      const { url } = await sendFeedback({ type, text: body, version: APP_VERSION, diag });
      if (diag) clearPlayerDiag();
      setIssueUrl(url);
      setStatus("success");
      setBody("");
      setType("bug");
    } catch (e) {
      setErrorMsg(e.message || "Network error — check internet connection.");
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <div className="feedback-section">
        <div className="feedback-success">
          <div className="feedback-success-icon">✓</div>
          <div className="feedback-success-title">Feedback submitted</div>
          {issueUrl && (
            <div className="feedback-success-url">{issueUrl}</div>
          )}
          <button
            className="tv-btn tv-btn-ghost tv-focusable"
            tabIndex={0}
            onClick={() => setStatus("idle")}
          >
            Submit another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="feedback-section">
      <div className="feedback-qr-row">
        <div className="feedback-qr-wrap">
          <QRCodeSVG
            value={FORM_LINK}
            size={120}
            bgColor="#ffffff"
            fgColor="#111111"
          />
        </div>
        <div className="feedback-qr-hint">
          <p className="feedback-qr-label">Scan to submit from your phone</p>
          <p className="feedback-qr-sub">Opens Rush Flix feedback form — no account needed</p>
        </div>
      </div>

      <div className="feedback-divider">— or submit directly —</div>

      <div className="feedback-form">
        <label className="feedback-label">Type</label>
        <select
          className="tv-input feedback-select tv-focusable"
          tabIndex={0}
          value={type}
          onChange={(e) => setType(e.target.value)}
        >
          {ISSUE_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.emoji} {t.label}
            </option>
          ))}
        </select>

        <label className="feedback-label">Description</label>
        <textarea
          className="tv-input feedback-textarea tv-focusable"
          tabIndex={0}
          rows={5}
          placeholder="Describe the bug, feature, or feedback…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={2000}
        />
        <div className="feedback-char-count">{body.length}/2000</div>
        {diag && (
          <div className="feedback-char-count">
            Includes the puzzle checks the player saw (site names only)
          </div>
        )}

        {status === "error" && (
          <div className="feedback-error">{errorMsg}</div>
        )}

        <button
          className="tv-btn tv-btn-primary tv-focusable"
          tabIndex={0}
          disabled={!body.trim() || status === "submitting"}
          onClick={handleSubmit}
        >
          {status === "submitting" ? "Submitting…" : "Submit Feedback"}
        </button>
      </div>
    </div>
  );
}
