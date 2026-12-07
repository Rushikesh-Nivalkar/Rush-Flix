import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import LivePlayer from "../components/LivePlayer";
import {
  fetchChannels, fetchChannelsByCountry,
  fetchChannelsMeta, fetchGuidesJson, enrichChannels,
  channelGenres, orderGenres,
  channelLanguages, languageOptions, channelInLanguage,
} from "../utils/m3uParser";

import { storage, STORAGE_KEYS } from "../utils/storage";
import { SearchIcon } from "../components/Icons";

// Country page language: a page-level choice for this app session only ("" = All).
// `chosen`: the viewer has picked one this session (OK / Down on the row) — until
// then the page opens with the cursor on the language row.
const sessionLang = {};
const sessionChosen = {};
const ccKey = (cc) => String(cc || "").toLowerCase();

export default function LiveTVPage({ offline, countryFilter }) {
  const hideNsfw = !!storage.get(STORAGE_KEYS.LIVE_TV_HIDE_NSFW);

  const [channels,      setChannels]      = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [error,         setError]         = useState(null);
  const [selectedGroup, setSelectedGroup] = useState(null);
  const [guidesMap,     setGuidesMap]     = useState(null);
  const [activeChannel, setActiveChannel] = useState(null);
  const [searchQuery,   setSearchQuery]   = useState("");
  const [langMap,       setLangMap]       = useState(null);
  const [selectedLang,  setSelectedLang]  = useState(() => sessionLang[ccKey(countryFilter)] || "");
  const langRowRef = useRef(null);

  const navZoneRef        = useRef("sidebar");
  const sidebarRef        = useRef(null);
  const panelRef          = useRef(null);
  const searchInputRef    = useRef(null);
  const lastChannelIdxRef = useRef(0);

  useEffect(() => {
    if (offline) { setLoading(false); setError("Live TV unavailable offline."); return; }
    setLoading(true);
    setError(null);

    const fetcher     = countryFilter ? fetchChannelsByCountry(countryFilter) : fetchChannels();
    const metaFetch   = hideNsfw ? fetchChannelsMeta().catch(() => null) : Promise.resolve(null);
    const guidesFetch = fetchGuidesJson().catch(() => null);

    let live = true;
    setLangMap(null);
    setSelectedLang(sessionLang[ccKey(countryFilter)] || "");
    Promise.all([fetcher, metaFetch, guidesFetch])
      .then(([ch, meta, guides]) => {
        if (!live) return;
        setChannels(meta ? enrichChannels(ch, meta) : ch);
        setGuidesMap(guides);
        setLoading(false);
        // Country page: which languages its channels are in (for the language row).
        if (countryFilter) channelLanguages(countryFilter, ch).then((m) => { if (live) setLangMap(m); }).catch(() => {});
      })
      .catch(() => { if (live) { setError("Could not load channels. Check your connection."); setLoading(false); } });
    return () => { live = false; };
  }, [offline, countryFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortedChannels = useMemo(() => {
    const isEnglish = (lang) =>
      !!lang && lang.split(";").some((l) => l.trim().toLowerCase() === "english");
    const base = hideNsfw ? channels.filter((ch) => !ch.isNsfw) : channels;
    const tagged = guidesMap
      ? base.map((ch) => ({ ...ch, hasEpg: !!(ch.tvgId && guidesMap.has(ch.tvgId)) }))
      : base;
    const en = [], other = [];
    for (const ch of tagged) { (isEnglish(ch.language) ? en : other).push(ch); }
    return [...en, ...other];
  }, [channels, hideNsfw, guidesMap]);

  // Country page language row: languages with 3+ channels (+ Other); hidden when
  // there's only one. Genres, channels and search follow the chosen language.
  const langOptions = useMemo(
    () => (countryFilter && langMap ? languageOptions(sortedChannels, langMap) : []),
    [countryFilter, langMap, sortedChannels],
  );
  const activeLang = langOptions.includes(selectedLang) ? selectedLang : "";
  const pickLang = useCallback((l) => {
    setSelectedLang(l);
    sessionLang[ccKey(countryFilter)] = l;
  }, [countryFilter]);
  // OK / Down on the language row: language settled → into the genres.
  const confirmLang = useCallback(() => {
    sessionChosen[ccKey(countryFilter)] = true;
    navZoneRef.current = "sidebar";
    (sidebarRef.current?.querySelector(".live-tv-group-btn.active") || sidebarRef.current?.querySelector(".live-tv-group-btn"))?.focus();
  }, [countryFilter]);
  const langChannels = useMemo(
    () => (activeLang ? sortedChannels.filter((c) => channelInLanguage(c, langMap, activeLang, langOptions)) : sortedChannels),
    [sortedChannels, langMap, activeLang, langOptions],
  );

  // One entry per real genre (split "Animation;Kids" etc.), most-watched first.
  const genresOf = useMemo(() => {
    const m = new Map();
    for (const c of langChannels) m.set(c, channelGenres(c.group));
    return m;
  }, [langChannels]);
  const groups = useMemo(
    () => orderGenres([...genresOf.values()].flat()),
    [genresOf],
  );

  useEffect(() => {
    if (groups.length === 0) return;
    if (!selectedGroup || !groups.includes(selectedGroup)) setSelectedGroup(groups[0]);
  }, [groups]); // eslint-disable-line react-hooks/exhaustive-deps

  // Where the cursor starts — once per visit (the genre count also changes when a
  // language is picked, which must not pull the cursor off the language row):
  //  - country page with several languages, none picked yet this session → [All]
  //  - otherwise → the first genre (the language list loads a moment later; the
  //    cursor moves up to it then, unless the viewer has already moved on)
  const startFocusDone = useRef(false);
  const langFocusDone = useRef(false);
  useEffect(() => { startFocusDone.current = false; langFocusDone.current = false; }, [countryFilter]);
  useEffect(() => {
    if (startFocusDone.current || groups.length === 0) return;
    startFocusDone.current = true;
    sidebarRef.current?.querySelector(".live-tv-group-btn")?.focus();
  }, [groups.length]);
  useEffect(() => {
    if (langFocusDone.current || langOptions.length === 0 || sessionChosen[ccKey(countryFilter)]) return;
    langFocusDone.current = true;
    const a = document.activeElement;
    const untouched = !a || a === document.body || a === sidebarRef.current?.querySelector(".live-tv-group-btn");
    if (!untouched) return;
    navZoneRef.current = "lang";
    (langRowRef.current?.querySelector(".live-lang-btn.active") || langRowRef.current?.querySelector(".live-lang-btn"))?.focus();
  }, [langOptions.length, countryFilter]);

  const groupChannels = useMemo(
    () => (selectedGroup ? langChannels.filter((c) => genresOf.get(c)?.includes(selectedGroup)).slice(0, 200) : []),
    [langChannels, selectedGroup, genresOf],
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    return langChannels.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 100);
  }, [langChannels, searchQuery]);

  const displayChannels = searchResults !== null ? searchResults : groupChannels;
  useEffect(() => { lastChannelIdxRef.current = 0; }, [searchQuery]);

  const getPanelFocusables = useCallback(() => {
    if (!panelRef.current) return [];
    // Channel cards only — the language row (above the grid) is its own zone.
    return Array.from(panelRef.current.querySelectorAll(".channel-card"))
      .filter((el) => el.offsetParent !== null);
  }, []);

  const getGridNav = useCallback((focusables, ci, direction) => {
    if (!focusables.length) return null;
    if (ci < 0) return direction === "up" || direction === "left" ? "sidebar" : null;
    const firstTop = focusables[0].offsetTop;
    let cols = 0;
    for (const el of focusables) {
      if (Math.abs(el.offsetTop - firstTop) <= 2) cols++; else break;
    }
    if (cols < 1) cols = 1;
    if (direction === "right") return focusables[ci + 1] || null;
    if (direction === "left")  return ci % cols === 0 ? "sidebar" : focusables[ci - 1] || null;
    if (direction === "down")  return focusables[ci + cols] || null;
    if (direction === "up") {
      const prev = ci - cols;
      return prev < 0 ? "search" : focusables[prev] || null;
    }
    return null;
  }, []);

  useEffect(() => {
    const handler = (e) => {
      if (window.__livePlayerActive) return;
      // Focus is in the app's side menu: that's tvNav's job, not this page's.
      if (document.activeElement?.closest?.(".tv-navbar")) return;

      // Language row (top of a multi-language country page): Left/Right pick a
      // language, OK / Down settle it and go to the genres. Left from the first
      // one is left to tvNav (opens the app's side menu), like the genre list.
      const langBtns = langRowRef.current ? Array.from(langRowRef.current.querySelectorAll(".live-lang-btn")) : [];
      const li = langBtns.indexOf(document.activeElement);
      if (li >= 0) {
        if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); langBtns[li + 1]?.focus(); }
        else if (e.key === "ArrowLeft" && li > 0) { e.preventDefault(); e.stopPropagation(); langBtns[li - 1].focus(); }
        else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); confirmLang(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      const zone = navZoneRef.current;

      if (zone === "sidebar") {
        const btns = sidebarRef.current
          ? Array.from(sidebarRef.current.querySelectorAll(".live-tv-group-btn"))
          : [];
        if (!btns.length) return;
        const ci = btns.indexOf(document.activeElement);
        if (e.key === "ArrowDown") {
          e.preventDefault(); e.stopPropagation();
          const next = ci < 0 ? 0 : ci + 1 < btns.length ? ci + 1 : 0;
          btns[next].focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault(); e.stopPropagation();
          if (ci > 0) btns[ci - 1].focus();
          else if (langBtns.length) {
            navZoneRef.current = "lang";
            (langRowRef.current.querySelector(".live-lang-btn.active") || langBtns[0]).focus();
          }
        } else if (e.key === "ArrowRight") {
          e.preventDefault(); e.stopPropagation();
          navZoneRef.current = "panel";
          getPanelFocusables()[0]?.focus();
        }
        return;
      }

      // panel zone
      if (document.activeElement === searchInputRef.current) {
        if (e.key === "ArrowDown") {
          e.preventDefault(); e.stopPropagation();
          getPanelFocusables()[0]?.focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault(); e.stopPropagation();
          navZoneRef.current = "sidebar";
          sidebarRef.current?.querySelector(".live-tv-group-btn")?.focus();
        }
        return;
      }

      const focusables = getPanelFocusables();
      const ci = focusables.indexOf(document.activeElement);
      if (ci < 0 && !["ArrowLeft","ArrowUp","ArrowDown","ArrowRight"].includes(e.key)) return;

      const goSidebar = () => {
        navZoneRef.current = "sidebar";
        sidebarRef.current?.querySelector(".live-tv-group-btn.active")?.focus();
      };

      if (e.key === "ArrowRight") {
        e.preventDefault(); e.stopPropagation();
        const t = getGridNav(focusables, ci, "right");
        if (t) t.focus();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault(); e.stopPropagation();
        const t = getGridNav(focusables, ci, "left");
        if (t === "sidebar") goSidebar(); else if (t) t.focus();
      } else if (e.key === "ArrowDown") {
        e.preventDefault(); e.stopPropagation();
        const t = getGridNav(focusables, ci, "down");
        if (t) t.focus();
      } else if (e.key === "ArrowUp") {
        e.preventDefault(); e.stopPropagation();
        const t = getGridNav(focusables, ci, "up");
        if (t === "search") searchInputRef.current?.focus();
        else if (t) t.focus();
      }
    };

    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [getPanelFocusables, getGridNav, confirmLang]);

  if (activeChannel) {
    return (
      <LivePlayer
        channel={activeChannel}
        channels={displayChannels}
        onClose={() => {
          setActiveChannel(null);
          setTimeout(() => {
            navZoneRef.current = "panel";
            const cards = panelRef.current?.querySelectorAll(".channel-card");
            const target = cards?.[lastChannelIdxRef.current] || cards?.[0];
            target?.focus();
          }, 50);
        }}
      />
    );
  }

  return (
    <div className="live-tv-layout">
      {/* Country page with 2+ languages: page-level language choice, on top.
          Picked with Left/Right; OK / Down settle it and go to the genres. */}
      {langOptions.length > 0 && (
        <div className="live-lang-row" ref={langRowRef} role="tablist" aria-label="Channel language">
          <span className="live-lang-label">Language</span>
          {["", ...langOptions].map((l) => (
            <button
              key={l || "all"}
              className={`live-lang-btn${activeLang === l ? " active" : ""}`}
              role="tab"
              aria-selected={activeLang === l}
              tabIndex={0}
              onFocus={() => { navZoneRef.current = "lang"; pickLang(l); }}
              onClick={() => { pickLang(l); confirmLang(); }}
            >{l || "All"}</button>
          ))}
        </div>
      )}
      <div className="live-tv-main">
        <div
          className="live-tv-sidebar"
          ref={sidebarRef}
          onFocus={() => { navZoneRef.current = "sidebar"; }}
        >
          <div className="live-tv-sidebar-title">Genre</div>
          {loading && <div className="live-tv-status">Loading channels…</div>}
          {error   && <div className="live-tv-status error">{error}</div>}
          {groups.map((group) => (
            <button
              key={group}
              className={`live-tv-group-btn${selectedGroup === group ? " active" : ""}`}
              tabIndex={0}
              onFocus={() => setSelectedGroup(group)}
              onClick={() => setSelectedGroup(group)}
            >{group}</button>
          ))}
        </div>

        <div className="live-tv-panel" ref={panelRef}>
          <div className="live-tv-search-bar">
            <div className="search-input-wrap">
              <SearchIcon size={18} style={{ position:"absolute",left:"0.9rem",top:"50%",transform:"translateY(-50%)",color:"var(--text-dim)",pointerEvents:"none" }} />
              <input
                ref={searchInputRef}
                className="search-input"
                style={{ paddingLeft:"2.6rem" }}
                placeholder="Search channels…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => { navZoneRef.current = "panel"; }}
              />
            </div>
          </div>

          {(selectedGroup || searchResults !== null) && (
            <>
              <div className="section-title">
                {searchResults !== null
                  ? `${searchResults.length} channel${searchResults.length !== 1 ? "s" : ""} found`
                  : selectedGroup}
              </div>
              {displayChannels.length === 0 ? (
                <div className="live-tv-status">
                  {searchResults !== null ? `No channels match "${searchQuery}".` : "No channels for this genre."}
                </div>
              ) : (
                <div className="live-channel-grid">
                  {displayChannels.map((ch, i) => (
                    <button
                      key={`${ch.tvgId || ch.name}_${i}`}
                      className="channel-card"
                      tabIndex={0}
                      onClick={() => { lastChannelIdxRef.current = i; setActiveChannel(ch); }}
                    >
                      <div className="channel-card-logo-wrap">
                        {ch.logo
                          ? <img src={ch.logo} alt={ch.name} className="channel-logo" onError={(e) => { e.target.style.display="none"; }} />
                          : <div className="channel-logo-placeholder">📺</div>}
                      </div>
                      <div className="channel-name">{ch.name}</div>
                      <div className="channel-live-badge">
                        {ch.hasEpg && <span className="channel-epg-badge">📅</span>}
                        ● LIVE
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
