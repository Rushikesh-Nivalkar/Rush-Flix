// "Watch in order": the other movies and series of the franchise this title
// belongs to, in release order (Avatar: The Last Airbender → The Legend of Korra
// → Avatar Aang…). Source: Wikidata — the title's series (P179) or media
// franchise (P8345), members that have a TMDB movie (P4947) / TV (P4983) id —
// with TMDB's movie collection as the fallback. Cached per title for a week.
//
// Uses Wikidata's regular API (CORS via origin=*), not the SPARQL query service:
// that one rate-limits (HTTP 429). Three small calls: the title's groups, a
// search for everything in each group, then those items' ids and dates.

const API = "https://www.wikidata.org/w/api.php?format=json&origin=*&";
const CACHE_KEY = "rushflix_watchOrderCache"; // "Cache" in the name: left out of backups
const TTL = 7 * 24 * 3600 * 1000;
const MAX = 25;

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

async function wd(query) {
  const r = await fetch(API + query);
  if (!r.ok) throw new Error(`Wikidata HTTP ${r.status}`);
  return r.json();
}

// All groups the item is in, with their members (TMDB ids + dates).
async function wikidataRows(qid) {
  const self = (await wd(`action=wbgetentities&ids=${qid}&props=claims`)).entities?.[qid];
  const groups = [
    ...claimValues(self?.claims, "P179").map((v) => [v.id, "series"]),
    ...claimValues(self?.claims, "P8345").map((v) => [v.id, "franchise"]),
  ].filter(([g]) => /^Q\d+$/.test(g || "")).slice(0, 4);
  const rows = [];
  for (const [g, kind] of groups) {
    const s = await wd(`action=query&list=search&srnamespace=0&srlimit=100&srsearch=${encodeURIComponent(`haswbstatement:P179=${g}|P8345=${g}`)}`);
    const ids = (s.query?.search || []).map((x) => x.title).filter((t) => /^Q\d+$/.test(t));
    for (let i = 0; i < ids.length; i += 50) {
      const ents = (await wd(`action=wbgetentities&props=claims&ids=${ids.slice(i, i + 50).join("|")}`)).entities || {};
      for (const ent of Object.values(ents)) {
        const mv = claimValues(ent.claims, "P4947")[0];
        const tv = claimValues(ent.claims, "P4983")[0];
        if (mv || tv) rows.push({ g, kind, mv, tv, date: earliestDate(ent.claims) });
      }
    }
  }
  return rows;
}

function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; } }
function writeCache(c) {
  try {
    const keys = Object.keys(c);
    if (keys.length > 200) keys.sort((a, b) => c[a].at - c[b].at).slice(0, keys.length - 200).forEach((k) => delete c[k]);
    localStorage.setItem(CACHE_KEY, JSON.stringify(c));
  } catch { /* full storage: skip caching */ }
}

async function mapLimit(list, n, fn) {
  const out = new Array(list.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; try { out[k] = await fn(list[k]); } catch { out[k] = null; } }
  }));
  return out;
}

const toCard = (d, media_type) => d && d.id && ({
  id: d.id, media_type, title: d.title, name: d.name, poster_path: d.poster_path, backdrop_path: d.backdrop_path,
  vote_average: d.vote_average, vote_count: d.vote_count, release_date: d.release_date, first_air_date: d.first_air_date,
});

// details: the title's TMDB details incl. external_ids (and belongs_to_collection for movies).
// tmdb: (path) => Promise<json>. Resolves to the full ordered list (current title included) or [].
export async function loadWatchOrder(type, details, tmdb) {
  if (!details?.id) return [];
  const selfKey = `${type}_${details.id}`;
  const cache = readCache();
  const hit = cache[selfKey];
  if (hit && Date.now() - hit.at < TTL) return hit.list;

  let list = [];
  let wikidataOk = true;
  const qid = details.external_ids?.wikidata_id;
  if (qid && /^Q\d+$/.test(qid)) {
    try {
      const grp = pickGroup(buildGroups(await wikidataRows(qid)));
      if (grp) {
        const members = grp.members.slice(0, 60);
        const minVotes = grp.kind === "series" ? 5 : 50; // franchise lists carry minor specials
        const cards = await mapLimit(members, 6, (m) => tmdb(`/${m.media_type}/${m.id}`).then((d) => toCard(d, m.media_type)));
        list = cards.filter((c, i) => c && (c.vote_count >= minVotes || members[i].key === selfKey)).slice(0, MAX);
      }
    } catch { wikidataOk = false; /* Wikidata unreachable: try the collection, don't cache */ }
  }
  if (list.length < 2 && type === "movie" && details.belongs_to_collection?.id) {
    try {
      const col = await tmdb(`/collection/${details.belongs_to_collection.id}`);
      list = (col.parts || []).filter((p) => p.release_date)
        .sort((a, b) => a.release_date.localeCompare(b.release_date))
        .map((p) => toCard(p, "movie")).filter(Boolean).slice(0, MAX);
    } catch { /* no collection */ }
  }
  if (list.length < 2) list = [];
  if (wikidataOk) { cache[selfKey] = { at: Date.now(), list }; writeCache(cache); }
  return list;
}
