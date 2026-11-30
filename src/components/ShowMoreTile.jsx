// "Show More" tile at the end of a row (Home + Platforms). rowKey marks the
// tile (data-show-more) so the page can put focus back on it after Back.
export default function ShowMoreTile({ rowKey, sub, onOpen }) {
  return (
    <div
      className="card show-more-card"
      tabIndex={0}
      data-focusable
      data-show-more={rowKey}
      role="button"
      aria-label={`Show more: ${sub}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onOpen(); } }}
    >
      <span className="show-more-icon" aria-hidden="true">›</span>
      <span className="show-more-label">Show More</span>
      <span className="show-more-sub">{sub}</span>
    </div>
  );
}
