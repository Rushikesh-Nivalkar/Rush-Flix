import { describe, it, expect, vi, afterEach } from "vitest";
import relay, { buildIssue, validate, ALLOWED_ORIGINS } from "../feedback-relay/worker.js";
import { sendFeedback, feedbackFormLink } from "../src/utils/feedback";

const APP = ALLOWED_ORIGINS[0];
const post = (body, origin = APP) => new Request("https://relay.example/", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
  body: typeof body === "string" ? body : JSON.stringify(body),
});
const env = (ok = true) => ({ GITHUB_TOKEN: "test-token", LIMITER: { limit: async () => ({ success: ok }) } });

describe("feedback relay: the issue", () => {
  it("has type, version, source and the text; puzzle log only for bugs", () => {
    const i = buildIssue({ type: "bug", text: "Player stuck", version: "3.3.0", source: "app", diag: "**Puzzle checks**" });
    expect(i.title).toBe("[Bug Report] Player stuck");
    expect(i.body).toContain("**Type:** 🐛 Bug Report");
    expect(i.body).toContain("**App Version:** 3.3.0");
    expect(i.body).toContain("**Submitted via:** Rush Flix app");
    expect(i.body).toContain("---\n\n**Puzzle checks**");
    expect(i.labels).toEqual(["bug"]);
  });

  it("checks the input", () => {
    expect(validate({ type: "spam", text: "x" }).ok).toBe(false);
    expect(validate({ type: "bug", text: "   " }).ok).toBe(false);
    expect(validate({ type: "bug", text: "x".repeat(2001) }).ok).toBe(false);
    expect(validate({ type: "feature", text: "ok", diag: "ignored" }).value.diag).toBe("");
    expect(validate({ type: "bug", text: "ok", version: "<b>1</b>" }).value.version).toBe("");
  });
});

describe("feedback relay: requests", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("refuses other sites and unknown origins", async () => {
    expect((await relay.fetch(post({ type: "bug", text: "x" }, "https://evil.example"), env())).status).toBe(403);
    expect((await relay.fetch(post({ type: "bug", text: "x" }, null), env())).status).toBe(403);
    const pre = await relay.fetch(new Request("https://relay.example/", { method: "OPTIONS", headers: { Origin: APP } }), env());
    expect(pre.status).toBe(204);
    expect(pre.headers.get("Access-Control-Allow-Origin")).toBe(APP);
  });

  it("rate limits and rejects bad input", async () => {
    expect((await relay.fetch(post({ type: "bug", text: "x" }), env(false))).status).toBe(429);
    expect((await relay.fetch(post("not json"), env())).status).toBe(400);
    expect((await relay.fetch(post({ type: "nope", text: "x" }), env())).status).toBe(400);
  });

  it("files the issue with the secret token (never from the request)", async () => {
    const gh = vi.fn(async () => new Response(JSON.stringify({ number: 7, html_url: "https://github.com/x/7" }), { status: 201 }));
    vi.stubGlobal("fetch", gh);
    const res = await relay.fetch(post({ type: "feedback", text: "Love it", version: "3.3.0", source: "web" }), env());
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ number: 7, url: "https://github.com/x/7" });
    const [url, init] = gh.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/Rushikesh-Nivalkar/Rush-Flix/issues");
    expect(init.headers.Authorization).toBe("Bearer test-token");
    expect(JSON.parse(init.body).labels).toEqual(["feedback"]);
  });
});

describe("feedback relay: RushTube", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("files RushTube feedback on the Rush-Tube repo; unknown apps are refused", async () => {
    const gh = vi.fn(async () => new Response(JSON.stringify({ number: 3, html_url: "u" }), { status: 201 }));
    vi.stubGlobal("fetch", gh);
    const res = await relay.fetch(post({ app: "rushtube", type: "bug", text: "Crash", version: "1.2.0", source: "app" }), env());
    expect(res.status).toBe(201);
    expect(gh.mock.calls[0][0]).toBe("https://api.github.com/repos/Rushikesh-Nivalkar/Rush-Tube/issues");
    expect(JSON.parse(gh.mock.calls[0][1].body).body).toContain("**Submitted via:** RushTube app");
    expect((await relay.fetch(post({ app: "other", type: "bug", text: "x" }), env())).status).toBe(400);
  });
});

describe("app side", () => {
  it("phone link carries no token", () => {
    const l = feedbackFormLink("3.3.0");
    expect(l).toBe("https://rushikesh-nivalkar.github.io/Rush-Flix/feedback.html?v=3.3.0");
    expect(l).not.toMatch(/[?&]t=/);
  });

  it("sends to the relay and reports its errors", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ url: "u" }), { status: 201 }));
    expect(await sendFeedback({ type: "bug", text: " hi ", version: "1" }, "https://relay", ok)).toEqual({ url: "u" });
    expect(JSON.parse(ok.mock.calls[0][1].body)).toMatchObject({ type: "bug", text: "hi", source: "app" });
    const bad = async () => new Response(JSON.stringify({ error: "Too many" }), { status: 429 });
    await expect(sendFeedback({ type: "bug", text: "x" }, "https://relay", bad)).rejects.toThrow("Too many");
    await expect(sendFeedback({ type: "bug", text: "x" }, "")).rejects.toThrow(/set up/);
  });
});
