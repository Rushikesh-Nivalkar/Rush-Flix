import { describe, it, expect } from "vitest";
import { migrateLayout, HOME_ROWS } from "../src/utils/homeLayout.js";

describe("home layout: Trending Movies + Trending Series → Trending", () => {
  it("keeps the merged row where the first of the two was", () => {
    const { order } = migrateLayout(["continue", "trendingTV", "topRated", "trendingMovies", "genreMovies"], null);
    expect(order).toEqual(["continue", "trending", "topRated", "genreMovies"]);
  });

  it("shows it if either was shown, hides it only if both were hidden", () => {
    expect(migrateLayout(null, { trendingMovies: false, trendingTV: true, topRated: false }).visible)
      .toEqual({ trending: true, topRated: false });
    expect(migrateLayout(null, { trendingMovies: false, trendingTV: false }).visible).toEqual({ trending: false });
  });

  it("leaves new or empty layouts alone", () => {
    expect(migrateLayout(null, null)).toEqual({ order: null, visible: null });
    expect(migrateLayout(["trending", "topRated"], { trending: false }))
      .toEqual({ order: ["trending", "topRated"], visible: { trending: false } });
  });

  it("has one Trending row and no old ids", () => {
    const ids = HOME_ROWS.map((r) => r.id);
    expect(ids).toContain("trending");
    expect(ids).not.toContain("trendingMovies");
    expect(ids).not.toContain("trendingTV");
  });
});
