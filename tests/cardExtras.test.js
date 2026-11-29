import { describe, it, expect } from "vitest";
import { pickLogo, pickTrailer, castLine, metaLine, loadCardExtras, cardExtrasPath } from "../src/utils/cardExtras";

describe("Home expanded card details", () => {
  it("prefers an English logo, then a language-free one", () => {
    expect(pickLogo([{ iso_639_1: "fr", file_path: "/fr.png" }, { iso_639_1: null, file_path: "/n.png" }])).toBe("/n.png");
    expect(pickLogo([{ iso_639_1: null, file_path: "/n.png" }, { iso_639_1: "en", file_path: "/en.png", vote_average: 1 }])).toBe("/en.png");
    expect(pickLogo([])).toBeNull();
    expect(pickLogo(undefined)).toBeNull();
  });

  it("picks the official YouTube trailer, falling back to a teaser or any clip", () => {
    const vids = [
      { site: "Vimeo", type: "Trailer", key: "v" },
      { site: "YouTube", type: "Teaser", key: "t" },
      { site: "YouTube", type: "Trailer", key: "tr" },
    ];
    expect(pickTrailer(vids)).toBe("tr");
    expect(pickTrailer(vids.slice(0, 2))).toBe("t");
    expect(pickTrailer([{ site: "YouTube", type: "Clip", key: "c" }])).toBe("c");
    expect(pickTrailer([{ site: "Vimeo", type: "Trailer", key: "v" }])).toBeNull();
  });

  it("lists the top-billed cast in billing order", () => {
    const cast = [{ name: "C", order: 2 }, { name: "A", order: 0 }, { name: "B", order: 1 }, { name: "D", order: 3 }, { name: "E", order: 4 }];
    expect(castLine(cast)).toBe("A, B, C, D");
    expect(castLine(null)).toBe("");
  });

  it("shares one details request per title between the warm-up and the open card", async () => {
    let calls = 0;
    const fetcher = async (path) => { calls++; return { path }; };
    const a = await loadCardExtras("movie", 99001, fetcher);
    const b = await loadCardExtras("movie", 99001, fetcher);
    expect(calls).toBe(1);
    expect(a).toBe(b);
    expect(a.path).toBe(cardExtrasPath("movie", 99001));
    await loadCardExtras("tv", 99001, fetcher);
    expect(calls).toBe(2);
  });

  it("retries a title whose details request failed", async () => {
    let calls = 0;
    const flaky = async () => { calls++; if (calls === 1) throw new Error("x"); return {}; };
    await expect(loadCardExtras("movie", 99002, flaky)).rejects.toThrow("x");
    await loadCardExtras("movie", 99002, flaky);
    expect(calls).toBe(2);
  });

  it("builds the rating · year · type line", () => {
    expect(metaLine({ vote_average: 6.34, release_date: "2026-03-01", media_type: "movie" })).toBe("★ 6.3 · 2026 · Movie");
    expect(metaLine({ vote_average: 0, first_air_date: "2011-04-17", media_type: "tv" })).toBe("2011 · Series");
  });
});
