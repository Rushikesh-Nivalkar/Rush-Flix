import { useEffect, useCallback } from "react";

const FOCUSABLE = [
  'a[href]', 'button:not([disabled])', 'input:not([disabled])',
  'select:not([disabled])', '[tabindex]:not([tabindex="-1"])',
  '[data-focusable]',
].join(", ");

// [data-nav-skip]: clickable (mouse / touch) but not an arrow-key stop. The Home
// card's "See trailer" button sits a little below the cards, so it formed a row
// of its own: Down landed on it instead of the next list, and Left from it
// opened the menu.
function getFocusableElements(container) {
  const root = container || document.body;
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => !el.closest('[aria-hidden="true"]') && !el.closest("[data-nav-skip]") && el.offsetParent !== null,
  );
}

// Scroll .tv-main so the focused element sits in the visible band below the fixed
// navbar (content scrolls UNDER it). One absolute scroll target per press — the
// browser's own focus scroll is suppressed (preventScroll) — so fast presses
// converge instead of compounding half-finished smooth scrolls.
//  - Anything that fits on the first screen → scroll to the top (hero, first rows).
//  - Inside a row section that fits → section top just under the navbar
//    (title + genre picker + cards all visible, Netflix-style).
//  - Otherwise → minimal scroll to bring the element inside the band.
const NAV_BLOCKS = ".section, .library-section";
// Inner vertical scroll boxes (Live TV channel list, panels, dialogs): the
// browser's focus scroll is off, so bring the element inside each of them.
// Returns the outermost such box (the page then scrolls to show the box).
function scrollInnerToShow(el, mainEl) {
  let outer = null;
  for (let box = el.parentElement; box && box !== mainEl && box !== document.body; box = box.parentElement) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy !== "auto" && oy !== "scroll") || box.scrollHeight <= box.clientHeight) continue;
    outer = box;
    const r = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top + 8) box.scrollBy({ top: r.top - b.top - 8, behavior: "smooth" });
    else if (r.bottom > b.bottom - 8) box.scrollBy({ top: r.bottom - b.bottom + 8, behavior: "smooth" });
  }
  return outer;
}

