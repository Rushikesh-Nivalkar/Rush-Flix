import { describe, it, expect } from "vitest";
import { buildGroups, pickGroup } from "../src/utils/watchOrder";

describe("watch order", () => {
  it("orders a franchise by release date, drops undated, keeps movies and series", () => {
    const [g] = buildGroups([
      { g: "Q1", kind: "franchise", mv: "980431", date: "2026-01-30" },
      { g: "Q1", kind: "franchise", tv: "33880", date: "2012-04-14" },
      { g: "Q1", kind: "franchise", tv: "338160", date: null }, // shorts, no date
      { g: "Q1", kind: "franchise", tv: "246", date: "2005-02-21" },
    ]);
    expect(g.members.map((m) => m.key)).toEqual(["tv_246", "tv_33880", "movie_980431"]);
  });

  it("one entry per title, earliest date; rows without a TMDB id are ignored", () => {
    const [g] = buildGroups([
      { g: "Q1", kind: "series", mv: "11", date: "1997-01-31" },
      { g: "Q1", kind: "series", mv: "11", date: "1977-05-25" },
      { g: "Q1", kind: "series", mv: "1891", date: "1980-05-21" },
      { g: "Q1", kind: "series", date: "1990-01-01" },
    ]);
    expect(g.members).toHaveLength(2);
    expect(g.members[0]).toMatchObject({ key: "movie_11", date: "1977-05-25" });
  });

  it("prefers the largest series over the franchise; else the franchise", () => {
    const mk = (id, kind, n) => ({ id, kind, members: Array.from({ length: n }, (_, i) => ({ key: `movie_${i}` })) });
    expect(pickGroup([mk("fr", "franchise", 54), mk("saga", "series", 9), mk("ot", "series", 3)]).id).toBe("saga");
    expect(pickGroup([mk("fr", "franchise", 3)]).id).toBe("fr");
    expect(pickGroup([mk("solo", "series", 1)])).toBe(null);
  });
});
