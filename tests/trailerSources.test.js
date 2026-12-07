import { describe, it, expect } from "vitest";
import { trailerUrl } from "../src/utils/trailerSources";

describe("trailer URL", () => {
  it("uses YouTube's privacy player, with the API on and our origin", () => {
    const u = new URL(trailerUrl("dQw4w9WgXcQ", "https://localhost"));
    expect(u.host).toBe("www.youtube-nocookie.com");
    expect(u.pathname).toBe("/embed/dQw4w9WgXcQ");
    expect(u.searchParams.get("enablejsapi")).toBe("1");
    expect(u.searchParams.get("autoplay")).toBe("1");
    expect(u.searchParams.get("origin")).toBe("https://localhost");
  });

  it("leaves out an origin that isn't http(s)", () => {
    expect(new URL(trailerUrl("abc123XYZ", "file://x")).searchParams.has("origin")).toBe(false);
  });

  it("refuses odd video keys (no URL injection)", () => {
    expect(trailerUrl("", "")).toBe(null);
    expect(trailerUrl("a/../b?x=1", "")).toBe(null);
    expect(trailerUrl(null, "")).toBe(null);
  });
});
