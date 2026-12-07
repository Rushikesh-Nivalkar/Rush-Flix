import { describe, it, expect } from "vitest";
import { collectBackupData, restoreBackupData, normalizeWatchlist } from "../src/utils/dataTransfer";

// Minimal localStorage stand-in.
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    dump: () => Object.fromEntries(m),
  };
}

describe("full backup", () => {
  it("keeps all Rush Flix data except the TMDB token, caches and other apps' keys", () => {
    const ls = fakeStorage({
      rushflix_apikey: '"secret"',
      rushflix_profiles: "[1]",
      rushflix_p1_saved: '{"movie_1":{}}',
      rushflix_trendingCache: "{}",
      rushflix_player_diag: "[]",
      other_app: "x",
    });
    expect(collectBackupData(ls)).toEqual({ rushflix_profiles: "[1]", rushflix_p1_saved: '{"movie_1":{}}' });
  });

  it("restore replaces this device's data but keeps its own token", () => {
    const ls = fakeStorage({ rushflix_apikey: '"mine"', rushflix_p1_saved: "{}", rushflix_old: "1", other_app: "x" });
    const n = restoreBackupData({ rushflix_p1_saved: '{"tv_2":{}}', rushflix_apikey: '"theirs"', evil: "1" }, ls);
    expect(n).toBe(1);
    expect(ls.dump()).toEqual({ rushflix_apikey: '"mine"', rushflix_p1_saved: '{"tv_2":{}}', other_app: "x" });
  });

  it("rejects files that aren't backups", () => {
    expect(() => restoreBackupData(null, fakeStorage())).toThrow();
    expect(() => restoreBackupData({ foo: "1" }, fakeStorage())).toThrow(/empty/);
  });
});

describe("watchlist import", () => {
  it("takes the saved map + order (current format)", () => {
    const r = normalizeWatchlist({ watchlist: { movie_1: { id: 1 }, tv_2: { id: 2 } }, order: ["tv_2", "gone", "movie_1"] });
    expect(r.order).toEqual(["tv_2", "movie_1"]);
    expect(Object.keys(r.saved)).toEqual(["movie_1", "tv_2"]);
  });

  it("accepts an old list of items and keys them like the app does", () => {
    const r = normalizeWatchlist({ watchlist: [{ id: 5, media_type: "tv" }, { id: 7 }] });
    expect(r.order).toEqual(["tv_5", "movie_7"]);
  });

  it("rejects other files", () => {
    expect(() => normalizeWatchlist({ personalMedia: [] })).toThrow(/watchlist/);
  });
});
