// "Watch in order": the other movies and series of the franchise this title
// belongs to, in release order (Avatar: The Last Airbender → The Legend of Korra
// → Avatar Aang…). Source: Wikidata — the title's series (P179) or media
// franchise (P8345), members that have a TMDB movie (P4947) / TV (P4983) id —
// with TMDB's movie collection as the fallback. Cached per title for a week.
//
// Uses Wikidata's regular API (CORS via origin=*), not the SPARQL query service:
// that one rate-limits (HTTP 429). Small calls: the title's groups, a search for
// everything in each group, then those items' ids and dates — the groups and
// chunks run side by side (they used to run one after another: ~1 minute).
//
// Speed (2026-12): movies show TMDB's collection at once (onPartial) while Wikidata
// loads; Wikidata (2 requests at a time — it answers bursts with 429) gets WIKIDATA_TIMEOUT_MS in total; TMDB lookups stop once the row
// is full; a finished list is remembered for every title in it (opening the next
// film is instant); Home warms it up while a poster is focused (prefetchWatchOrder).

const API = "https://www.wikidata.org/w/api.php?format=json&origin=*&";
// v2: lists built before sequel / "based on" links were followed (Seven Havens
// missing) are ignored. "Cache" in the name: left out of backups.
const CACHE_KEY = "rushflix_watchOrderCache_v2";
const TTL = 7 * 24 * 3600 * 1000;
const MAX = 25;
const WIKIDATA_TIMEOUT_MS = 15000;
const LOOKUP_BATCH = 8;

const claimValues = (claims, p) => (claims?.[p] || [])
  .filter((c) => c.rank !== "deprecated").map((c) => c.mainsnak?.datavalue?.value).filter((v) => v != null);
const earliestDate = (claims) => [...claimValues(claims, "P577"), ...claimValues(claims, "P580")]
  .map((v) => String(v.time || "").replace(/^\+/, "").slice(0, 10)).filter((d) => /^\d{4}/.test(d)).sort()[0] || null;

// Rows {g, kind, mv?, tv?, date?} → groups of dated members in release order,
// one entry per TMDB title.
export function buildGroups(rows) {
  const groups = new Map();
  for (const r of rows || []) {
    if (!r?.g || !r.date || (!r.mv && !r.tv)) continue;
    const media_type = r.mv ? "movie" : "tv";
    const id = Number(r.mv || r.tv);
    if (!Number.isFinite(id)) continue;
    if (!groups.has(r.g)) groups.set(r.g, { id: r.g, kind: r.kind || "franchise", members: [] });
    const grp = groups.get(r.g);
    const key = `${media_type}_${id}`;
    const date = r.date.slice(0, 10);
    const prev = grp.members.find((m) => m.key === key);
    if (prev) { if (date < prev.date) prev.date = date; continue; }
    grp.members.push({ key, media_type, id, date });
  }
  for (const grp of groups.values()) grp.members.sort((a, b) => a.date.localeCompare(b.date));
  return [...groups.values()];
}

// The most specific useful group: the largest "series" with 2+ titles, else the
// largest franchise. (Star Wars → the 9-film saga, not all 54 franchise titles
// with Lego specials and parodies; Avatar has only a franchise.)
export function pickGroup(groups) {
  const ok = groups.filter((g) => g.members.length >= 2);
  const bySize = (a, b) => b.members.length - a.members.length;
  return ok.filter((g) => g.kind === "series").sort(bySize)[0] || ok.sort(bySize)[0] || null;
}

// Wikidata answers bursts with HTTP 429 ("retry after 10 s"), so at most
// WD_PARALLEL requests run at once, and a 429 waits (up to 5 s) and tries once more.
const WD_PARALLEL = 2;
let wdActive = 0;
const wdQueue = [];
const wdSlot = () => new Promise((res) => { if (wdActive < WD_PARALLEL) { wdActive++; res(); } else wdQueue.push(res); });
const wdFree = () => { const next = wdQueue.shift(); if (next) next(); else wdActive--; };
const wait = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener?.("abort", () => { clearTimeout(t); rej(new Error("aborted")); }, { once: true });
});

