// Which layout the app shows:
//   "portrait" — a phone / tablet held upright: the phone layout (src/styles/phone.css)
//   "tv"       — everything else: TVs, Firesticks, LG, and phones held sideways keep
//                the TV layout exactly as it was.
// Set on <html data-layout> so CSS can switch, and readable from React (useLayout).

import { useEffect, useState } from "react";
import { isWebOS } from "./platform";

export function detectLayout({ isTv, portrait }) {
  return !isTv && portrait ? "portrait" : "tv";
}

function deviceIsTv() {
  try {
    if (isWebOS) return true;
    const b = typeof window !== "undefined" ? window.RushFlixBridge : null;
    return typeof b?.isTv === "function" ? !!b.isTv() : false;
  } catch {
    return false;
  }
}

function isPortrait() {
  try {
    if (window.matchMedia) return window.matchMedia("(orientation: portrait)").matches;
  } catch { /* old webview */ }
  return window.innerHeight > window.innerWidth;
}

let current = "tv";
let tv = null; // asked once: a TV never becomes a phone

export const currentLayout = () => current;

function apply() {
  if (tv === null) tv = deviceIsTv();
  const next = detectLayout({ isTv: tv, portrait: isPortrait() });
  if (next === current && document.documentElement.dataset.layout === next) return;
  current = next;
  document.documentElement.dataset.layout = next;
  try { window.dispatchEvent(new CustomEvent("rf-layout", { detail: next })); } catch { /* old webview */ }
}

// Call once at start-up (main.jsx).
export function startLayout() {
  apply();
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", () => setTimeout(apply, 50));
  try { window.matchMedia?.("(orientation: portrait)").addEventListener?.("change", apply); } catch { /* old webview */ }
}

export function useLayout() {
  const [layout, setLayout] = useState(current);
  useEffect(() => {
    const on = (e) => setLayout(e.detail || current);
    window.addEventListener("rf-layout", on);
    setLayout(current);
    return () => window.removeEventListener("rf-layout", on);
  }, []);
  return layout;
}
