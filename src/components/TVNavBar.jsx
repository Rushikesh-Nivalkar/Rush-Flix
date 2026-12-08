import { HomeIcon, SearchIcon, HistoryIcon, SettingsIcon, LiveIcon, PlatformsIcon, VideoPlayIcon } from "./Icons";
import { youtubeAvailable } from "../youtube-core/youtube";
import { leaveMenuToPage } from "../utils/tvNav";
import RushFlixLogo from "./RushFlixLogo";

// Side menu (left rail): icons only while closed; labels show when it opens
// (remote focus inside it, or mouse hover) — see .tv-navbar in tv.css.
export default function TVNavBar({ page, onNavigate, onSearch, activeProfile, liveCountry }) {

  const items = [
    { id: "home",     label: "Home",    icon: <HomeIcon /> },
    { id: "search",   label: "Search",  icon: <SearchIcon />, action: onSearch },
    { id: "platforms", label: "Platforms", icon: <PlatformsIcon /> },
    // Android app only (SmartTube's engine) — hidden on LG / in a browser.
    ...(youtubeAvailable() ? [{ id: "youtube", label: "YouTube", icon: <VideoPlayIcon /> }] : []),
    { id: "history",  label: "Library", icon: <HistoryIcon /> },
    { id: "live",     label: "Live TV", icon: <LiveIcon /> },
    ...(liveCountry ? [{
      id: "live-country",
      label: liveCountry,
      icon: <img
        src={`https://flagcdn.com/20x15/${liveCountry.toLowerCase()}.png`}
        alt={liveCountry}
        style={{ width: "1.5rem", height: "auto", borderRadius: 2, display: "block" }}
      />,
    }] : []),
    { id: "settings", label: "Settings", icon: <SettingsIcon /> },
  ];

  return (
    <nav className="tv-navbar" aria-label="Main menu">
      <div className="tv-navbar-logo" aria-hidden="true">
        <RushFlixLogo size="sm" animate={false} />
      </div>
      <div className="tv-navbar-items">
        {items.map((item) => (
          <button
            key={item.id}
            className={`tv-navbar-btn tv-focusable${page === item.id ? " active" : ""}`}
            tabIndex={0}
            data-nav-active={page === item.id ? "true" : undefined}
            aria-label={item.label}
            onClick={() => { (item.action ?? (() => onNavigate(item.id)))(); leaveMenuToPage(); }}
          >
            <span className="tv-navbar-icon">{item.icon}</span>
            <span className="tv-navbar-label">{item.label}</span>
          </button>
        ))}
      </div>
      {activeProfile && (
        <button
          className="tv-navbar-profile tv-focusable"
          tabIndex={0}
          onClick={() => onNavigate("profiles")}
        >
          <span className="tv-navbar-avatar">{activeProfile.avatar}</span>
          <span className="tv-navbar-pname">{activeProfile.name}</span>
        </button>
      )}
    </nav>
  );
}
