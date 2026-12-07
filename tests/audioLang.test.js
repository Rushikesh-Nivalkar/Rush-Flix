import { describe, it, expect } from "vitest";
import { defaultAudio, languageName } from "../src/utils/audioLang";

describe("audio language default", () => {
  it("keeps English, Hindi and Marathi titles in their own language", () => {
    expect(defaultAudio("hi", ["hi", "en"])).toBe("hi");
    expect(defaultAudio("mr", ["en", "mr"])).toBe("mr");
    expect(defaultAudio("en", ["it", "en"])).toBe("en");
  });

  it("everything else defaults to English", () => {
    expect(defaultAudio("ko", ["ko", "en"])).toBe("en");
    expect(defaultAudio("ja")).toBe("en"); // before / without a list
  });

  it("only picks a language that's really there", () => {
    expect(defaultAudio("hi", ["en", "ta"])).toBe("en");
    expect(defaultAudio("ko", ["ko", "ja"])).toBe("ko");
    expect(defaultAudio("fr", ["it", "de"])).toBe("it");
  });

  it("shows readable names", () => {
    expect(languageName("hi")).toBe("Hindi");
    expect(languageName("en")).toBe("English");
  });
});
