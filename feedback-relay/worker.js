// Rush Flix feedback relay (Cloudflare Worker).
//
// The app (Settings → Feedback) and the phone form (docs/feedback.html) post here;
// this turns the message into a GitHub issue on Rush-Flix. The GitHub token lives
// only here, as the Worker secret GITHUB_TOKEN (`npx wrangler secret put
// GITHUB_TOKEN`) — it is never in the app, the web page or git.
//
// POST /  { app: "rushflix"|"rushtube", type: "bug"|"feature"|"feedback", text, version,
//          source: "app"|"web", diag? }
//   → 201 { number, url } | 400 bad input | 403 wrong origin | 429 too many | 502 GitHub
// Rush Flix feedback goes to the Rush-Flix repo, RushTube's to Rush-Tube.

export const APPS = {
  rushflix: { repo: "Rushikesh-Nivalkar/Rush-Flix", name: "Rush Flix" },
  rushtube: { repo: "Rushikesh-Nivalkar/Rush-Tube", name: "RushTube" },
};
export const REPO = APPS.rushflix.repo;
export const ALLOWED_ORIGINS = ["https://localhost", "https://rushikesh-nivalkar.github.io"];
export const LIMITS = { text: 2000, version: 20, diag: 2500, body: 12000 };

const TYPES = {
  bug: { label: "Bug Report", emoji: "🐛", gh: "bug" },
  feature: { label: "Feature Request", emoji: "✨", gh: "enhancement" },
  feedback: { label: "General Feedback", emoji: "💬", gh: "feedback" },
};
const SOURCES = { app: "app", web: "web form" };

// { ok: true, value } or { ok: false, error }
export function validate(input) {
  if (!input || typeof input !== "object") return { ok: false, error: "Bad request" };
  const type = String(input.type || "");
  if (!TYPES[type]) return { ok: false, error: "Unknown feedback type" };
  const app = input.app == null ? "rushflix" : String(input.app);
  if (!APPS[app]) return { ok: false, error: "Unknown app" };
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) return { ok: false, error: "Please write something" };
  if (text.length > LIMITS.text) return { ok: false, error: "Too long" };
  const version = typeof input.version === "string" ? input.version.trim().slice(0, LIMITS.version) : "";
  const source = SOURCES[input.source] ? input.source : "web";
  const diag = type === "bug" && typeof input.diag === "string" ? input.diag.trim().slice(0, LIMITS.diag) : "";
  return { ok: true, value: { app, type, text, version: /^[\w.-]*$/.test(version) ? version : "", source, diag } };
}

export function buildIssue({ app = "rushflix", type, text, version, source, diag = "" }) {
  const t = TYPES[type];
  const snippet = text.slice(0, 60).replace(/\s+/g, " ");
  return {
    title: `[${t.label}] ${snippet}${text.length > 60 ? "…" : ""}`,
    body: [
      `**Type:** ${t.emoji} ${t.label}`,
      `**App Version:** ${version || "unknown"}`,
      `**Submitted via:** ${APPS[app].name} ${SOURCES[source]}`,
      "",
      "---",
      "",
      text,
      ...(diag ? ["", "---", "", diag] : []),
    ].join("\n"),
    labels: [t.gh],
  };
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const json = (status, data, origin) => new Response(JSON.stringify(data), {
  status,
  headers: { "Content-Type": "application/json", ...(origin ? corsHeaders(origin) : {}) },
});

// Fallback when the rate-limit binding isn't there: per Worker instance, best effort.
const recent = new Map();
function localLimit(key, now = Date.now()) {
  const list = (recent.get(key) || []).filter((t) => now - t < 60_000);
  if (list.length >= 3) return false;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 5000) recent.clear();
  return true;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.includes(origin);

    if (request.method === "OPTIONS") {
      return allowed ? new Response(null, { status: 204, headers: corsHeaders(origin) }) : new Response(null, { status: 403 });
    }
    if (request.method !== "POST") return json(405, { error: "POST only" }, allowed ? origin : null);
    if (!allowed) return json(403, { error: "Not allowed" }, null);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const ok = env.LIMITER ? (await env.LIMITER.limit({ key: ip })).success : localLimit(ip);
    if (!ok) return json(429, { error: "Too many messages — please wait a minute" }, origin);

    let input;
    try {
      const raw = await request.text();
      if (raw.length > LIMITS.body) return json(400, { error: "Too long" }, origin);
      input = JSON.parse(raw);
    } catch {
      return json(400, { error: "Bad request" }, origin);
    }
    const v = validate(input);
    if (!v.ok) return json(400, { error: v.error }, origin);
    if (!env.GITHUB_TOKEN) return json(500, { error: "Feedback isn't set up" }, origin);

    const res = await fetch(`https://api.github.com/repos/${APPS[v.value.app].repo}/issues`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "rush-flix-feedback-relay",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(buildIssue(v.value)),
    });
    if (!res.ok) return json(502, { error: `GitHub said ${res.status}` }, origin);
    const d = await res.json();
    return json(201, { number: d.number, url: d.html_url }, origin);
  },
};
