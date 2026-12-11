import { describe, it, expect, afterEach } from "vitest";
import { startRelay, phoneSetupUrl, tokenStatusUrl } from "../src/utils/relay";

// Phone QR setup: the token server runs only while the QR tab is open and every
// request carries the one-time code (TokenRelayServer).
describe("phone QR setup links", () => {
  afterEach(() => { delete globalThis.window; });

  it("carry the one-time code", () => {
    const r = { port: 8090, code: "Ab-_9z" };
    expect(phoneSetupUrl("192.168.1.20", r)).toBe("http://192.168.1.20:8090/?setup=phone&c=Ab-_9z");
    expect(tokenStatusUrl(r)).toBe("http://localhost:8090/api/token-status?c=Ab-_9z");
  });

  it("reads the app's answer, and gives up cleanly", () => {
    globalThis.window = { RushFlixBridge: { startRelay: () => '{"port":8080,"code":"xyz"}' } };
    expect(startRelay()).toEqual({ port: 8080, code: "xyz" });
    globalThis.window = { RushFlixBridge: { startRelay: () => '{"port":0}' } };
    expect(startRelay()).toBeNull();
    globalThis.window = {};
    expect(startRelay()).toBeNull();
  });
});
