// "[ Movies | Series ]" pill switch in a row title (Home: Recently Added,
// Trending, Top Rated; Platforms: Top 10). Remote: Left/Right between the two,
// Enter switches. Styles: .top-tabs / .top-tab in tv.css.
const TABS = [{ type: "movie", label: "Movies" }, { type: "tv", label: "Series" }];

export default function TypeTabs({ value, onChange, label }) {
  return (
    // data-no-top-snap: Up from the row onto the switch only moves the cursor —
    // the page doesn't jump back to the top (banner / logos) until the next Up.
    <div className="top-tabs" role="tablist" aria-label={label} data-no-top-snap>
      {TABS.map((t) => (
        <button
          key={t.type}
          className={`top-tab${value === t.type ? " top-tab--active" : ""}`}
          role="tab"
          aria-selected={value === t.type}
          tabIndex={0}
          onClick={() => onChange(t.type)}
        >{t.label}</button>
      ))}
    </div>
  );
}