function scrollMainToShow(el) {
  const mainEl = document.querySelector(".tv-main");
  const navbar = document.querySelector(".tv-navbar");
  if (navbar?.contains(el)) return;
  const box = scrollInnerToShow(el, mainEl);
  if (!mainEl || !mainEl.contains(el)) { el.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
  const mainRect = mainEl.getBoundingClientRect();
  // The menu is a side rail now (nothing fixed across the top), so the visible
  // band starts at the top of .tv-main.
  let top = mainRect.top;
  const sticky = mainEl.querySelector("[data-settings-header]");
  if (sticky) top = Math.max(top, sticky.getBoundingClientRect().bottom);
  top += 12;
  const bottom = mainRect.bottom - 16;
  const r = (box || el).getBoundingClientRect();
  const block = el.closest(NAV_BLOCKS);
  const br = block && mainEl.contains(block) ? block.getBoundingClientRect() : null;
  const cur = mainEl.scrollTop;
  let target = cur;
  // [data-no-top-snap]: no jump to the top for things that would fit on the
  // first screen (Platforms lists: Up to the Top 10 tabs only moves the cursor;
  // the page scrolls up when focus reaches the logos).
  const snapTop = !el.closest("[data-no-top-snap]");
  if (snapTop && cur + r.bottom <= bottom) target = 0;            // fits on the first screen
  else if (br && br.height <= bottom - top) target = cur + br.top - top;
  else if (r.top < top) target = cur + r.top - top;
  else if (r.bottom > bottom) target = cur + r.bottom - bottom;
  target = Math.max(0, Math.min(Math.round(target), mainEl.scrollHeight - mainEl.clientHeight));
  if (Math.abs(target - cur) > 1) mainEl.scrollTo({ top: target, behavior: "smooth" });
}

// Scroll a horizontal row (cards, season tabs…) so the focused element sits fully
// inside it — including its focus scale (1.06) and ring — with a gap from the
// screen edge. The browser's own focus scroll stops with the card touching the
// edge, which clipped the last card of every row.
function scrollRowToShow(el) {
  let row = el.parentElement;
  while (row && row !== document.body) {
    const ox = getComputedStyle(row).overflowX;
    if ((ox === "auto" || ox === "scroll") && row.scrollWidth > row.clientWidth) break;
    row = row.parentElement;
  }
  if (!row || row === document.body) return;
  const r = el.getBoundingClientRect();
  const rr = row.getBoundingClientRect();
  // Moving Right off a widened Home card: that card is about to narrow again,
  // which pulls this one left by the difference. Measure where it will END UP —
  // measuring it now (still pushed right) scrolled the row too far, then the
  // narrowing slid everything back: the row jumped on every Right press until a
  // card widened (very visible on slower Fire TV sticks).
  let shift = 0;
  const wide = row.querySelector(".card--expanded");
  if (wide && wide !== el && !el.contains(wide)
      && (wide.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) {
    shift = Math.max(0, wide.offsetWidth - el.offsetWidth);
  }
  const rLeft = r.left - shift;
  const rRight = r.right - shift;
  const grow = r.width * 0.03 + 8;
  const edge = Math.max(24, window.innerWidth * 0.025);
  const right = Math.min(rr.right, window.innerWidth) - edge;
  const left = Math.max(rr.left, 0) + grow;
  if (rRight + grow > right) row.scrollBy({ left: rRight + grow - right, behavior: "smooth" });
  else if (rLeft < left) row.scrollBy({ left: rLeft - left, behavior: "smooth" });
}

// Rows run to the screen's right edge: each row's right margin is pulled out to
// .tv-main's edge and the same space added as padding, so the last card can
// still scroll fully into view. Measured (not CSS) because rows sit in
// containers with different side padding (sections, library, detail pages).
const BLEED_ROWS = ".cards-row, .season-tabs";
function applyRowBleed() {
  const main = document.querySelector(".tv-main");
  if (!main) return;
  const edge = main.getBoundingClientRect().right;
  main.querySelectorAll(BLEED_ROWS).forEach((row) => {
    // Not inside Settings: its panel is a scroll box of its own, so a bled row
    // (Settings → Sources tabs) made the whole panel scroll sideways.
    if (row.closest(".tv-settings-panel")) return;
    const old = Number(row.dataset.bleed || 0);
    if (row.dataset.bleedPad == null) {
      row.dataset.bleedPad = parseFloat(getComputedStyle(row).paddingRight) || 0;
    }
    const gap = Math.max(0, Math.round(edge - (row.getBoundingClientRect().right - old)));
    if (gap === old) return;
    row.dataset.bleed = gap;
    row.style.marginRight = gap ? `-${gap}px` : "";
    row.style.paddingRight = gap ? `${Number(row.dataset.bleedPad) + gap}px` : "";
  });
}

// ── Row-based spatial navigation ──────────────────────────────────────────────
// Groups all visible focusable elements into horizontal rows by vertical center.
// Elements within ROW_THRESHOLD px of each other share a row.
// Within a row: Left/Right. Between rows: Up/Down (nearest X wins).

const ROW_THRESHOLD = 30;

function buildRows(elements) {
  const items = elements.map((el) => {
    const r = el.getBoundingClientRect();
    return { el, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  });

  const rows = [];
  for (const item of items) {
    const row = rows.find((r) => Math.abs(r.cy - item.cy) <= ROW_THRESHOLD);
    if (row) {
      row.items.push(item);
      row.cy = row.items.reduce((s, i) => s + i.cy, 0) / row.items.length;
    } else {
      rows.push({ cy: item.cy, items: [item] });
    }
  }

  rows.sort((a, b) => a.cy - b.cy);
  rows.forEach((row) => row.items.sort((a, b) => a.cx - b.cx));
  return rows;
}

function closestCx(items, targetCx) {
  return items.reduce((best, item) =>
    Math.abs(item.cx - targetCx) < Math.abs(best.cx - targetCx) ? item : best,
  );
}

// The menu is a side rail fixed on the left while the page scrolls beside it, so
// it can't share one geometric row list with the page. It's its own zone:
//  - Left from the first item of a page row enters it (on the current page's item)
//  - Up/Down move through it; Left does nothing
//  - Right leaves it: back to the page element focus came from (else the nearest
//    visible one at that height)
let lastPageFocus = null;
const rememberPageFocus = (el) => { lastPageFocus = el; };

// The last element that had focus, so a dropped focus (document.body) resumes there.
let lastFocused = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", (e) => {
    if (e.target && e.target !== document.body) lastFocused = e.target;
  });
}

function nearestPageEl(pageEls, fromEl) {
  const mainEl = document.querySelector(".tv-main");
  const band = mainEl ? mainEl.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const visible = pageEls.filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > band.top + 4 && r.top < band.bottom - 4;
  });
  const pool = visible.length ? visible : pageEls;
  const fy = fromEl.getBoundingClientRect();
  const cy = fy.top + fy.height / 2;
  return pool.reduce((best, el) => {
    const r = el.getBoundingClientRect();
    const score = Math.abs(r.top + r.height / 2 - cy) * 4 + r.left; // same height first, then leftmost
    return !best || score < best.score ? { el, score } : best;
  }, null)?.el || null;
}

