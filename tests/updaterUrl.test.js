import { describe, it, expect } from "vitest";
import { isOwnReleaseUrl } from "../src/utils/updateChecker";

// The updater only downloads this app's own GitHub release files (the Android side
// checks the same pattern, then the APK's signature).
describe("update download links", () => {
  it("accepts this app's release files", () => {
    expect(isOwnReleaseUrl("https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v9.9.9/Rush-Flix_V9.9.9.apk")).toBe(true);
  });

  it("refuses anything else", () => {
    for (const u of [
      "https://github.com/Rushikesh-Nivalkar/Rush-Tube/releases/download/v1.0.0/x.apk", // the other app
      "https://github.com/someone/Rush-Flix/releases/download/v1.0.0/x.apk",
      "http://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1.0.0/x.apk",
      "https://github.com.evil.example/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1.0.0/x.apk",
      "https://evil.example/https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1/x.apk",
      "https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1.0.0/x.apk?x=1",
      "https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1.0.0/../x.apk",
      "https://github.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/v1.0.0/x.exe",
      "",
      null,
    ]) expect(isOwnReleaseUrl(u)).toBe(false);
  });
});
