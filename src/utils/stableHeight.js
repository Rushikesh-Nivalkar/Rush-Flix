// Keeps the screen height (--app-h) steady while the on-screen keyboard is up.
// Android shrinks the page when the keyboard opens (540 → 300 on a TV); the side
// menu is sized from the height, so it shrank and the logo got cut off. The
// height only shrinks when no text box is being typed in (a real resize).
const isTyping = (doc) => {
  const el = doc.activeElement;
  return !!el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|file|range)$/i.test(el.type)));
};

export function startStableHeight(win = window) {
  const root = win.document.documentElement;
  let h = 0;
  const update = () => {
    const now = win.innerHeight;
    if (!h || now >= h || !isTyping(win.document)) {
      h = now;
      root.style.setProperty("--app-h", `${h}px`);
    }
  };
  update();
  win.addEventListener("resize", update);
  // Keyboard closed (focus left the box): settle on the real height again.
  win.document.addEventListener("focusout", () => setTimeout(update, 300));
  return () => win.removeEventListener("resize", update);
}
