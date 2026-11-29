// Browsing lists (Home rows + hero, Show More grids) show released titles only.
// A title counts as released when it has a release / first-air date on or before
// today (local time). Undated titles are treated as unreleased.

export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function isReleased(item, today = todayISO()) {
  if (!item) return false;
  const d = item.release_date || item.first_air_date;
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d) && d.slice(0, 10) <= today;
}

export const onlyReleased = (items, today = todayISO()) =>
  (items || []).filter((i) => isReleased(i, today));
