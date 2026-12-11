// What the viewer is watching / has watched → Continue Watching, which titles the
// Home rows hide, and where a series opens. Pure functions (tests/watchState.test.js).
//
// Keys: movies "movie_<id>"; episodes "tv_<id>_s<S>e<E>" (progress %, timestamps s,
// watched flags). History: one entry per title (newest first), a series entry holds
// the episode last started. seriesNext: { [showId]: Up Next card }.

const DAY = 24 * 3600 * 1000;
const STALE_MS = 14 * DAY; // a title with no real progress stays this long
const EP_KEY = /^tv_(\d+)_s(\d+)e(\d+)$/;

const epKey = (id, s, e) => `tv_${id}_s${s}e${e}`;
const later = (a, b) => a.season > b.season || (a.season === b.season && a.episode > b.episode);

// Watched for real: past 2 % or a minute in.
function realProgress(pk, progress, timestamps) {
  const p = progress[pk];
  const t = timestamps[pk];
  return (p != null && p >= 2) || (t != null && t >= 60);
}
// Opened and closed again within seconds. Nothing reported at all is NOT this — a
// server that doesn't report progress must not hide what's being watched.
function openedBriefly(pk, progress, timestamps) {
  const p = progress[pk];
  const t = timestamps[pk];
  if (p == null && t == null) return false;
  return (t == null || t < 30) && (p == null || p < 1);
}
function finished(pk, progress, watched) {
  const p = progress[pk];
  return !!watched[pk] || (p != null && p >= 98);
}

// Highest watched episode per show: Map(showId string → { season, episode }).
export function watchedShowIndex(watched = {}) {
  const out = new Map();
  for (const k of Object.keys(watched)) {
    if (!watched[k]) continue;
    const m = EP_KEY.exec(k);
    if (!m) continue;
    const cur = { season: Number(m[2]), episode: Number(m[3]) };
    if (cur.season < 1) continue; // specials don't count
    const prev = out.get(m[1]);
    if (!prev || later(cur, prev)) out.set(m[1], cur);
  }
  return out;
}

export function maxWatchedEpisode(watched, showId) {
  return watchedShowIndex(watched).get(String(showId)) || null;
}

// Continue Watching cards, newest first. Card shape as before (history / Up Next
// entries) plus lastAt.
export function buildContinueWatching({
  history = [], progress = {}, timestamps = {}, watched = {}, seriesNext = {}, now = Date.now(),
} = {}) {
  const cards = [];
  const fresh = (at) => now - (at || 0) < STALE_MS;

  // Episodes with progress, per show (to find the real place when another episode
  // was only opened briefly).
  const epsByShow = new Map();
  for (const k of Object.keys(progress)) {
    const m = EP_KEY.exec(k);
    if (!m) continue;
    if (!epsByShow.has(m[1])) epsByShow.set(m[1], []);
    epsByShow.get(m[1]).push({ season: Number(m[2]), episode: Number(m[3]), pk: k });
  }

  const tvHistory = new Map();
  for (const h of history) {
    if (!h || h.id == null) continue;
    if (h.media_type === "tv") {
      if (!tvHistory.has(String(h.id))) tvHistory.set(String(h.id), h);
      continue;
    }
    const pk = `movie_${h.id}`;
    if (finished(pk, progress, watched) || openedBriefly(pk, progress, timestamps)) continue;
    if (!realProgress(pk, progress, timestamps) && !fresh(h.watchedAt)) continue;
    cards.push({ ...h, lastAt: h.watchedAt || 0 });
  }

  const showIds = new Set([...tvHistory.keys(), ...Object.keys(seriesNext).map(String)]);
  for (const id of showIds) {
    const h = tvHistory.get(id) || null;
    const next = seriesNext[id] || null;
    const base = h || next;
    if (!base) continue;
    const lastAt = Math.max(h?.watchedAt || 0, next?.watchedAt || 0);
    const hk = h && h.season != null && h.episode != null ? epKey(id, h.season, h.episode) : null;
    let card = null;

    // 1. The episode last started, watched for real.
    if (hk && !finished(hk, progress, watched) && realProgress(hk, progress, timestamps)) {
      card = { ...h };
    }
    // 2. Another episode of the show that's really in progress (highest one).
    if (!card) {
      const eps = (epsByShow.get(id) || [])
        .filter((e) => !finished(e.pk, progress, watched) && realProgress(e.pk, progress, timestamps))
        .sort((a, b) => (later(a, b) ? -1 : 1));
      if (eps.length) {
        const e = eps[0];
        const same = h && h.season === e.season && h.episode === e.episode;
        card = {
          id: base.id, title: base.title || base.name, name: base.name || base.title,
          poster_path: base.poster_path, media_type: "tv",
          season: e.season, episode: e.episode, episodeName: same ? h.episodeName || null : null,
          watchedAt: base.watchedAt,
        };
      }
    }
    // 3. Up Next (the episode after the last one finished) — unless already watched.
    if (!card && next && next.season != null && !watched[epKey(id, next.season, next.episode)]) {
      card = { ...next, _isSeriesNext: true };
    }
    // 4. The episode last started, even with no / little progress reported.
    if (!card && hk && !finished(hk, progress, watched) && !openedBriefly(hk, progress, timestamps) && fresh(h.watchedAt)) {
      card = { ...h };
    }
    if (card) cards.push({ ...card, lastAt });
  }

  return cards.sort((a, b) => b.lastAt - a.lastAt);
}

