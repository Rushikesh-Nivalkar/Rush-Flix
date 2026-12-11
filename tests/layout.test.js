import { describe, it, expect } from "vitest";
import { detectLayout } from "../src/utils/layout";

// Phone held upright → the phone layout; everything else keeps the TV layout.
describe("which layout", () => {
  it("a phone held upright gets the phone layout", () => {
    expect(detectLayout({ isTv: false, portrait: true })).toBe("portrait");
  });

  it("a phone held sideways keeps the TV layout", () => {
    expect(detectLayout({ isTv: false, portrait: false })).toBe("tv");
  });

  it("a TV / Firestick / LG is always the TV layout, even if it reports portrait", () => {
    expect(detectLayout({ isTv: true, portrait: false })).toBe("tv");
    expect(detectLayout({ isTv: true, portrait: true })).toBe("tv");
  });
});
