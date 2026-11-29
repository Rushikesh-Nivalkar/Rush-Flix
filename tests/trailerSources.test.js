import { describe, it, expect } from "vitest";
import { trailerSources, INVIDIOUS_FALLBACKS } from "../src/utils/trailerSources";

describe("trailer sources", () => {
  it("tries YouTube's privacy player first, with the API on and our origin", () => {
    const s = trailerSources("dQw4w9WgXcQ", "https://inv.nadeko.net", "https://localhost");
    expect(s[0].kind).toBe("youtube");
    const u = new URL(s[0].url);
    expect(u.host).toBe("www.youtube-nocookie.com");
    expect(u.pathname).toBe("/embed/dQw4w9WgXcQ");
    expect(u.searchParams.get("enablejsapi")).toBe("1");
    expect(u.searchParams.get("autoplay")).toBe("1");
    expect(u.searchParams.get("origin")).toBe("https://localhost");
  });

  it("then Invidious: the Settings choice first, no duplicates, https only", () => {
    const s = trailerSources("abc123XYZ", "https://my.invidious.example/", "https://localhost");
    const inv = s.filter((x) => x.kind === "invidious").map((x) => new URL(x.url).origin);
    expect(inv[0]).toBe("https://my.invidious.example");
    expect(new Set(inv).size).toBe(inv.length);
    expect(inv).toEqual(["https://my.invidious.example", ...INVIDIOUS_FALLBACKS]);
    const dup = trailerSources("abc123XYZ", INVIDIOUS_FALLBACKS[1], "x");
    expect(dup.filter((x) => x.kind === "invidious").length).toBe(INVIDIOUS_FALLBACKS.length);
    expect(trailerSources("abc123XYZ", "http://insecure.example", "").some((x) => x.url.startsWith("http://"))).toBe(false);
  });

  it("refuses odd video keys (no URL injection)", () => {
    expect(trailerSources("", "", "")).toEqual([]);
    expect(trailerSources("a/../b?x=1", "", "")).toEqual([]);
    expect(trailerSources(null, "", "")).toEqual([]);
  });
});
