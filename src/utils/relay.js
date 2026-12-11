// Phone QR setup: the Android app runs a small local server (TokenRelayServer) that
// the phone sends the TMDB token to — ONLY while the QR tab is open, with a fresh
// one-time code that the QR link and every request carry. Port 8080 unless taken
// (e.g. Kodi on an NVIDIA Shield).

// { port, code } — or null (browser / older app / couldn't start).
export function startRelay() {
  try {
    const r = JSON.parse(window.RushFlixBridge?.startRelay?.() || "{}");
    return r && r.port > 0 && typeof r.code === "string" && r.code ? { port: r.port, code: r.code } : null;
  } catch {
    return null;
  }
}

export function stopRelay() {
  try { window.RushFlixBridge?.stopRelay?.(); } catch { /* older app or browser */ }
}

// QR link the phone opens (the TV's own server serves the token form there).
export const phoneSetupUrl = (ip, relay) =>
  `http://${ip}:${relay.port}/?setup=phone&c=${encodeURIComponent(relay.code)}`;

export const relayBase = (relay) => `http://localhost:${relay.port}`;

export const tokenStatusUrl = (relay) =>
  `${relayBase(relay)}/api/token-status?c=${encodeURIComponent(relay.code)}`;