async function wd(query, signal) {
  await wdSlot();
  try {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new Error("aborted");
      const r = await fetch(API + query, { signal });
      if (r.status === 429 && attempt === 0) {
        const after = Number(r.headers?.get?.("retry-after")) || 2;
        await wait(Math.min(after, 5) * 1000, signal);
        continue;
      }
      if (!r.ok) throw new Error(`Wikidata HTTP ${r.status}`);
      return r.json();
    }
  } finally {
    wdFree();
  }
}

const isQ = (q) => /^Q\d+$/.test(q || "");
const groupsOf = (claims) => [
  ...claimValues(claims, "P179").map((v) => [v.id, "series"]),
  ...claimValues(claims, "P8345").map((v) => [v.id, "franchise"]),
].filter(([g]) => isQ(g));
// Sequel / prequel / adaptation links (follows, followed by, based on).
const LINKS = ["P155", "P156", "P144"];
const linksOf = (claims) => LINKS.flatMap((p) => claimValues(claims, p).map((v) => v.id)).filter(isQ);
const search = async (expr, signal) => ((await wd(`action=query&list=search&srnamespace=0&srlimit=100&srsearch=${encodeURIComponent(expr)}`, signal))
  .query?.search || []).map((x) => x.title).filter(isQ);
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

// One group's members (TMDB ids + dates): everything in the group, plus titles that
// follow / are based on a member (when the group is small enough to ask).
async function groupRows(qid, g, kind, signal) {
  const ids = new Set([qid, ...await search(`haswbstatement:P179=${g}|P8345=${g}`, signal)]);
  if (ids.size <= 40) {
    const found = await Promise.all(chunks([...ids], 20).map((chunk) =>
      search("haswbstatement:" + chunk.flatMap((m) => [`P155=${m}`, `P144=${m}`]).join("|"), signal)));
    found.flat().forEach((x) => ids.add(x));
  }
  const pages = await Promise.all(chunks([...ids], 50).map((part) =>
    wd(`action=wbgetentities&props=claims&ids=${part.join("|")}`, signal)));
  const rows = [];
  for (const page of pages) {
    for (const ent of Object.values(page.entities || {})) {
      const mv = claimValues(ent.claims, "P4947")[0];
      const tv = claimValues(ent.claims, "P4983")[0];
      if (mv || tv) rows.push({ g, kind, mv, tv, date: earliestDate(ent.claims) });
    }
  }
  return rows;
}

// All groups the item is in, with their members (TMDB ids + dates).
// Wikidata is incomplete, so two extra steps:
//  - a title in no series / franchise borrows the group of what it follows, is
//    followed by or is based on (Avatar: Seven Havens follows The Legend of Korra);
//  - titles that follow / are based on a member join the group even without the
//    franchise link (so Seven Havens also shows on the Aang and Korra pages).
// Groups are fetched side by side.
async function wikidataRows(qid, signal) {
  const self = (await wd(`action=wbgetentities&ids=${qid}&props=claims`, signal)).entities?.[qid];
  let groups = groupsOf(self?.claims);
  if (!groups.length) {
    const rel = linksOf(self?.claims).slice(0, 5);
    if (rel.length) {
      const ents = (await wd(`action=wbgetentities&props=claims&ids=${rel.join("|")}`, signal)).entities || {};
      groups = Object.values(ents).flatMap((e) => groupsOf(e.claims));
    }
  }
  groups = groups.filter(([g], i, a) => a.findIndex(([h]) => h === g) === i).slice(0, 4);
  return (await Promise.all(groups.map(([g, kind]) => groupRows(qid, g, kind, signal)))).flat();
}

function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; } }
function writeCache(c) {
  try {
    const keys = Object.keys(c);
    if (keys.length > 200) keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - 200).forEach((k) => delete c[k]);
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch { /* full storage: skip caching */ }
}

const toCard = (d, media_type) => d && d.id && ({
  id: d.id, media_type, title: d.title, name: d.name, poster_path: d.poster_path, backdrop_path: d.backdrop_path,
  vote_average: d.vote_average, vote_count: d.vote_count, release_date: d.release_date, first_air_date: d.first_air_date,
});

