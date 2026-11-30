import { describe, it, expect } from "vitest";
import {
  TABBED_FEEDS,
  discoverPath,
  mergeResults,
  lastPage,
  browseKey,
  getBrowseState,
  saveBrowseState,
  MAX_DISCOVER_PAGES,
  FEEDS,
  interleave,
  fetchBrowsePage,
  browseTitle,
} from "../src/utils/genreBrowse";

describe("genre Show More paging", () => {
  it("builds the same discover query as the home rows, per page, released titles only", () => {
    expect(discoverPath("movie", 28, 1, "2026-11-29")).toBe(
      "/discover/movie?with_genres=28&sort_by=vote_average.desc&vote_count.gte=100" +
      "&primary_release_date.lte=2026-11-29&page=1",
    );
    expect(discoverPath("tv", 10759, 3, "2026-11-29")).toContain("&first_air_date.lte=2026-11-29&");
    expect(discoverPath("tv", 10759, 3)).toMatch(/&page=3$/);
  });

  it("drops unreleased and undated titles from Show More pages", async () => {
    const fetcher = async () => ({
      results: [{ id: 1, release_date: "2001-01-01" }, { id: 2, release_date: "2999-01-01" }, { id: 3 }],
      total_pages: 1,
    });
    const d = await fetchBrowsePage({ kind: "feed", feed: "trendingMovies" }, 1, fetcher);
    expect(d.results.map((r) => r.id)).toEqual([1]);
  });

  it("appends a page, tags media_type and skips repeats", () => {
    const first = mergeResults([], [{ id: 1 }, { id: 2 }], "tv");
    expect(first).toEqual([{ id: 1, media_type: "tv" }, { id: 2, media_type: "tv" }]);
    const second = mergeResults(first, [{ id: 2 }, { id: 3 }, null, {}], "tv");
    expect(second.map((i) => i.id)).toEqual([1, 2, 3]);
  });

  it("keeps the same array when a page adds nothing new", () => {
    const items = mergeResults([], [{ id: 1 }], "movie");
    expect(mergeResults(items, [{ id: 1 }], "movie")).toBe(items);
    expect(mergeResults(items, undefined, "movie")).toBe(items);
  });

  it("caps paging at TMDB's 500-page limit", () => {
    expect(lastPage(12)).toBe(12);
    expect(lastPage(9000)).toBe(MAX_DISCOVER_PAGES);
    expect(lastPage(0)).toBe(1);
    expect(lastPage(undefined)).toBe(1);
  });

  it("keeps a movie and a series that share an id", () => {
    const items = mergeResults([], [{ id: 7, media_type: "movie" }, { id: 7, media_type: "tv" }]);
    expect(items.map((i) => `${i.media_type}_${i.id}`)).toEqual(["movie_7", "tv_7"]);
  });

  it("mixes movie and series pages like the home rows", () => {
    expect(interleave([[1, 2, 3], ["a"]])).toEqual([1, "a", 2, 3]);
  });

  it("fetches page N of every source for a list and tags each title's type", async () => {
    const asked = [];
    const fetcher = async (path) => {
      asked.push(path);
      const r = "2020-05-05";
      return path.startsWith("/movie")
        ? { results: [{ id: 1, release_date: r }, { id: 2, release_date: r }], total_pages: 40 }
        : { results: [{ id: 1, first_air_date: r }], total_pages: 900 };
    };
    const d = await fetchBrowsePage({ kind: "feed", feed: "topRated" }, 3, fetcher);
    expect(asked).toEqual(["/movie/top_rated?page=3", "/tv/top_rated?page=3"]);
    expect(d.results.map((r) => `${r.media_type}_${r.id}`)).toEqual(["movie_1", "tv_1", "movie_2"]);
    expect(d.totalPages).toBe(MAX_DISCOVER_PAGES);
  });

  it("still shows one source when the other fails, but reports a single-source failure", async () => {
    const half = async (path) => {
      if (path.includes("/tv")) throw new Error("down");
      return { results: [{ id: 5, release_date: "2020-01-01" }], total_pages: 2 };
    };
    const d = await fetchBrowsePage({ kind: "feed", feed: "recentlyAdded" }, 1, half);
    expect(d.results).toEqual([{ id: 5, release_date: "2020-01-01", media_type: "movie" }]);
    await expect(fetchBrowsePage({ kind: "feed", feed: "trendingTV" }, 1, half)).rejects.toThrow("down");
  });

  it("genre grids page the same discover query as the row", async () => {
    const asked = [];
    await fetchBrowsePage({ kind: "genre", type: "tv", genreId: 80, genreName: "Crime" }, 2,
      async (p) => { asked.push(p); return { results: [], total_pages: 1 }; });
    expect(asked).toEqual([discoverPath("tv", 80, 2)]);
    expect(browseTitle({ kind: "genre", type: "tv", genreName: "Crime" }).title).toBe("Crime Series");
    expect(browseTitle({ kind: "feed", feed: "trendingMovies" }).title).toBe("Trending Movies");
    expect(Object.keys(FEEDS)).toEqual(["recentlyAdded", "trendingMovies", "trendingTV", "topRated",
      "recentlyAddedMovies", "recentlyAddedTV", "topRatedMovies", "topRatedTV"]);
    // Every switch tab opens a one-type feed of the right type.
    for (const tabs of Object.values(TABBED_FEEDS)) {
      for (const [type, feed] of Object.entries(tabs)) {
        expect(FEEDS[feed].sources.map((s) => s.type)).toEqual([type]);
      }
    }
  });

  it("remembers recent grids for Back, dropping the oldest", () => {
    for (let g = 1; g <= 7; g++) {
      saveBrowseState(browseKey("movie", g), { items: [], page: g, totalPages: 9, focusIdx: 0 });
    }
    expect(getBrowseState(browseKey("movie", 1))).toBeNull();
    expect(getBrowseState(browseKey("movie", 7)).page).toBe(7);
    expect(browseKey("tv", 18)).not.toBe(browseKey("movie", 18));
  });
});
