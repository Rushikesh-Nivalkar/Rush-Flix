// Trailer URL for TrailerModal: YouTube's privacy-enhanced player only.
// (Invidious fallbacks were removed — if YouTube can't play it, the modal says
// "No trailer found". A fuller YouTube integration is planned separately.)

const VALID_KEY = /^[A-Za-z0-9_-]{6,20}$/;

export function trailerUrl(key, origin) {
  if (!key || !VALID_KEY.test(key)) return null;
  const yt = new URL(`https://www.youtube-nocookie.com/embed/${key}`);
  yt.search = new URLSearchParams({
    autoplay: "1", rel: "0", playsinline: "1", modestbranding: "1", enablejsapi: "1",
    ...(origin && /^https?:\/\//.test(origin) ? { origin } : {}),
  }).toString();
  return yt.toString();
}
