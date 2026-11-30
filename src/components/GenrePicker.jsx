// Genre switcher in a row title (Home + Platforms genre rows): "‹ Action ›".
// Remote: focus the name, Left/Right cycle (the keys are used up here, so
// tvNav doesn't also move focus). Mouse: the arrows (data-nav-skip: not remote\n// stops — Down from a wide card used to land on the little arrow).
export default function GenrePicker({ genres, selectedId, onSelect }) {
  if (!genres || genres.length === 0) return null;
  const idx = genres.findIndex((g) => g.id === selectedId);
  const currentName = genres[idx]?.name || "";
  const cyclePrev = (e) => { e.stopPropagation(); onSelect(genres[(idx - 1 + genres.length) % genres.length].id); };
  const cycleNext = (e) => { e.stopPropagation(); onSelect(genres[(idx + 1) % genres.length].id); };
  const arrow = {
    background: "none", border: "none", color: "var(--text)",
    padding: "4px 12px", cursor: "pointer", opacity: 0.5,
    fontSize: 15, lineHeight: 1,
  };
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 6,
        fontSize: 13,
        overflow: "hidden",
      }}
    >
      <button tabIndex={-1} data-nav-skip onClick={cyclePrev} style={arrow} aria-label="Previous genre">‹</button>
      <button
        tabIndex={0}
        data-focusable
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") { e.preventDefault(); cyclePrev(e); }
          else if (e.key === "ArrowRight") { e.preventDefault(); cycleNext(e); }
        }}
        style={{
          background: "none", border: "none", color: "var(--text)",
          padding: "4px 0", cursor: "default",
          minWidth: "8rem", textAlign: "center", fontSize: 13,
        }}
      >{currentName}</button>
      <button tabIndex={-1} data-nav-skip onClick={cycleNext} style={arrow} aria-label="Next genre">›</button>
    </div>
  );
}
