import { describe, it, expect } from "vitest";
import { languageLabel, languageOptions, channelInLanguage, LANG_OTHER } from "../src/utils/m3uParser";

const ch = (id) => ({ tvgId: id });

describe("Live TV languages", () => {
  it("names the common codes, merges spelling variants, skips unknown", () => {
    expect(languageLabel("hin")).toBe("Hindi");
    expect(languageLabel("ben")).toBe("Bengali");
    expect(languageLabel("ori")).toBe(languageLabel("ory"));
    expect(languageLabel("und")).toBe(null);
  });

  it("offers languages with 3+ channels, most first, rest as Other", () => {
    const channels = [...Array(5)].map((_, i) => ch(`h${i}`)).concat([...Array(3)].map((_, i) => ch(`t${i}`)), [ch("m0"), ch("x0")]);
    const map = Object.fromEntries([
      ...[0, 1, 2, 3, 4].map((i) => [`h${i}`, ["hin"]]),
      ...[0, 1, 2].map((i) => [`t${i}`, ["tam"]]),
      ["m0", ["mar"]],
    ]);
    const opts = languageOptions(channels, map);
    expect(opts).toEqual(["Hindi", "Tamil", LANG_OTHER]);
    expect(channelInLanguage(ch("m0"), map, LANG_OTHER, opts)).toBe(true);  // Marathi (1 channel) → Other
    expect(channelInLanguage(ch("x0"), map, LANG_OTHER, opts)).toBe(true);  // no language → Other
    expect(channelInLanguage(ch("h1"), map, "Tamil", opts)).toBe(false);
    expect(channelInLanguage(ch("h1"), map, "", opts)).toBe(true);           // All
  });

  it("no row when there's only one language", () => {
    const channels = [ch("a"), ch("b"), ch("c")];
    expect(languageOptions(channels, { a: ["eng"], b: ["eng"], c: ["eng"] })).toEqual([]);
  });
});
