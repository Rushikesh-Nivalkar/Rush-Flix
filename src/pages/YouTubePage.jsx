import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { QRCodeSVG } from "qrcode.react";
import { SearchIcon } from "../components/Icons";
import {
  youtubeAvailable, ytHome, ytTrending, ytSearch, ytPlay, ytPlayShorts, formatDuration,
  ytSubscriptions, ytHistory, ytLibrary, ytAccount, ytSelectAccount, ytSignOut, ytSignIn,
  ytSection, ytChannel,
} from "../youtube-core/youtube";

// YouTube page (Android app). Guests: Home, the topic sections and search.
// Signed in (TV code, kept on this device only) adds Subscriptions, Channels,
// Library (Watch Later, Liked, playlists) and History. A video opens the
// full-screen ad-free player; a channel opens its own page (Back returns).
const TABS = [
  { id: "home", label: "Home", load: ytHome },
  { id: "subs", label: "Subscriptions", signed: true, load: ytSubscriptions, empty: "No new videos from your subscriptions." },
  { id: "channels", label: "Channels", signed: true, load: () => ytSection("channels"), empty: "You're not subscribed to any channels yet." },
  { id: "library", label: "Library", signed: true, load: ytLibrary, empty: "No playlists yet." },
  { id: "history", label: "History", signed: true, load: ytHistory, empty: "Nothing watched yet." },
  { id: "shorts", label: "Shorts", explore: true, load: () => ytSection("shorts") },
  { id: "music", label: "Music", explore: true, load: () => ytSection("music") },
  { id: "gaming", label: "Gaming", explore: true, load: () => ytSection("gaming") },
  { id: "news", label: "News", explore: true, load: () => ytSection("news") },
  { id: "sports", label: "Sports", explore: true, load: () => ytSection("sports") },
  { id: "live", label: "Live", explore: true, load: () => ytSection("live") },
  { id: "kids", label: "Kids", explore: true, load: () => ytSection("kids") },
];

// Panels sit on the screen itself (not inside the scrolling, animated page —
// there a fixed box ended up far down the page, out of sight). data-nav-trap
// keeps the remote inside the panel.
function Panel({ label, children }) {
  return createPortal(
    <div className="yt-panel" role="dialog" aria-modal="true" aria-label={label} data-nav-trap>
      {children}
    </div>,
    document.body,
  );
}

