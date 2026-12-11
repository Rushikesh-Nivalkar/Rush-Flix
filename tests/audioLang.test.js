import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  languageList, availability, missingNotice, parseFound, originalCode, languageName, COMMON_LANGS,
} from "../src/utils/audioLang";

describe("audio language list", () => {
  it("puts the title's own language first, then the usual ones, no repeats", () => {
    const l = languageList("ko");
    expect(l[0]).toBe("ko");
    expect(l.slice(1, 4)).toEqual(["en", "hi", "mr"]);
    expect(new Set(l).size).toBe(l.length);
    expect(languageList("hi")[0]).toBe("hi");
    expect(languageList("hi").filter((c) => c === "hi")).toHaveLength(1);
  });

  it("adds languages the stream has that aren't in the usual list, at the end", () => {
    const l = languageList("en", ["en", "pl"]);
    expect(l[l.length - 1]).toBe("pl");
    expect(l).toHaveLength(COMMON_LANGS.length + 1);
  });

  it("maps TMDB's odd codes", () => {
    expect(originalCode("cn")).toBe("zh");
    expect(originalCode("xx")).toBe("en");
    expect(originalCode(undefined)).toBe("en");
    expect(originalCode("JA")).toBe("ja");
  });

  it("shows readable names", () => {
    expect(languageName("hi")).toBe("Hindi");
    expect(languageName("en")).toBe("English");
  });
});

describe("what the stream has", () => {
  it("not checked yet → unknown for everything", () => {
    expect(availability("hi", null, "en")).toBe("unknown");
  });

  it("checked → yes / no", () => {
    expect(availability("hi", ["en", "hi"], "en")).toBe("yes");
    expect(availability("ta", ["en", "hi"], "en")).toBe("no");
  });

  it("one track only → the original can't be confirmed, the rest aren't there", () => {
    expect(availability("ja", [], "ja")).toBe("unknown");
    expect(availability("en", [], "ja")).toBe("no");
  });

  it("note over the player only when the pick is surely missing", () => {
    expect(missingNotice("hi", ["en", "hi"], "en")).toBe("");
    expect(missingNotice("hi", ["en"], "en")).toMatch(/^Hindi isn't available/);
    expect(missingNotice("en", [], "en")).toBe(""); // one track, picked the original
    expect(missingNotice("hi", [], "en")).toMatch(/^Hindi/);
    expect(missingNotice("hi", null, "en")).toBe(""); // not known
  });

  it("reads the app's answer", () => {
    expect(parseFound("")).toBeNull(); // couldn't check
    expect(parseFound("none")).toEqual([]); // one track
    expect(parseFound("en,hi,EN,xyz")).toEqual(["en", "hi"]);
  });
});

describe("hidden check", () => {
  let calls;
  let store;
  let mod;

  beforeEach(async () => {
    calls = [];
    store = {};
    globalThis.localStorage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    };
    globalThis.window = {
      RushFlixBridge: {
        probeAudio: (url, id) => calls.push({ url, id }),
        cancelAudioProbe: () => calls.push({ cancel: true }),
        setAudioLang: () => {},
      },
      dispatchEvent: () => true,
    };
    vi.resetModules();
    mod = await import("../src/utils/audioLang");
  });

  afterEach(() => {
    delete globalThis.window;
    delete globalThis.localStorage;
  });

  const answer = (i, csv) => window.__rfAudioDone[calls[i].id](csv);

  it("remembers what it found, per title", async () => {
    const p = mod.probeAudio("movie_1", "https://x/1");
    answer(0, "en,hi");
    expect(await p).toEqual(["en", "hi"]);
    expect(mod.cachedAudio("movie_1")).toEqual(["en", "hi"]);
    expect(await mod.probeAudio("movie_1", "https://x/1")).toEqual(["en", "hi"]);
    expect(calls).toHaveLength(1); // second time from memory
  });

  it("a failed check isn't remembered", async () => {
    const p = mod.probeAudio("movie_2", "https://x/2");
    answer(0, "");
    expect(await p).toBeNull();
    expect(mod.cachedAudio("movie_2")).toBeNull();
  });

  it("the page reuses a poster's early check of the same title", async () => {
    mod.prefetchAudio({ id: 3, media_type: "tv" });
    const p = mod.probeAudio("tv_3", "https://x/3");
    expect(calls).toHaveLength(1);
    answer(0, "none");
    expect(await p).toEqual([]);
  });

  it("a poster never takes over a page's check", async () => {
    const p = mod.probeAudio("movie_4", "https://x/4");
    mod.prefetchAudio({ id: 5 });
    expect(calls).toHaveLength(1);
    answer(0, "fr");
    expect(await p).toEqual(["fr"]);
  });

  it("leaving a page only stops its own check", async () => {
    const p = mod.probeAudio("movie_6", "https://x/6");
    mod.cancelAudioProbe("movie_7");
    expect(calls.some((c) => c.cancel)).toBe(false);
    mod.cancelAudioProbe("movie_6");
    expect(await p).toBeNull();
    expect(calls.some((c) => c.cancel)).toBe(true);
  });

  it("remembers the pick per title", () => {
    mod.setAudioChoice("movie_8", "hi");
    expect(mod.getAudioChoice("movie_8")).toBe("hi");
    expect(mod.getAudioChoice("movie_9")).toBeNull();
    mod.setAudioChoice("movie_8", "<script>");
    expect(mod.getAudioChoice("movie_8")).toBe("hi");
  });
});
