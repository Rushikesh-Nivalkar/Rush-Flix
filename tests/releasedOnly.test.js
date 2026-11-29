import { describe, it, expect } from "vitest";
import { isReleased, onlyReleased, todayISO } from "../src/utils/release";

describe("released titles only", () => {
  const today = "2026-11-29";

  it("counts a film or series released today or earlier", () => {
    expect(isReleased({ release_date: "2026-11-29" }, today)).toBe(true);
    expect(isReleased({ release_date: "1999-03-31" }, today)).toBe(true);
    expect(isReleased({ first_air_date: "2011-04-17" }, today)).toBe(true);
  });

  it("hides upcoming and undated titles (e.g. Avengers: Doomsday before release)", () => {
    expect(isReleased({ release_date: "2026-12-18" }, today)).toBe(false);
    expect(isReleased({ release_date: "" }, today)).toBe(false);
    expect(isReleased({}, today)).toBe(false);
    expect(isReleased(null, today)).toBe(false);
  });

  it("filters a list and formats today as YYYY-MM-DD (local date)", () => {
    expect(onlyReleased([{ id: 1, release_date: "2000-01-01" }, { id: 2, release_date: "2030-01-01" }], today))
      .toEqual([{ id: 1, release_date: "2000-01-01" }]);
    expect(onlyReleased(undefined, today)).toEqual([]);
    expect(todayISO(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
