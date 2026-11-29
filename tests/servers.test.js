// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { SERVERS, getServerUrls, serverForUrl, rememberGoodServer, getSourceUrl } from "../src/utils/api";

describe("backup servers", () => {
  beforeEach(() => { localStorage.clear(); rememberGoodServer("cineby"); });

  it("lists Cineby first, then the backups, with the same TMDB path", () => {
    const s = getServerUrls("tv", 1399, 2, 5);
    expect(s.map((x) => x.id)).toEqual(SERVERS.map((x) => x.id));
    expect(s[0].url).toBe(getSourceUrl("tv", 1399, 2, 5));
    // Cineby's base includes /embed; every server ends with the same TMDB path.
    for (const x of s) expect(new URL(x.url).pathname).toMatch(/\/tv\/1399\/2\/5$/);
    expect(new URL(getServerUrls("movie", 550)[1].url).pathname).toBe("/movie/550");
  });

  it("puts the server that last played first (this session)", () => {
    rememberGoodServer("vixsrc");
    expect(getServerUrls("movie", 550).map((x) => x.id)).toEqual(["vixsrc", "cineby", "vidrock", "vidnest"]);
    rememberGoodServer("not-a-server");
    expect(getServerUrls("movie", 550)[0].id).toBe("vixsrc");
  });

  it("recognises built-in player URLs (only those get backup servers)", () => {
    expect(serverForUrl(getSourceUrl("movie", 550))).toBe("cineby");
    expect(serverForUrl("https://vidrock.net/movie/550")).toBe("vidrock");
    expect(serverForUrl("https://example.com/video.mp4")).toBeNull();
    expect(serverForUrl("not a url")).toBeNull();
  });

  it("keeps the /tv/id/season/episode shape the Android autoplay-next relies on", () => {
    for (const x of getServerUrls("tv", 42, 1, 3)) expect(x.url).toMatch(/\/tv\/42\/1\/3$/);
  });
});
