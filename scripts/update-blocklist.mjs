// Refresh the ad/tracker blocklist bundled into the Android app.
//
// Downloads the lists in SOURCES, merges scripts/adblock-custom.txt, and writes
// android/app/src/main/assets/adblock/domains.txt (one domain per line; a
// domain also blocks all of its subdomains). The overlay player in
// MainActivity.java drops any request to a listed domain.
//
// HaGeZi Pro is required (the script stops if it fails). The extra lists are
// optional: if one fails to download or looks wrong it is skipped and the rest
// are still written.
//
// Run before every release:  npm run update:blocklist

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const HAGEZI = "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard";
const SOURCES = [
  { name: "HaGeZi Pro", url: `${HAGEZI}/pro-onlydomains.txt`, min: 50000, required: true },
  { name: "HaGeZi Pop-Up Ads", url: `${HAGEZI}/popupads-onlydomains.txt`, min: 1000 },
  { name: "HaGeZi Threat Intel mini", url: `${HAGEZI}/tif.mini-onlydomains.txt`, min: 20000 },
  { name: "FMHY Unsafe Sites", url: "https://raw.githubusercontent.com/fmhy/FMHYFilterlist/main/filterlist-domains.txt", min: 50 },
];
const CUSTOM = join(root, "scripts", "adblock-custom.txt");
const OUT = join(root, "android", "app", "src", "main", "assets", "adblock", "domains.txt");

// Hosts the player needs — never blocked, even if a list ever includes them.
const NEVER = [
  "cineby.homes", "cloudorchestranova.com", "stellarconductornexus.com", "vsembed.ru", "vidsrc.sh", "vidapi.cloud",
  "vidrock.net", "vixsrc.to", "vidnest.fun",
  "themoviedb.org", "tmdb.org", "jsdelivr.net", "opensubtitles.org", "github.com",
  "githubusercontent.com", "iptv-org.github.io",
  "youtube-nocookie.com", "youtube.com", "ytimg.com", "googlevideo.com",
  "inv.nadeko.net", "invidious.nerdvpn.de", "yewtu.be", "invidious.privacyredirect.com",
];

const clean = (text) => text.split(/\r?\n/)
  .map((l) => l.trim().toLowerCase().replace(/^\|\|/, "").replace(/\^.*$/, "").replace(/^\*\./, ""))
  .filter((l) => l && !l.startsWith("#") && !l.startsWith("!") && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(l));

const used = [];
const lists = [];
for (const src of SOURCES) {
  try {
    const res = await fetch(src.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = clean(await res.text());
    if (list.length < src.min) throw new Error(`only ${list.length} domains`);
    lists.push(list);
    used.push({ ...src, count: list.length });
  } catch (err) {
    if (src.required) throw new Error(`${src.name} download failed (${err.message}) — not writing`);
    console.warn(`! skipped ${src.name}: ${err.message}`);
  }
}
const custom = clean(readFileSync(CUSTOM, "utf8"));

const isNever = (d) => NEVER.some((n) => d === n || d.endsWith("." + n));
const all = [...new Set([...lists.flat(), ...custom])].filter((d) => !isNever(d)).sort();

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT,
  `# Rush Flix ad/tracker blocklist — generated ${new Date().toISOString().slice(0, 10)}\n` +
  used.map((s) => `# Source: ${s.name} ${s.url}\n`).join("") +
  `# Source: scripts/adblock-custom.txt\n` +
  all.join("\n") + "\n");
console.log(`✓ blocklist: ${all.length} domains → ${OUT}`);
for (const s of used) console.log(`  ${s.name}: ${s.count}`);
console.log(`  custom: ${custom.length}`);
