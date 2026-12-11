import { describe, it, expect } from "vitest";
import {
  buildContinueWatching, maxWatchedEpisode, watchedShowIndex, landingSeason,
  isHiddenOnHome, airedToCheck,
} from "../src/utils/watchState";

const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;
const movie = (id, at, extra = {}) => ({ id, title: `M${id}`, media_type: "movie", watchedAt: at, ...extra });
const ep = (id, s, e, at) => ({ id, title: `S${id}`, media_type: "tv", season: s, episode: e, watchedAt: at });
const next = (id, s, e, at) => ({ id, title: `S${id}`, name: `S${id}`, media_type: "tv", season: s, episode: e, watchedAt: at, _isSeriesNext: true });
const cw = (args) => buildContinueWatching({ now: NOW, ...args });

describe("Continue Watching order", () => {
  it("newest first — an old Up Next card of a low-id show doesn't stay first", () => {
    const list = cw({
      history: [ep(900, 2, 3, NOW - 1 * DAY), movie(50, NOW - 2 * DAY)],
      progress: { tv_900_s2e3: 40, movie_50: 30 },
      seriesNext: {
        12: next(12, 1, 2, NOW - 30 * DAY), // e.g. the Jackie Chan anime, a month ago
        700: next(700, 3, 1, NOW - 3 * 3600 * 1000), // finished an episode 3 h ago
      },
    });
    expect(list.map((c) => c.id)).toEqual([700, 900, 50, 12]);
  });

  it("one card per show", () => {
    const list = cw({
      history: [ep(5, 1, 4, NOW - DAY)],
      progress: { tv_5_s1e4: 40 },
      seriesNext: { 5: next(5, 1, 4, NOW - 2 * DAY) },
    });
    expect(list).toHaveLength(1);
    expect(list[0]._isSeriesNext).toBeUndefined();
  });
});

describe("Continue Watching keeps what you're watching", () => {
  it("movies a few minutes in (under the old 5 %) stay", () => {
    const list = cw({ history: [movie(1, NOW - DAY)], progress: { movie_1: 3 }, timestamps: { movie_1: 300 } });
    expect(list.map((c) => c.id)).toEqual([1]);
  });

  it("a title whose server reports no progress stays (recently played)", () => {
    expect(cw({ history: [movie(2, NOW - DAY)] })).toHaveLength(1);
    expect(cw({ history: [movie(2, NOW - 20 * DAY)] })).toHaveLength(0); // long gone, nothing watched
  });

  it("opened and closed within seconds → not listed", () => {
    expect(cw({ history: [movie(3, NOW)], progress: { movie_3: 0.2 }, timestamps: { movie_3: 8 } })).toHaveLength(0);
  });

  it("watched / finished → gone", () => {
    expect(cw({ history: [movie(4, NOW)], progress: { movie_4: 50 }, watched: { movie_4: true } })).toHaveLength(0);
    expect(cw({ history: [movie(4, NOW)], progress: { movie_4: 99 } })).toHaveLength(0);
  });

  it("briefly opening another episode doesn't lose the real place", () => {
    const list = cw({
      history: [ep(8, 1, 1, NOW)], // opened E1 for a moment
      progress: { tv_8_s1e1: 0.3, tv_8_s1e4: 40 },
      timestamps: { tv_8_s1e1: 5, tv_8_s1e4: 1200 },
    });
    expect(list).toHaveLength(1);
    expect([list[0].season, list[0].episode]).toEqual([1, 4]);
  });

  it("…nor the Up Next episode", () => {
    const list = cw({
      history: [ep(9, 1, 1, NOW)],
      progress: { tv_9_s1e1: 0.3 },
      timestamps: { tv_9_s1e1: 5 },
      watched: { tv_9_s1e3: true },
      seriesNext: { 9: next(9, 1, 4, NOW - DAY) },
    });
    expect([list[0].season, list[0].episode, list[0]._isSeriesNext]).toEqual([1, 4, true]);
  });

  it("an Up Next episode already marked watched isn't offered", () => {
    const list = cw({ seriesNext: { 9: next(9, 1, 4, NOW) }, watched: { tv_9_s1e4: true } });
    expect(list).toHaveLength(0);
  });
});

describe("watched episodes", () => {
  it("finds the last watched episode per show", () => {
    const w = { tv_7_s1e10: true, tv_7_s2e1: true, tv_7_s0e1: true, movie_7: true, tv_8_s3e2: true };
    expect(maxWatchedEpisode(w, 7)).toEqual({ season: 2, episode: 1 });
    expect(maxWatchedEpisode(w, "8")).toEqual({ season: 3, episode: 2 });
    expect(maxWatchedEpisode(w, 9)).toBeNull();
  });
});

describe("where a series opens", () => {
  const seasons = [
    { season_number: 0, episode_count: 3 },
    { season_number: 1, episode_count: 10, air_date: "2024-01-01" },
    { season_number: 2, episode_count: 8, air_date: "2026-11-01" },
    { season_number: 3, episode_count: 8, air_date: "2027-06-01" },
  ];
  const today = "2026-12-11";

  it("finished season 1, season 2 out → season 2", () => {
    expect(landingSeason(seasons, { tv_1_s1e10: true }, 1, today)).toBe(2);
  });
  it("mid-season → same season", () => {
    expect(landingSeason(seasons, { tv_1_s2e3: true }, 1, today)).toBe(2);
  });
  it("next season not aired yet → stays on the last one", () => {
    expect(landingSeason(seasons, { tv_1_s2e8: true }, 1, today)).toBe(2);
  });
  it("nothing watched → season 1 (not specials)", () => {
    expect(landingSeason(seasons, {}, 1, today)).toBe(1);
  });
});

describe("Home rows hide what's watched", () => {
  const watched = { movie_1: true, tv_5_s2e8: true };
  const ctx = {
    watched,
    cwKeys: new Set(["movie_2", "tv_6"]),
    lastWatched: watchedShowIndex(watched),
    aired: {},
  };

  it("watched movie and in-progress movie are hidden, others shown", () => {
    expect(isHiddenOnHome({ id: 1 }, ctx)).toBe(true);
    expect(isHiddenOnHome({ id: 2, media_type: "movie" }, ctx)).toBe(true);
    expect(isHiddenOnHome({ id: 3, media_type: "movie" }, ctx)).toBe(false);
  });

  it("series in Continue Watching hidden; never-watched series shown", () => {
    expect(isHiddenOnHome({ id: 6, media_type: "tv" }, ctx)).toBe(true);
    expect(isHiddenOnHome({ id: 7, media_type: "tv" }, ctx)).toBe(false);
  });

  it("finished series: hidden until a newer episode airs", () => {
    const tv5 = { id: 5, media_type: "tv" };
    expect(isHiddenOnHome(tv5, ctx)).toBe(true); // not checked yet
    expect(isHiddenOnHome(tv5, { ...ctx, aired: { 5: { s: 2, e: 8 } } })).toBe(true);
    expect(isHiddenOnHome(tv5, { ...ctx, aired: { 5: { s: 3, e: 1 } } })).toBe(false); // new season
  });

  it("checks only watched series that aren't in Continue Watching, once a day", () => {
    const items = [{ id: 5, media_type: "tv" }, { id: 6, media_type: "tv" }, { id: 7, media_type: "tv" }, { id: 5, media_type: "tv" }];
    expect(airedToCheck(items, { ...ctx, now: NOW })).toEqual(["5"]);
    expect(airedToCheck(items, { ...ctx, now: NOW, aired: { 5: { s: 2, e: 8, checkedAt: NOW - 3600e3 } } })).toEqual([]);
  });
});