// The group's titles as cards, in release order, minor ones (few votes) left out.
// Looked up a batch at a time and stopped once the row is full (MAX).
async function memberCards(members, minVotes, selfKey, tmdb) {
  const list = [];
  for (let i = 0; i < members.length && list.length < MAX; i += LOOKUP_BATCH) {
    const batch = members.slice(i, i + LOOKUP_BATCH);
    const cards = await Promise.all(batch.map((m) =>
      tmdb(`/${m.media_type}/${m.id}`).then((d) => toCard(d, m.media_type)).catch(() => null)));
    cards.forEach((c, j) => { if (c && (c.vote_count >= minVotes || batch[j].key === selfKey)) list.push(c); });
  }
  return list.slice(0, MAX);
}

async function collectionCards(details, tmdb) {
  if (!details.belongs_to_collection?.id) return [];
  try {
    const col = await tmdb(`/collection/${details.belongs_to_collection.id}`);
    return (col.parts || []).filter((p) => p.release_date)
      .sort((a, b) => a.release_date.localeCompare(b.release_date))
      .map((p) => toCard(p, "movie")).filter(Boolean).slice(0, MAX);
  } catch {
    return [];
  }
}

// What's already known for a title — at once, no network (the page shows it on open).
// null = not known yet; [] = known: not part of a series.
export function cachedWatchOrder(type, id) {
  const hit = readCache()[`${type}_${id}`];
  return hit && Date.now() - hit.at < TTL ? hit.list : null;
}

// A finished list is remembered for every title in it, so the next film / season
// of the franchise opens with the row already there.
function remember(selfKey, list) {
  const cache = readCache();
  const at = Date.now();
  cache[selfKey] = { at, list };
  for (const c of list) {
    const key = `${c.media_type}_${c.id}`;
    if (key !== selfKey && !(cache[key] && at - cache[key].at < TTL)) cache[key] = { at, list };
  }
  writeCache(cache);
}

const inflight = new Map(); // selfKey → Promise (a page and a poster warm-up share one load)

// details: the title's TMDB details incl. external_ids (and belongs_to_collection for movies).
// tmdb: (path) => Promise<json>. Resolves to the full ordered list (current title included) or [].
// onPartial(list): a quick first list (a movie's TMDB collection) before Wikidata answers.
export function loadWatchOrder(type, details, tmdb, { onPartial } = {}) {
  if (!details?.id) return Promise.resolve([]);
  const selfKey = `${type}_${details.id}`;
  const known = cachedWatchOrder(type, details.id);
  if (known) return Promise.resolve(known);
  let p = inflight.get(selfKey);
  if (!p) {
    p = buildWatchOrder(type, details, tmdb, selfKey).finally(() => inflight.delete(selfKey));
    inflight.set(selfKey, p);
  }
  if (onPartial && type === "movie" && details.belongs_to_collection?.id) {
    collectionCards(details, tmdb).then((l) => { if (l.length >= 2) onPartial(l); });
  }
  return p;
}

async function buildWatchOrder(type, details, tmdb, selfKey) {
  let list = [];
  let wikidataOk = true;
  const qid = details.external_ids?.wikidata_id;
  if (qid && /^Q\d+$/.test(qid)) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), WIKIDATA_TIMEOUT_MS) : null;
    try {
      const grp = pickGroup(buildGroups(await wikidataRows(qid, ctrl?.signal)));
      clearTimeout(timer);
      if (grp) {
        const minVotes = grp.kind === "series" ? 5 : 50; // franchise lists carry minor specials
        list = await memberCards(grp.members.slice(0, 60), minVotes, selfKey, tmdb);
      }
    } catch {
      clearTimeout(timer);
      wikidataOk = false; // Wikidata slow / unreachable: use the collection, don't remember
    }
  }
  if (list.length < 2 && type === "movie") list = await collectionCards(details, tmdb);
  if (list.length < 2) list = [];
  if (wikidataOk) remember(selfKey, list);
  return list;
}

// Home: a poster the remote rests on gets its list made in the background (its card
// details carry external_ids), so the page opens with Watch in Order ready.
export function prefetchWatchOrder(type, details, tmdb) {
  if (!details?.id || cachedWatchOrder(type, details.id)) return;
  loadWatchOrder(type, details, tmdb).catch(() => {});
}
