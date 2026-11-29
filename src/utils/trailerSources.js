// Ordered trailer sources for TrailerModal (an <iframe> per source).

// YouTube front-ends (Invidious). Tried after YouTube's own player, Settings choice first.
export const INVIDIOUS_FALLBACKS = [
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
  "https://yewtu.be",
  "https://invidious.privacyredirect.com",
];

const VALID_KEY = /^[A-Za-z0-9_-]{6,20}$/;

export function trailerSources(key, invidiousBase, origin) {
  if (!key || !VALID_KEY.test(key)) return [];
  const yt = new URL(`https://www.youtube-nocookie.com/embed/${key}`);
  yt.search = new URLSearchParams({
    autoplay: "1", rel: "0", playsinline: "1", modestbranding: "1", enablejsapi: "1",
    ...(origin && /^https?:\/\//.test(origin) ? { origin } : {}),
  }).toString();
  const bases = [invidiousBase, ...INVIDIOUS_FALLBACKS]
    .filter(Boolean)
    .map((b) => b.replace(/\/$/, ""))
    .filter((b, i, a) => /^https:\/\//.test(b) && a.indexOf(b) === i);
  return [
    { kind: "youtube", url: yt.toString() },
    ...bases.map((b) => ({ kind: "invidious", url: `${b}/embed/${key}?autoplay=1&local=true` })),
  ];
}
