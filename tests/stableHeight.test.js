import { describe, it, expect } from "vitest";
import { startStableHeight } from "../src/utils/stableHeight";

// Minimal fake window: resize/focusout listeners + a style map.
function fakeWindow(height) {
  const listeners = {};
  const vars = {};
  const doc = {
    activeElement: null,
    documentElement: { style: { setProperty: (k, v) => { vars[k] = v; } } },
    addEventListener: (t, f) => { listeners["doc:" + t] = f; },
  };
  const win = {
    innerHeight: height,
    document: doc,
    addEventListener: (t, f) => { listeners[t] = f; },
    removeEventListener: () => {},
  };
  return { win, doc, vars, resize: (h) => { win.innerHeight = h; listeners.resize(); } };
}

describe("steady screen height while the keyboard is open", () => {
  it("keeps the full height when typing shrinks the page", () => {
    const w = fakeWindow(540);
    startStableHeight(w.win);
    expect(w.vars["--app-h"]).toBe("540px");
    w.doc.activeElement = { tagName: "INPUT", type: "text" };
    w.resize(300);
    expect(w.vars["--app-h"]).toBe("540px");
  });

  it("follows a real resize when nothing is being typed in", () => {
    const w = fakeWindow(540);
    startStableHeight(w.win);
    w.doc.activeElement = { tagName: "BUTTON" };
    w.resize(400);
    expect(w.vars["--app-h"]).toBe("400px");
    w.resize(720);
    expect(w.vars["--app-h"]).toBe("720px");
  });
});
