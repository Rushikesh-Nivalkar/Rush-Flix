// Phone QR setup: the Android app runs a small local server (TokenRelayServer)
// that the phone sends the TMDB token to. It uses port 8080 unless that's taken
// (e.g. Kodi on an NVIDIA Shield), so ask the app which port it got.
export function relayPort() {
  try {
    const p = Number(window.RushFlixBridge?.relayPort?.());
    if (p > 0) return p;
  } catch { /* older app or browser */ }
  return 8080;
}
