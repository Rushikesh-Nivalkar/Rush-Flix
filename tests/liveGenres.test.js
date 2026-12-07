import { describe, it, expect } from "vitest";
import { channelGenres, orderGenres } from "../src/utils/m3uParser";

describe("Live TV genres", () => {
  it("splits combined genres — one entry each, no duplicates", () => {
    expect(channelGenres("Education;News;Science")).toEqual(["Education", "News", "Science"]);
    expect(channelGenres("Animation;Kids;Animation")).toEqual(["Animation", "Kids"]);
    expect(channelGenres(" news ; ;Sports")).toEqual(["News", "Sports"]);
  });

  it("puts channels with no genre under Other", () => {
    expect(channelGenres("")).toEqual(["Other"]);
    expect(channelGenres("Uncategorized")).toEqual(["Other"]);
    expect(channelGenres("Undefined")).toEqual(["Other"]);
  });

  it("orders most-watched first, unknown A–Z after, Other last", () => {
    expect(orderGenres(["Other", "Zeta", "Science", "News", "Alpha", "Kids", "News"]))
      .toEqual(["News", "Kids", "Science", "Alpha", "Zeta", "Other"]);
  });
});
