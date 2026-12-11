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

// ── Loading (fake Wikidata + TMDB) ──────────────────────────────────────────
import { vi, beforeEach, afterEach } from "vitest";

const claim = (v) => [{ rank: "normal", mainsnak: { datavalue: { value: v } } }];
// A series Q100 with n films (TMDB movie ids 1..n), released one year apart.
function fakeWikidata(n, { fail = false } = {}) {
  return vi.fn(async (url) => {
    if (fail) throw new TypeError("offline");
    const q = new URL(url).searchParams;
    const body = (x) => ({ ok: true, json: async () => x });
    if (q.get("action") === "query") {
      const expr = q.get("srsearch");
      const hits = expr.includes("P179=Q100") ? Array.from({ length: n }, (_, i) => ({ title: `Q${i + 1}` })) : [];
      return body({ query: { search: hits } });
    }
    const entities = {};
    for (const id of q.get("ids").split("|")) {
      if (id === "Q999") entities[id] = { claims: { P179: claim({ id: "Q100" }) } };
      else {
        const k = Number(id.slice(1));
        entities[id] = { claims: { P4947: claim(String(k)), P577: claim({ time: `+${2000 + k}-01-01T00:00:00Z` }) } };
      }
    }
    return body({ entities });
  });
}
const tmdbFake = () => vi.fn(async (path) => {
  const m = /^\/movie\/(\d+)$/.exec(path);
  if (m) return { id: Number(m[1]), title: `Film ${m[1]}`, vote_count: 100 };
  if (path.startsWith("/collection/")) return { parts: [{ id: 2, title: "B", release_date: "2002-01-01" }, { id: 1, title: "A", release_date: "2001-01-01" }] };
  throw new Error("unexpected " + path);
});

describe("watch order loading", () => {
  let store, wo;
  beforeEach(async () => {
    store = {};
    globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
    vi.resetModules();
    wo = await import("../src/utils/watchOrder");
  });
  afterEach(() => { vi.unstubAllGlobals(); delete globalThis.localStorage; });

  const details = (id, extra = {}) => ({ id, external_ids: { wikidata_id: "Q999" }, ...extra });

  it("builds the list and remembers it for every title in it", async () => {
    vi.stubGlobal("fetch", fakeWikidata(3));
    const list = await wo.loadWatchOrder("movie", details(2), tmdbFake());
    expect(list.map((c) => c.id)).toEqual([1, 2, 3]);
    expect(wo.cachedWatchOrder("movie", 3).map((c) => c.id)).toEqual([1, 2, 3]); // next film: instant
  });

  it("a page and a poster warm-up share one load", async () => {
    const f = fakeWikidata(3);
    vi.stubGlobal("fetch", f);
    const tmdb = tmdbFake();
    wo.prefetchWatchOrder("movie", details(1), tmdb);
    await wo.loadWatchOrder("movie", details(1), tmdb);
    const self = f.mock.calls.filter(([u]) => u.includes("ids=Q999&")).length;
    expect(self).toBe(1);
  });

  it("stops looking titles up once the row is full", async () => {
    vi.stubGlobal("fetch", fakeWikidata(40));
    const tmdb = tmdbFake();
    const list = await wo.loadWatchOrder("movie", details(1), tmdb);
    expect(list).toHaveLength(25);
    expect(tmdb.mock.calls.length).toBeLessThanOrEqual(32);
  });

  it("movies show their collection first; Wikidata down → collection, not remembered", async () => {
    vi.stubGlobal("fetch", fakeWikidata(3, { fail: true }));
    const partial = vi.fn();
    const list = await wo.loadWatchOrder("movie", details(1, { belongs_to_collection: { id: 5 } }), tmdbFake(), { onPartial: partial });
    expect(list.map((c) => c.id)).toEqual([1, 2]);
    await vi.waitFor(() => expect(partial).toHaveBeenCalled());
    expect(partial.mock.calls[0][0].map((c) => c.id)).toEqual([1, 2]);
    expect(wo.cachedWatchOrder("movie", 1)).toBeNull();
  });
});