// Back / Escape closes an open panel (same pattern as ResumeDialog).
function useBackToClose(onClose) {
  useEffect(() => {
    window.__dialogClose = onClose;
    const handler = (e) => {
      if (e.key !== "Escape" && e.key !== "Backspace" && e.key !== "GoBack") return;
      // Backspace while typing deletes a letter — it isn't Back.
      if (e.key === "Backspace" && /^(INPUT|TEXTAREA)$/.test(e.target?.tagName || "")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => {
      if (window.__dialogClose === onClose) window.__dialogClose = null;
      window.removeEventListener("keydown", handler, true);
    };
  }, [onClose]);
}

// On a channel page, Back returns to the tab it was opened from.
function BackTo({ onBack }) {
  useBackToClose(onBack);
  return null;
}

function SignInPanel({ onDone, onClose }) {
  const [state, setState] = useState({ type: "wait" });
  const closeRef = useRef(null);
  useBackToClose(onClose);

  useEffect(() => {
    const cancel = ytSignIn((e) => {
      if (e.type === "signed") onDone();
      else setState(e);
    });
    return cancel;
  }, [onDone]);

  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);

  return (
    <Panel label="Sign in to YouTube">
      <div className="yt-panel-box yt-signin">
        <h2 className="yt-panel-title">Sign in to YouTube</h2>
        {state.type === "wait" && <p className="yt-note">Getting a sign-in code…</p>}
        {state.type === "error" && <p className="yt-note yt-note--error">{state.message}</p>}
        {state.type === "code" && (
          <div className="yt-signin-body">
            <div className="yt-signin-qr"><QRCodeSVG value={state.qr} size={176} bgColor="#ffffff" fgColor="#000000" includeMargin /></div>
            <div className="yt-signin-steps">
              <p>Scan the code with your phone, or go to</p>
              <p className="yt-signin-url">yt.be/activate</p>
              <p>and enter</p>
              <p className="yt-signin-code">{state.code}</p>
              <p className="yt-signin-small">This screen moves on by itself once you've signed in. Your sign-in stays on this device.</p>
            </div>
          </div>
        )}
        <div className="yt-panel-actions">
          <button ref={closeRef} className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={onClose}>Cancel</button>
        </div>
      </div>
    </Panel>
  );
}

function AccountPanel({ account, onPick, onSignOut, onClose, picking }) {
  const firstRef = useRef(null);
  useBackToClose(onClose);
  useEffect(() => { firstRef.current?.focus({ preventScroll: true }); }, []);
  const many = account.accounts.length > 1;
  return (
    <Panel label="YouTube account">
      <div className="yt-panel-box">
        <h2 className="yt-panel-title">{picking && many ? "Which channel?" : "YouTube account"}</h2>
        <div className="yt-accounts">
          {account.accounts.map((a, i) => (
            <button key={a.id} ref={i === 0 ? firstRef : null}
              className={`yt-account tv-focusable${a.selected ? " yt-account--on" : ""}`} tabIndex={0}
              onClick={() => onPick(a)}>
              {a.avatar ? <img src={a.avatar} alt="" /> : <span className="yt-avatar-blank">{(a.name || "?")[0]}</span>}
              <span className="yt-account-text">
                <span className="yt-account-name">{a.name || "YouTube account"}</span>
                {a.email ? <span className="yt-account-email">{a.email}</span> : null}
              </span>
              {a.selected ? <span className="yt-account-tick">✓</span> : null}
            </button>
          ))}
        </div>
        <div className="yt-panel-actions">
          {!picking && <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={onSignOut}>Sign out</button>}
          <button className="tv-btn tv-btn-ghost tv-focusable" tabIndex={0} onClick={onClose}>{picking ? "Continue" : "Close"}</button>
        </div>
      </div>
    </Panel>
  );
}

export default function YouTubePage() {
  const [rows, setRows] = useState(null); // null = loading
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState("");
  const [tab, setTab] = useState("home");
  const [account, setAccount] = useState({ signed: false, accounts: [] });
  const [panel, setPanel] = useState(null); // null | "signin" | "account" | "pick"
  const [channel, setChannel] = useState(null); // open channel page: { id, title }
  const firstFocused = useRef(false);
  const loadSeq = useRef(0);

  // A Short opens with the rest of its row queued (Up / Down in the player).
  const playFromRow = (row, v) => {
    const isShorts = (tab === "shorts" && !searched && !channel) || /shorts/i.test(row.title || "");
    if (!isShorts) { ytPlay(v); return; }
    const videos = row.items.filter((x) => x.kind !== "channel" && x.videoId);
    ytPlayShorts(videos, Math.max(0, videos.indexOf(v)));
  };

  const load = useCallback((fn, label = "", emptyFallback = !label) => {
    const n = ++loadSeq.current;
    setRows(null);
    setError(null);
    fn()
      .then(async (r) => {
        // Not signed in, YouTube's Home can be empty — fall back to the topic feeds.
        if (emptyFallback && (!r || !r.length)) r = await ytTrending().catch(() => []);
        if (n !== loadSeq.current) return;
        setRows(r || []);
        setSearched(label);
      })
      .catch((e) => { if (n === loadSeq.current) { setError(e.message); setRows([]); } });
  }, []);

  const openTab = useCallback((id) => {
    const t = TABS.find((x) => x.id === id) || TABS[0];
    setTab(t.id);
    setChannel(null);
    setQuery("");
    load(t.load, "", t.id === "home");
  }, [load]);

  const openChannel = (c) => {
    setChannel({ id: c.channelId, title: c.title });
    setQuery("");
    load(() => ytChannel(c.channelId), "", false);
    setTimeout(() => document.querySelector(".tv-main")?.scrollTo({ top: 0 }), 0);
  };

  const refreshAccount = useCallback(() => ytAccount().then((a) => { setAccount(a); return a; }).catch(() => account), [account]);

  useEffect(() => {
    if (!youtubeAvailable()) return;
    ytAccount().then(setAccount).catch(() => {});
    load(ytHome);
  }, [load]);

  // Cursor on the first video once Home has loaded (not after a search: stay in the box).
  useEffect(() => {
    if (firstFocused.current || !rows?.length || searched) return;
    firstFocused.current = true;
    setTimeout(() => document.querySelector(".yt-card")?.focus({ preventScroll: true }), 60);
  }, [rows, searched]);

  const onSignedIn = useCallback(() => {
    ytAccount().then((a) => {
      setAccount(a);
      setPanel(a.accounts.length > 1 ? "pick" : null);
      openTab("home");
    }).catch(() => { setPanel(null); openTab("home"); });
  }, [openTab]);

  const pickAccount = (a) => {
    ytSelectAccount(a.id).finally(() => {
      refreshAccount();
      setPanel(null);
      openTab(tab);
    });
  };

  const signOut = () => {
    ytSignOut().finally(() => {
      ytAccount().then(setAccount).catch(() => setAccount({ signed: false, accounts: [] }));
      setPanel(null);
      openTab("home");
    });
  };

  if (!youtubeAvailable()) {
    return (
      <div className="yt-page">
        <h2 className="section-title">YouTube</h2>
        <p className="yt-note">YouTube works in the Rush Flix Android app — Google TV, Android TV, Fire TV, Shield and phones.</p>
      </div>
    );
  }

  const submit = () => { const q = query.trim(); if (q) load(() => ytSearch(q), q); };
  const me = account.accounts.find((a) => a.selected) || account.accounts[0];
  const current = TABS.find((t) => t.id === tab) || TABS[0];
  const emptyText = searched ? `Nothing found for "${searched}".` : current.empty || "Nothing to show right now.";

  return (
    <div className="yt-page fade-in">
      <div className="yt-top">
        <div className="yt-search">
          <SearchIcon />
          <input
            className="search-input yt-search-input"
            placeholder="Search YouTube"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
          />
        </div>
        {account.signed ? (
          <button className="yt-me tv-focusable" tabIndex={0} onClick={() => setPanel("account")} title="YouTube account">
            {me?.avatar ? <img src={me.avatar} alt="" /> : <span className="yt-avatar-blank">{(me?.name || "?")[0]}</span>}
            <span className="yt-me-name">{me?.name || "Account"}</span>
          </button>
        ) : (
          <button className="tv-btn tv-btn-primary tv-focusable yt-signin-btn" tabIndex={0} onClick={() => setPanel("signin")}>Sign in</button>
        )}
      </div>

      <div className="yt-tabbar">
        {[TABS.filter((t) => !t.explore && (!t.signed || account.signed)), TABS.filter((t) => t.explore)].map((group, gi) => (
          <div className="top-tabs yt-tabs" role="tablist" key={gi}>
            {group.map((t) => {
              const on = !searched && !channel && tab === t.id;
              return (
                <button key={t.id} role="tab" tabIndex={0} aria-selected={on}
                  className={`top-tab${on ? " top-tab--active" : ""}`}
                  onClick={() => openTab(t.id)}>{t.label}</button>
              );
            })}
          </div>
        ))}
      </div>

      {channel && <h2 className="yt-channel-name">{channel.title}</h2>}
      {channel && !panel && <BackTo onBack={() => openTab(tab)} />}

      {rows === null && <div className="yt-note">Loading YouTube…</div>}
      {error && <div className="yt-note yt-note--error">{error}</div>}
      {rows && !error && rows.length === 0 && <div className="yt-note">{emptyText}</div>}

      {rows?.map((row, ri) => (
        <div className="section" key={`${row.title}_${ri}`}>
          <div className="section-title">{searched && ri === 0 ? `Results for "${searched}"` : row.title || current.label}</div>
          <div className="cards-row">
            {row.items.map((v, vi) => v.kind === "channel" ? (
              <button key={`${v.channelId}_${vi}`} className="yt-card yt-card--channel tv-focusable" tabIndex={0}
                onClick={() => openChannel(v)} title={v.title}>
                <span className="yt-thumb">{v.thumb ? <img src={v.thumb} alt="" loading="lazy" /> : null}</span>
                <span className="yt-title">{v.title}</span>
                {v.author ? <span className="yt-author">{v.author}</span> : null}
              </button>
            ) : (
              <button
                key={`${v.videoId}_${vi}`}
                className="yt-card tv-focusable"
                tabIndex={0}
                onClick={() => playFromRow(row, v)}
                title={v.title}
              >
                <span className="yt-thumb">
                  {v.thumb ? <img src={v.thumb} alt="" loading="lazy" /> : null}
                  {v.live ? <span className="yt-badge yt-badge--live">LIVE</span>
                    : formatDuration(v.durationMs) ? <span className="yt-badge">{formatDuration(v.durationMs)}</span> : null}
                  {v.percent > 0 && !v.live ? <span className="yt-progress"><span style={{ width: `${Math.min(100, v.percent)}%` }} /></span> : null}
                </span>
                <span className="yt-title">{v.title}</span>
                <span className="yt-author">{v.author}</span>
              </button>
            ))}
          </div>
        </div>
      ))}

      {panel === "signin" && <SignInPanel onDone={onSignedIn} onClose={() => setPanel(null)} />}
      {(panel === "account" || panel === "pick") && account.accounts.length > 0 && (
        <AccountPanel account={account} picking={panel === "pick"} onPick={pickAccount} onSignOut={signOut} onClose={() => setPanel(null)} />
      )}
    </div>
  );
}
