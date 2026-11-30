import { describe, it, expect } from "vitest";
import { PLATFORMS, platformTileBg } from "../src/utils/platforms.js";
import { discoverPath, platformTopPath, browseKeyFor, browseTitle, browseSources } from "../src/utils/genreBrowse.js";

describe("platform lists", () => {
  const nf = { id: 8, name: "Netflix", region: "AU" };

  it("every platform has a two-letter region", () => {
    for (const p of PLATFORMS) expect(p.region).toMatch(/^[A-Z]{2}$/);
  });

  it("Top 10: popular, released, on that platform in its region, included in the plan", () => {
    const p = platformTopPath("tv", nf, "2026-11-30");
    expect(p).toMatch(/^\/discover\/tv\?sort_by=popularity\.desc/);
    expect(p).toContain("first_air_date.lte=2026-11-30");
    expect(p).toContain("with_watch_providers=8&watch_region=AU");
    expect(p).toContain("with_watch_monetization_types=flatrate%7Cfree%7Cads");
  });

  it("genre rows add the platform; Home's path is unchanged", () => {
    expect(discoverPath("movie", 28, 1, "2026-11-30", nf)).toContain("with_genres=28");
    expect(discoverPath("movie", 28, 1, "2026-11-30", nf)).toContain("with_watch_providers=8&watch_region=AU");
    expect(discoverPath("movie", 28, 1, "2026-11-30")).not.toContain("watch_");
  });

  it("Show More grid: own cache key, title and source per platform", () => {
    const browse = { kind: "genre", type: "movie", genreId: 28, genreName: "Action", provider: nf };
    expect(browseKeyFor(browse)).toBe("movie_28_p8");
    expect(browseKeyFor({ ...browse, provider: undefined })).toBe("movie_28");
    expect(browseTitle(browse).title).toBe("Action Movies on Netflix");
    expect(browseSources(browse)[0].path).toContain("with_watch_providers=8");
    expect(browseSources(browse)[0].path).not.toMatch(/&page=/);
  });
});

describe("platforms", () => {
  it("has unique provider ids, networks and names", () => {
    for (const key of ["id", "network", "name"]) {
      expect(new Set(PLATFORMS.map((p) => p[key])).size).toBe(PLATFORMS.length);
    }
  });

  it("includes the platforms asked for", () => {
    const names = PLATFORMS.map((p) => p.name);
    for (const n of ["Netflix", "Prime Video", "AMC+", "Apple TV+", "Crunchyroll", "Disney+", "Hulu", "JioHotstar"]) {
      expect(names).toContain(n);
    }
  });

  it("every tile has a TMDB logo path and a 6-digit hex colour", () => {
    for (const p of PLATFORMS) {
      expect(p.logo).toMatch(/^\/[A-Za-z0-9]+\.(png|svg|jpg)$/);
      expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("builds a gradient with 8-digit hex alphas (works on old webOS Chromium)", () => {
    expect(platformTileBg("#e50914")).toBe(
      "linear-gradient(165deg, #e50914e6 0%, #e5091499 45%, #e5091433 100%), #141414");
  });
});
