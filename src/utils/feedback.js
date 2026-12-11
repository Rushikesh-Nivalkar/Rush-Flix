// Feedback goes through our relay (feedback-relay/, a Cloudflare Worker) which files
// it as a GitHub issue. No GitHub token is in the app. The URL is not a secret.
// Deployed 2026-12-11 (feedback-relay/README.md).
export const FEEDBACK_RELAY_URL = "https://rush-flix-feedback.rushflix.workers.dev/";

export const FEEDBACK_FORM_URL = "https://rushikesh-nivalkar.github.io/Rush-Flix/feedback.html";

// Phone form link (QR): the app version only — nothing secret.
export const feedbackFormLink = (version) => `${FEEDBACK_FORM_URL}?v=${encodeURIComponent(version || "")}`;

// → { url } on success; throws Error(message) otherwise.
export async function sendFeedback({ type, text, version, diag = "" }, relayUrl = FEEDBACK_RELAY_URL, doFetch = fetch) {
  if (!relayUrl) throw new Error("Feedback isn't set up in this version.");
  const res = await doFetch(relayUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, text: String(text || "").trim(), version, diag, source: "app" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Couldn't send (${res.status})`);
  return { url: data.url || "" };
}