// "See trailer" on an expanded Home / Platforms card is not a normal stop (it
// sits a little below the cards, so it used to form a "row" of its own). It is
// reached on purpose instead: Down from the expanded card → the button; from
// the button Up → back to the card, other keys behave as if on the card
// (Down = next list, Left/Right = neighbouring cards). A card only expands after
// focus rests on it, so quick Down presses still go straight to the next list.
const TRAILER_BTN = ".card-expand-trailer";

function getNextFocus(activeEl, direction) {
  const trap = document.querySelector("[data-nav-trap]"); // open dialog: stay inside it
  if (!trap && direction === "down" && activeEl?.classList?.contains("card--expanded")) {
    const btn = activeEl.querySelector(TRAILER_BTN);
    if (btn && btn.offsetParent !== null && btn.tabIndex !== undefined) return btn;
  }
  if (!trap && activeEl?.matches?.(TRAILER_BTN)) {
    const card = activeEl.closest(".card");
    if (card) {
      if (direction === "up") return card;
      activeEl = card;
    }
  }
  // [data-nav-up="<selector>"]: Up from inside goes straight to that element
  // (Platforms: from the Top 10 Movies/Series switch back to the picked logo,
  // not whichever logo happens to sit above the switch).
  const upTo = !trap && direction === "up" ? activeEl?.closest?.("[data-nav-up]") : null;
  if (upTo) {
    const target = document.querySelector(upTo.getAttribute("data-nav-up"));
    if (target && target.offsetParent !== null) return target;
  }
  const elements = getFocusableElements(trap);
  if (!elements.length) return null;
  if (!elements.includes(activeEl)) return elements[0];

  const navbar = trap ? null : document.querySelector(".tv-navbar");
  const navEls = navbar ? elements.filter((el) => navbar.contains(el)) : [];
  const pageEls = elements.filter((el) => !navEls.includes(el));
  const inNav = navEls.includes(activeEl);

  if (inNav) {
    if (direction === "left") return null;
    if (direction === "right") {
      if (lastPageFocus && lastPageFocus.isConnected) {
        if (pageEls.includes(lastPageFocus)) return lastPageFocus;
        // It went away (e.g. a button inside a card that closed): back to its card.
        const holder = pageEls.find((el) => el.contains(lastPageFocus));
        if (holder) return holder;
      }
      return pageEls.length ? nearestPageEl(pageEls, activeEl) : null;
    }
    // Up / Down: the menu is a vertical list, in document order.
    const i = navEls.indexOf(activeEl);
    const j = direction === "up" ? i - 1 : i + 1;
    return j >= 0 && j < navEls.length ? navEls[j] : null;
  }

  const rows = buildRows(pageEls);
  let rowIdx = -1;
  let colIdx = -1;
  for (let r = 0; r < rows.length; r++) {
    const c = rows[r].items.findIndex((i) => i.el === activeEl);
    if (c >= 0) { rowIdx = r; colIdx = c; break; }
  }
  if (rowIdx === -1) return null;

  const row = rows[rowIdx];
  const activeItem = row.items[colIdx];

  switch (direction) {
    case "right":
      return colIdx < row.items.length - 1 ? row.items[colIdx + 1].el : null;
    case "left":
      if (colIdx > 0) return row.items[colIdx - 1].el;
      // First item of the row → into the side menu, on the current page's item.
      if (navEls.length) {
        return navEls.find((el) => el.getAttribute("data-nav-active") === "true")
          || navEls.find((el) => el.classList.contains("tv-navbar-btn")) || navEls[0];
      }
      return null;
    case "down":
      return rowIdx < rows.length - 1
        ? closestCx(rows[rowIdx + 1].items, activeItem.cx).el
        : null;
    case "up":
      return rowIdx > 0 ? closestCx(rows[rowIdx - 1].items, activeItem.cx).el : null;
    default:
      return null;
  }
}