// Season a series opens on when there's nothing to resume: the one after the last
// watched episode (a new season → its season, episode 1 is then the first unwatched).
export function landingSeason(seasons, watched, showId, today = new Date().toISOString().slice(0, 10)) {
  const list = (seasons || [])
    .filter((s) => s && s.season_number > 0)
    .sort((a, b) => a.season_number - b.season_number);
  if (!list.length) return 1;
  const last = maxWatchedEpisode(watched, showId);
  if (!last) return list[0].season_number;
  const cur = list.find((s) => s.season_number === last.season);
  if (cur && last.episode < (cur.episode_count || 0)) return cur.season_number;
  const next = list.find((s) => s.season_number > last.season && s.episode_count > 0 && (!s.air_date || s.air_date <= today));
  return next ? next.season_number : (cur ? cur.season_number : list[list.length - 1].season_number);
}

// Home rows / their Show More grids: hide what's watched or being watched.
//   ctx.cwKeys      Set of "movie_<id>" / "tv_<id>" in Continue Watching
//   ctx.lastWatched watchedShowIndex(watched)
//   ctx.aired       { [showId]: { s, e } } last aired episode (seriesAiredCache)
// A series you've watched shows again only once a newer episode has aired.
export function isHiddenOnHome(item, { watched = {}, cwKeys = new Set(), lastWatched = new Map(), aired = {} } = {}) {
  if (!item || item.id == null) return false;
  const tv = item.media_type === "tv";
  if (cwKeys.has(`${tv ? "tv" : "movie"}_${item.id}`)) return true;
  if (!tv) return !!watched[`movie_${item.id}`];
  const last = lastWatched.get(String(item.id));
  if (!last) return false;
  const a = aired[String(item.id)];
  if (!a || !(a.s > 0)) return true; // not known yet / nothing new
  return !later({ season: a.s, episode: a.e }, last);
}

// Shows whose "anything new aired?" answer is missing or older than a day: watched
// before, not in Continue Watching.
export const AIRED_TTL = DAY;
export function airedToCheck(items, { cwKeys = new Set(), lastWatched = new Map(), aired = {}, now = Date.now() } = {}) {
  const ids = [];
  for (const it of items || []) {
    if (!it || it.media_type !== "tv" || it.id == null) continue;
    const id = String(it.id);
    if (ids.includes(id) || cwKeys.has(`tv_${id}`) || !lastWatched.has(id)) continue;
    const a = aired[id];
    if (a && now - (a.checkedAt || 0) < AIRED_TTL) continue;
    ids.push(id);
  }
  return ids;
}
