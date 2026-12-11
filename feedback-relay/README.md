# Rush Flix feedback relay

A tiny Cloudflare Worker (free plan). The app's Settings → Feedback and the phone
form (`docs/feedback.html`) send feedback here; the Worker files it as a GitHub issue
on `Rushikesh-Nivalkar/Rush-Flix`. The GitHub token lives **only** in the Worker as a
secret — never in the app, the web page or git.

- Accepts `POST /` with `{ type, text, version, source, diag? }` from
  `https://localhost` (the Android app) and `https://rushikesh-nivalkar.github.io`
  (the web form) only; 3 messages a minute per IP; text ≤ 2000 characters.
- Tests: `tests/feedbackRelay.test.js` in the app.

## Set up / redeploy (from this folder)

1. `npx wrangler login` — approve in the browser (Cloudflare account).
2. GitHub token: github.com → Settings → Developer settings → Fine-grained tokens →
   new token, **only** the Rush-Flix repository, permission **Issues: Read and write**,
   nothing else. Then `npx wrangler secret put GITHUB_TOKEN` and paste it there
   (it goes straight to Cloudflare; don't save it anywhere else).
3. `npx wrangler deploy` → prints the Worker URL
   (`https://rush-flix-feedback.<your-subdomain>.workers.dev`). It's not a secret;
   it goes in `src/utils/feedback.js` (`FEEDBACK_RELAY_URL`) and `docs/feedback.html`.

To change the token later: repeat step 2 (no redeploy needed), then delete the old
token on GitHub.
