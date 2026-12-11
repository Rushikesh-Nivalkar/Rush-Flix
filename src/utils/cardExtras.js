// Data + pickers for the Home-page expanded card (CardExpand).

export const cardExtrasPath = (type, id) =>
  `/${type === "tv" ? "tv" : "movie"}/${id}?append_to_response=videos,credits,images,external_ids&include_image_language=en,null`;

// One shared request per title: started when a card gets focus (prefetch, during
// the short wait before it widens) and reused when the details render.
const _pending = new Map();
const MAX_PENDING = 40;
export function loadCardExtras(type, id, fetcher) {
  const k = `${type}_${id}`;
  if (!_pending.has(k)) {
    const p = fetcher(cardExtrasPath(type, id)).catch((e) => { _pending.delete(k); throw e; });
    _pending.set(k, p);
    while (_pending.size > MAX_PENDING) _pending.delete(_pending.keys().next().value);
  }
  return _pending.get(k);
}

// Title logo: English first, then language-neutral, then any; widest (best) of those.
export function pickLogo(logos) {
  if (!Array.isArray(logos) || !logos.length) return null;
  const rank = (l) => (l.iso_639_1 === "en" ? 0 : l.iso_639_1 == null ? 1 : 2);
  const best = logos
    .filter((l) => l && l.file_path)
    .sort((a, b) => rank(a) - rank(b) || (b.vote_average || 0) - (a.vote_average || 0))[0];
  return best ? best.file_path : null;
}

// YouTube trailer first, then a teaser, then any YouTube video (same order as MoviePage).
export function pickTrailer(videos) {
  if (!Array.isArray(videos)) return null;
  const yt = videos.filter((v) => v && v.site === "YouTube" && v.key);
  const v = yt.find((x) => x.type === "Trailer" && x.official !== false)
    || yt.find((x) => x.type === "Trailer")
    || yt.find((x) => x.type === "Teaser")
    || yt[0];
  return v ? v.key : null;
}

// Top-billed cast, comma separated.
export function castLine(cast, max = 4) {
  if (!Array.isArray(cast)) return "";
  return cast
    .slice()
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .map((c) => c && c.name)
    .filter(Boolean)
    .slice(0, max)
    .join(", ");
}

// "★ 6.3 · 2026 · Movie" line under a widened card.
export function metaLine(item) {
  const year = (item.release_date || item.first_air_date || "").slice(0, 4);
  const parts = [];
  if (item.vote_average > 0) parts.push(`★ ${Number(item.vote_average).toFixed(1)}`);
  if (year) parts.push(year);
  parts.push(item.media_type === "tv" ? "Series" : "Movie");
  return parts.join(" · ");
}