export function useTVNavigation({ onBack } = {}) {
  const navigate = useCallback((direction) => {
    const active = document.activeElement;

    if (!active || active === document.body) {
      // Nothing focused (focus was dropped, e.g. as the app comes back from the
      // player): carry on from the last thing focused if it's still there, else the
      // first page item on screen — never jump to the top of the page (Back).
      const nav = document.querySelector(".tv-navbar");
      const els = getFocusableElements();
      const pageEls = els.filter((el) => !nav?.contains(el));
      if (lastFocused?.isConnected && els.includes(lastFocused)) { focusAndShow(lastFocused); return; }
      const mainEl = document.querySelector(".tv-main");
      const band = mainEl ? mainEl.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const shown = (el) => {
        const r = el.getBoundingClientRect();
        return r.height > 0 && r.top >= band.top - 4 && r.bottom <= band.bottom + 4;
      };
      // A title page's "continue here" episode wins if it's on screen.
      const cont = document.querySelector("[data-continue-ep]");
      const onScreen = cont && pageEls.includes(cont) && shown(cont) ? cont : pageEls.find(shown);
      (onScreen || pageEls[0] || els[0])?.focus({ preventScroll: true });
      return;
    }

    const next = getNextFocus(active, direction);
    const navbar = document.querySelector(".tv-navbar");
    const firstPageEl = () => getFocusableElements().find((el) => !navbar?.contains(el));
    if (next) {
      // Entering the side menu: remember where on the page we were, so Right returns there.
      if (navbar && navbar.contains(next) && !navbar.contains(active)) rememberPageFocus(active);
      next.focus({ preventScroll: true });
      if (!navbar?.contains(next)) {
        scrollRowToShow(next);
        scrollMainToShow(next);
      }
    } else if (direction === "up" && !document.querySelector("[data-nav-trap]")) {
      const mainEl = document.querySelector(".tv-main");
      if (mainEl && mainEl.scrollTop > 0) {
        mainEl.scrollTo({ top: 0, behavior: "smooth" });
        const inNav = navbar?.contains(active);
        if (!inNav) setTimeout(() => firstPageEl()?.focus({ preventScroll: true }), 300);
      }
    }
  }, []);

  useEffect(() => {
    const handler = (e) => {
      // A control already used this key (e.g. the genre picker cycling on Left/Right).
      if (e.defaultPrevented && e.key.startsWith("Arrow")) return;
      switch (e.key) {
        case "ArrowUp":    e.preventDefault(); navigate("up");    break;
        case "ArrowDown":  e.preventDefault(); navigate("down");  break;
        case "ArrowLeft":  e.preventDefault(); navigate("left");  break;
        case "ArrowRight": e.preventDefault(); navigate("right"); break;
        case "Backspace":
        case "Escape":
        case "GoBack":
          if (document.activeElement?.tagName === "INPUT" && e.key === "Backspace") return;
          e.preventDefault();
          onBack?.();
          break;
        default: break;
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [navigate, onBack]);

  // Keep rows bled to the screen edge as pages render and the window resizes.
  useEffect(() => {
    let raf = 0;
    const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; applyRowBleed(); }); };
    schedule();
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      mo.disconnect();
      window.removeEventListener("resize", schedule);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return { navigate };
}

// While a card is widening, keep it inside its row on EVERY frame: if its right
// edge passes the visible edge, the row scrolls by exactly that much (no smooth
// scroll), so near the end of a row the card appears to open leftwards in one
// motion — instead of growing off-screen and then jumping back afterwards.
// Same edge margins as scrollRowToShow. Returns a cancel function.
export function pinInRow(el, durationMs) {
  const row = el?.closest?.(".cards-row");
  if (!row) return () => {};
  let raf = 0;
  const end = performance.now() + durationMs;
  const step = (now) => {
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    const rr = row.getBoundingClientRect();
    const edge = Math.max(24, window.innerWidth * 0.025);
    const right = Math.min(rr.right, window.innerWidth) - edge;
    const left = Math.max(rr.left, 0) + 8;
    let dx = 0;
    if (r.right > right) dx = r.right - right;
    if (r.left - dx < left) dx = r.left - left;          // never push the card's start off-screen
    if (Math.abs(dx) >= 0.5) row.scrollLeft += dx;
    if (now < end) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

// After choosing a menu item: close the side menu at once (it stays open while
// it holds focus) and put the cursor on the new page — like pressing Right.
// Waits for the page to render; leaves focus alone if the page (or a dialog it
// opened, e.g. Search) already took it. Text boxes are skipped so the on-screen
// keyboard doesn't pop up by itself.
export function leaveMenuToPage() {
  const nav = document.querySelector(".tv-navbar");
  if (nav?.contains(document.activeElement)) document.activeElement.blur();
  let tries = 0;
  const step = () => {
    const navNow = document.querySelector(".tv-navbar");
    const active = document.activeElement;
    if (active && active !== document.body) return; // page / dialog / user moved it already
    const el = getFocusableElements().find(
      (x) => !navNow?.contains(x) && !/^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName),
    );
    if (el) focusAndShow(el);
    else if (++tries < 20) setTimeout(step, 100);
  };
  setTimeout(step, 80);
}

// Focus an element from code (e.g. restoring focus after Back) and scroll it
// into view the same way a remote press would.
export function focusAndShow(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  scrollRowToShow(el);
  scrollMainToShow(el);
}

export function useFocusOnMount(containerRef) {
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!containerRef.current) return;
      getFocusableElements(containerRef.current)[0]?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, [containerRef]);
}
