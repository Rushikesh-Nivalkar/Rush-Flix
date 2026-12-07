import { useState, useEffect, useRef, useCallback } from "react";
import {
  storage,
  STORAGE_KEYS,
  getCurrentPStore,
} from "../utils/storage";
import {
  deviceKind, todayStamp, saveJsonFile, readJsonFile, fetchJsonFromUrl,
  makeBackup, restoreBackupData, normalizeWatchlist,
} from "../utils/dataTransfer";
import { RATING_COUNTRIES } from "../utils/ageRating";
import { WarningIcon } from "../components/Icons";
import UpdateDialog from "../components/UpdateDialog";
import { checkForUpdates, APP_VERSION } from "../utils/updateChecker";
import {
  HOME_ROWS,
  loadHomeLayout,
} from "../utils/homeLayout";
import FeedbackSection from "../components/FeedbackSection";
const COUNTRIES_API = "https://iptv-org.github.io/api/countries.json";

// ── Custom Select ─────────────────────────────────────────────────────────────
function SettingsSelect({ value, onChange, options, style }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selectedOption = options.find((o) => String(o.value) === String(value));
  const selectedLabel = selectedOption?.label ?? value;
  const selectedImage = selectedOption?.image ?? null;

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    if (!open) return;
    const el = ref.current;
    if (!el) return;
    const handler = (e) => {
      if (!el.contains(e.relatedTarget)) setOpen(false);
    };
    el.addEventListener("focusout", handler);
    return () => el.removeEventListener("focusout", handler);
  }, [open]);

  return (
    <div
      ref={ref}
      style={{ position: "relative", display: "inline-block", ...style }}
    >
      {/* Trigger button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 28,
          padding: "9px 14px",
          background: open ? "var(--surface3)" : "var(--surface2)",
          border: `1px solid ${open ? "var(--red)" : "var(--border)"}`,
          boxShadow: open ? "0 0 0 3px rgba(229,9,20,0.12)" : "none",
          borderRadius: 8,
          color: "var(--text)",
          fontFamily: "var(--font-body)",
          fontSize: 14,
          cursor: "pointer",
          whiteSpace: "nowrap",
          minWidth: 0,
          transition: "border-color 0.15s, background 0.15s, box-shadow 0.15s",
        }}
        onMouseEnter={(e) => {
          if (!open) e.currentTarget.style.background = "var(--surface3)";
        }}
        onMouseLeave={(e) => {
          if (!open) e.currentTarget.style.background = "var(--surface2)";
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden", textOverflow: "ellipsis" }}>
          {selectedImage && (
            <img src={selectedImage} alt="" width={20} height={15}
              style={{ flexShrink: 0, borderRadius: 2, display: "block" }} />
          )}
          {selectedLabel}
        </span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--text3)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{
            flexShrink: 0,
            transform: open ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.2s",
          }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            left: 0,
            zIndex: 999,
            background: "var(--surface3)",
            border: "1px solid var(--border)",
            borderRadius: 10,
            boxShadow: "0 12px 40px rgba(0,0,0,0.55)",
            minWidth: "100%",
            maxHeight: 280,
            overflowY: "auto",
            padding: "4px",
          }}
        >
          {options.map((o) => {
            const active = String(o.value) === String(value);
            return (
              <div
                key={o.value}
                tabIndex={0}
                onMouseDown={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange(o.value);
                    setOpen(false);
                    ref.current?.querySelector("button")?.focus();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    ref.current?.querySelector("button")?.focus();
                  }
                }}
                style={{
                  padding: "8px 12px",
                  fontSize: 14,
                  borderRadius: 7,
                  cursor: "pointer",
                  color: active ? "var(--red)" : "var(--text)",
                  background: active ? "rgba(229,9,20,0.10)" : "transparent",
                  fontWeight: active ? 600 : 400,
                  transition: "background 0.1s, color 0.1s",
                  whiteSpace: "nowrap",
                }}
                onMouseEnter={(e) => {
                  if (!active)
                    e.currentTarget.style.background = "rgba(255,255,255,0.06)";
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.background = "transparent";
                }}
              >
                {o.image && (
                  <img src={o.image} alt="" width={20} height={15}
                    style={{ flexShrink: 0, borderRadius: 2, display: "inline-block", verticalAlign: "middle", marginRight: 8 }} />
                )}
                {o.label}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Age limit options: null = none, or specific ages
const AGE_LIMIT_OPTIONS = [
  { value: "", label: "No restriction" },
  { value: "0", label: "0 — All audiences (G / FSK 0)" },
  { value: "7", label: "7 — Family friendly (PG / FSK 6)" },
  { value: "12", label: "12 — Teens and up" },
  { value: "13", label: "13 — PG-13 and equivalent" },
  { value: "15", label: "15 — Older teens" },
  { value: "16", label: "16 — FSK 16 and equivalent" },
  { value: "17", label: "17 — R / 17+ and equivalent" },
  { value: "18", label: "18 — Adults only (NC-17 / FSK 18)" },
];

// ── Confirmation Dialog ───────────────────────────────────────────────────────
function ResetConfirmDialog({ onConfirm, onCancel }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: 12,
          padding: "36px 40px",
          maxWidth: 460,
          width: "90%",
          boxShadow: "0 24px 64px rgba(0,0,0,0.6)",
        }}
      >
        {/* Warning icon */}
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            background: "rgba(229,9,20,0.12)",
            border: "1px solid rgba(229,9,20,0.3)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 20,
          }}
        >
          <WarningIcon size={24} />
        </div>

        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 26,
            letterSpacing: 1,
            marginBottom: 10,
          }}
        >
          RESET RUSH FLIX?
        </div>
        <div
          style={{
            fontSize: 13,
            color: "var(--text2)",
            lineHeight: 1.7,
            marginBottom: 28,
          }}
        >
          This will permanently delete all your settings, watch history, saved
          titles, progress data, and cached data. Your downloaded video files
          will{" "}
          <span style={{ color: "var(--text)", fontWeight: 600 }}>not</span> be
          deleted.
          <br />
          <br />
          <span style={{ color: "var(--red)" }}>
            This action cannot be undone.
          </span>
        </div>

        <div style={{ display: "flex", gap: 12 }}>
          <button
            className="btn btn-ghost"
            style={{ flex: 1 }}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            className="btn"
            style={{
              flex: 1,
              background: "var(--red)",
              color: "#fff",
              border: "none",
              fontWeight: 600,
            }}
            onClick={onConfirm}
          >
            Yes, Reset Everything
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Toggle Switch ─────────────────────────────────────────────────────────────
function Toggle({ value, onChange, title }) {
  return (
    <button
      onClick={() => onChange(!value)}
      title={title}
      style={{
        background: value ? "var(--red)" : "var(--surface2)",
        border: "1px solid " + (value ? "var(--red)" : "var(--border)"),
        borderRadius: 20,
        width: 40,
        height: 22,
        cursor: "pointer",
        position: "relative",
        flexShrink: 0,
        transition: "background 0.2s, border-color 0.2s",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: value ? 20 : 2,
          width: 16,
          height: 16,
          background: "#fff",
          borderRadius: "50%",
          transition: "left 0.2s",
          boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
        }}
      />
    </button>
  );
}

// ── Version & Update Section ──────────────────────────────────────────────────
// ── Version Section ───────────────────────────────────────────────────────────
function VersionSection() {
  const [checking, setChecking] = useState(false);
  // result: null | { hasUpdate, latest, apkUrl, releaseNotes } | { error: string }
  const [result, setResult] = useState(() => {
    try {
      const raw = localStorage.getItem("rushflix_pendingUpdate");
      if (!raw) return null;
      const info = JSON.parse(raw);
      return { hasUpdate: true, ...info };
    } catch { return null; }
  });
  const [showDialog, setShowDialog] = useState(false);

  const runCheck = async () => {
    setChecking(true);
    setResult(null);
    try {
      const r = await checkForUpdates();
      setResult(r);
      if (r.hasUpdate) {
        localStorage.setItem("rushflix_pendingUpdate", JSON.stringify({
          latest: r.latest,
          apkUrl: r.apkUrl,
          ipkUrl: r.ipkUrl,
          releaseNotes: r.releaseNotes,
        }));
        setShowDialog(true);
      } else {
        localStorage.removeItem("rushflix_pendingUpdate");
      }
    } catch (e) {
      setResult({ error: e.message || "Could not reach GitHub." });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">App Version</div>

      {showDialog && result?.hasUpdate && (
        <UpdateDialog
          latestVersion={result.latest}
          apkUrl={result.apkUrl}
          ipkUrl={result.ipkUrl}
          releaseNotes={result.releaseNotes}
          onDismiss={() => setShowDialog(false)}
        />
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 13, color: "var(--text3)" }}>Current version</span>
          <code style={{
            fontSize: 14, fontWeight: 700, color: "var(--text)",
            background: "var(--surface2)", border: "1px solid var(--border)",
            borderRadius: 6, padding: "4px 12px",
          }}>
            v{APP_VERSION}
          </code>
        </div>

        <button
          className="btn btn-ghost tv-focusable"
          disabled={checking}
          onClick={runCheck}
          style={{ opacity: checking ? 0.6 : 1 }}
        >
          {checking ? "Checking…" : "Check for Updates"}
        </button>

        {result && !result.error && !result.hasUpdate && (
          <span style={{ fontSize: 13, color: "#48c774", fontWeight: 500 }}>
            ✓ You&apos;re up to date
          </span>
        )}

        {result?.error && (
          <span style={{ fontSize: 13, color: "var(--red)" }}>
            ✕ {result.error}
          </span>
        )}

        {result?.hasUpdate && !showDialog && (
          <button
            className="btn btn-primary tv-focusable"
            onClick={() => setShowDialog(true)}
          >
            View Update ({result.latest})
          </button>
        )}
      </div>
    </div>
  );
}

// ── Home Layout Section ───────────────────────────────────────────────────────
function HomeLayoutSection() {
  const [order, setOrder] = useState(() => {
    const { order: o } = loadHomeLayout();
    return o;
  });
  const [visible, setVisible] = useState(() => {
    const { visible: v } = loadHomeLayout();
    return v;
  });
  const [saved, setSaved] = useState(false);
  const dragItem = useRef(null);
  const dragOver = useRef(null);

  const handleDragStart = (idx) => {
    dragItem.current = idx;
  };
  const handleDragEnter = (idx) => {
    dragOver.current = idx;
  };
  const handleDragEnd = () => {
    const newOrder = [...order];
    const dragged = newOrder.splice(dragItem.current, 1)[0];
    newOrder.splice(dragOver.current, 0, dragged);
    dragItem.current = null;
    dragOver.current = null;
    setOrder(newOrder);
  };

  const toggleVisible = (id) => {
    setVisible((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSave = () => {
    storage.set(STORAGE_KEYS.HOME_ROW_ORDER, order);
    storage.set(STORAGE_KEYS.HOME_ROW_VISIBLE, visible);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const rowLabels = Object.fromEntries(HOME_ROWS.map((r) => [r.id, r.label]));

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">Home Page Layout</div>
      <div
        style={{
          fontSize: 13,
          color: "var(--text3)",
          marginBottom: 16,
          lineHeight: 1.6,
        }}
      >
        Choose which rows appear on the Home page and drag to reorder them. The
        hero banner is always shown at the top.
      </div>


      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          maxWidth: 480,
        }}
      >
        {order.map((id, idx) => (
          <div
            key={id}
            draggable
            onDragStart={() => handleDragStart(idx)}
            onDragEnter={() => handleDragEnter(idx)}
            onDragEnd={handleDragEnd}
            onDragOver={(e) => e.preventDefault()}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 8,
              padding: "10px 14px",
              cursor: "grab",
              opacity: visible[id] ? 1 : 0.45,
              transition: "opacity 0.2s",
              userSelect: "none",
            }}
          >
            {/* Drag handle */}
            <span
              style={{
                color: "var(--text3)",
                fontSize: 16,
                lineHeight: 1,
                flexShrink: 0,
              }}
            >
              ⠿
            </span>

            {/* Label */}
            <span
              style={{
                flex: 1,
                fontSize: 14,
                fontWeight: 500,
                color: "var(--text)",
              }}
            >
              {rowLabels[id] || id}
            </span>

            {/* Toggle */}
            <Toggle
              value={visible[id]}
              onChange={() => toggleVisible(id)}
              title={visible[id] ? "Hide row" : "Show row"}
            />
          </div>
        ))}
      </div>

      <div
        style={{
          marginTop: 16,
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <button className="btn btn-primary" onClick={handleSave}>
          Save Layout
        </button>
        {saved && (
          <span style={{ fontSize: 13, color: "#48c774" }}>✓ Saved</span>
        )}
      </div>
    </div>
  );
}

// ── Backup files: Export / Import (phone, browser) or Restore from URL (TV) ──
// Phones save to Downloads and import with the file picker. TVs can't save or
// pick files, so they restore from an address (e.g. the file on a NAS web share).
const DEVICE_KIND = deviceKind();

function TransferControls({ fileName, makeFile, applyFile, exportLabel, importLabel, children }) {
  const [status, setStatus] = useState(null); // { ok, msg }
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const show = (ok, msg, ms = 6000) => {
    setStatus({ ok, msg });
    if (ms) setTimeout(() => setStatus(null), ms);
  };
  const apply = (obj) => {
    const msg = applyFile(obj);
    show(true, msg, 0);
  };

  const handleExport = async () => {
    try {
      const where = await saveJsonFile(`${fileName}-${todayStamp()}.json`, makeFile());
      show(true, `✓ Saved to ${where}`);
    } catch (e) {
      show(false, "✕ " + (e.message || "Could not save the file."));
    }
  };
  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { apply(await readJsonFile(file)); } catch (err) { show(false, "✕ " + err.message); }
  };
  const handleUrl = async () => {
    setBusy(true);
    try { apply(await fetchJsonFromUrl(url)); } catch (err) { show(false, "✕ " + err.message); }
    setBusy(false);
  };

  return (
    <>
      {DEVICE_KIND === "tv" ? (
        <>
          <div style={{ fontSize: 12, color: "var(--text3)", marginBottom: 6 }}>
            Make the file on your phone, put it somewhere this TV can reach (for example your NAS web share), then enter its address.
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              className="apikey-input"
              style={{ flex: 1, maxWidth: 480, marginBottom: 0 }}
              type="url"
              placeholder="http://192.168.1.x/rushflix-backup.json"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <button className="btn btn-primary" onClick={handleUrl} disabled={busy || !url.trim()}>
              {busy ? "Loading…" : importLabel}
            </button>
          </div>
        </>
      ) : (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn-primary" onClick={handleExport}>⬆ {exportLabel}</button>
          <label className="btn btn-ghost" style={{ cursor: "pointer" }}>
            ⬇ {importLabel}
            <input type="file" accept=".json,application/json" onChange={handleFile} style={{ display: "none" }} />
          </label>
        </div>
      )}
      {children}
      {status && (
        <div style={{ marginTop: 10, fontSize: 13, fontWeight: 500, color: status.ok ? "#48c774" : "var(--red)" }}>
          {status.msg}
        </div>
      )}
    </>
  );
}

const reloadSoon = () => setTimeout(() => window.location.reload(), 1500);

function BackupRestoreSection() {
  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">Backup &amp; Restore</div>
      <div style={{ fontSize: 13, color: "var(--text3)", marginBottom: 16, lineHeight: 1.6 }}>
        Everything on this device in one file: profiles, watchlists, watch history, progress and settings
        (not your TMDB token). Restoring replaces this device&apos;s data with the backup.
      </div>
      <TransferControls
        fileName="rushflix-backup"
        exportLabel="Export Backup"
        importLabel={DEVICE_KIND === "tv" ? "Restore" : "Import Backup"}
        makeFile={makeBackup}
        applyFile={(file) => {
          if (file?.kind && file.kind !== "backup") throw new Error("That's not a full backup file.");
          restoreBackupData(file?.data);
          reloadSoon();
          return "✓ Backup restored — reloading…";
        }}
      />
    </div>
  );
}

function WatchlistExportSection() {
  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">Watchlist</div>
      <div style={{ fontSize: 13, color: "var(--text3)", marginBottom: 16, lineHeight: 1.6 }}>
        Just this profile&apos;s watchlist. Importing replaces this profile&apos;s watchlist.
      </div>
      <TransferControls
        fileName="rushflix-watchlist"
        exportLabel="Export Watchlist"
        importLabel={DEVICE_KIND === "tv" ? "Restore" : "Import Watchlist"}
        makeFile={() => {
          // The watchlist is saved per profile (App.jsx: pStore "saved" + "savedOrder").
          const pStore = getCurrentPStore();
          return {
            app: "rush-flix", kind: "watchlist", version: 2, exportedAt: new Date().toISOString(),
            watchlist: pStore.get(STORAGE_KEYS.SAVED) || {},
            order: pStore.get(STORAGE_KEYS.SAVED_ORDER) || [],
          };
        }}
        applyFile={(file) => {
          const { saved, order } = normalizeWatchlist(file);
          const pStore = getCurrentPStore();
          pStore.set(STORAGE_KEYS.SAVED, saved);
          pStore.set(STORAGE_KEYS.SAVED_ORDER, order);
          reloadSoon();
          return `✓ Watchlist imported (${order.length}) — reloading…`;
        }}
      />
    </div>
  );
}

function PersonalMediaExportSection() {
  const [mergeMode, setMergeMode] = useState(true);
  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">Personal Media</div>
      <div style={{ fontSize: 13, color: "var(--text3)", marginBottom: 16, lineHeight: 1.6 }}>
        The titles you added yourself in Sources. Merge adds new items; replace overwrites the list.
      </div>
      <TransferControls
        fileName="rushflix-personal-media"
        exportLabel="Export Personal Media"
        importLabel={DEVICE_KIND === "tv" ? "Restore" : "Import Personal Media"}
        makeFile={() => ({
          app: "rush-flix", kind: "personalMedia", version: 1, exportedAt: new Date().toISOString(),
          personalMedia: storage.get(STORAGE_KEYS.PERSONAL_MEDIA) || [],
        })}
        applyFile={(file) => {
          if (!Array.isArray(file?.personalMedia)) throw new Error("That file isn't a Rush Flix personal media file.");
          const incoming = file.personalMedia;
          if (mergeMode) {
            const existing = storage.get(STORAGE_KEYS.PERSONAL_MEDIA) || [];
            const ids = new Set(existing.map((i) => i.id));
            storage.set(STORAGE_KEYS.PERSONAL_MEDIA, [...existing, ...incoming.filter((i) => !ids.has(i.id))]);
          } else {
            storage.set(STORAGE_KEYS.PERSONAL_MEDIA, incoming);
          }
          reloadSoon();
          return `✓ ${mergeMode ? "Merged" : "Replaced with"} ${incoming.length} item(s) — reloading…`;
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12 }}>
          <Toggle value={mergeMode} onChange={setMergeMode} />
          <span style={{ fontSize: 13, color: "var(--text3)" }}>
            {mergeMode ? "Merge on import" : "Replace on import"}
          </span>
        </div>
      </TransferControls>
    </div>
  );
}

// ── LAN Sync Section ──────────────────────────────────────────────────────────
function LanSyncSection() {
  const [enabled, setEnabled] = useState(() => localStorage.getItem("rushflix_lanSyncEnabled") === "true");
  const [url, setUrl] = useState(() => localStorage.getItem("rushflix_lanSyncUrl") || "");
  const [lastSync] = useState(() => {
    const v = localStorage.getItem("rushflix_lanSyncLast");
    return v ? Number(v) : null;
  });
  const [saved, setSavedState] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  function handleSave() {
    localStorage.setItem("rushflix_lanSyncEnabled", enabled ? "true" : "false");
    localStorage.setItem("rushflix_lanSyncUrl", url.trim());
    setSavedState(true);
    setTimeout(() => setSavedState(false), 2000);
  }

  async function handleTest() {
    if (!url.trim()) return;
    setTesting(true); setTestResult(null);
    try {
      const res = await fetch(url.trim(), { cache: "no-store", signal: AbortSignal.timeout(8000) });
      setTestResult(res.ok ? "ok" : `HTTP ${res.status}`);
    } catch (e) {
      setTestResult("unreachable");
    }
    setTesting(false);
  }

  return (
    <div style={{ marginBottom: 40 }}>
      <div className="settings-section-title">Local Network Sync</div>
      <div style={{ fontSize: 13, color: "var(--text3)", marginBottom: 16, lineHeight: 1.6 }}>
        Optionally sync watchlist, watch progress, and watched flags across devices on your home network via a shared JSON file hosted on your NAS or local server.
        Each device still works fully without sync — this is purely additive.
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <Toggle value={enabled} onChange={setEnabled} />
        <span style={{ fontSize: 14, color: enabled ? "var(--text)" : "var(--text3)" }}>
          {enabled ? "Sync enabled" : "Sync disabled"}
        </span>
      </div>
      {enabled && (
        <>
          <div style={{ fontSize: 12, color: "var(--text3)", marginBottom: 6 }}>
            Sync endpoint URL — must accept GET (pull) and PUT (push) for a JSON file.
            Example: <code>http://192.168.1.5:8080/rushflix-sync.json</code>
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            <input
              className="apikey-input"
              style={{ flex: 1, maxWidth: 480 }}
              type="url"
              placeholder="http://192.168.1.x:port/sync.json"
              value={url}
              onChange={(e) => { setUrl(e.target.value); setTestResult(null); }}
            />
            <button className="btn btn-ghost" onClick={handleTest} disabled={testing || !url.trim()}>
              {testing ? "Testing…" : "Test"}
            </button>
          </div>
          {testResult && (
            <p style={{ fontSize: 13, marginBottom: 8, color: testResult === "ok" ? "#48c774" : "var(--red)" }}>
              {testResult === "ok" ? "✓ Reachable" : `✕ ${testResult}`}
            </p>
          )}
          {lastSync && (
            <p style={{ fontSize: 12, color: "var(--text3)", marginBottom: 8 }}>
              Last synced: {new Date(lastSync).toLocaleString()}
            </p>
          )}
        </>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button className="btn btn-primary" onClick={handleSave}>Save</button>
        {saved && <span style={{ fontSize: 13, color: "#48c774" }}>✓ Saved</span>}
      </div>
    </div>
  );
}

// ── Section Group Header ──────────────────────────────────────────────────────
function SectionGroupHeader({ title, subtitle }) {
  return (
    <div style={{ marginBottom: 32, marginTop: 4 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 14,
          marginBottom: subtitle ? 6 : 0,
        }}
      >
        <div
          style={{
            fontFamily: "var(--font-display)",
            fontSize: 16,
            letterSpacing: 2,
            color: "var(--red)",
            textTransform: "uppercase",
            fontWeight: 700,
            whiteSpace: "nowrap",
          }}
        >
          {title}
        </div>
        <div
          style={{ flex: 1, height: 1, background: "rgba(229,9,20,0.18)" }}
        />
      </div>
      {subtitle && (
        <div style={{ fontSize: 12, color: "var(--text3)", lineHeight: 1.5 }}>
          {subtitle}
        </div>
      )}
    </div>
  );
}

// ── Section divider ───────────────────────────────────────────────────────────
function Divider() {
  return (
    <div style={{ height: 1, background: "var(--border)", marginBottom: 40 }} />
  );
}

// ── Live TV Settings Section ───────────────────────────────────────────────────
function LiveTvSettingsSection() {
  const [selectedCountry, setSelectedCountry] = useState(() => storage.get(STORAGE_KEYS.LIVE_TV_COUNTRY) || "");
  const [hideNsfw,        setHideNsfw]        = useState(() => !!storage.get(STORAGE_KEYS.LIVE_TV_HIDE_NSFW));
  const [countries,       setCountries]       = useState([]);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [countrySaved,    setCountrySaved]    = useState(false);

  useEffect(() => {
    fetch(COUNTRIES_API).then((r) => r.json()).catch(() => [])
      .then((c) => { setCountries(c); setLoadingCountries(false); });
  }, []);

  const handleCountrySave = () => {
    storage.set(STORAGE_KEYS.LIVE_TV_COUNTRY, selectedCountry);
    window.dispatchEvent(new CustomEvent("liveCountryChanged", { detail: selectedCountry }));
    setCountrySaved(true);
    setTimeout(() => setCountrySaved(false), 2000);
  };
  const handleCountryClear = () => {
    setSelectedCountry("");
    storage.remove(STORAGE_KEYS.LIVE_TV_COUNTRY);
    window.dispatchEvent(new CustomEvent("liveCountryChanged", { detail: "" }));
  };

  const handleNsfwToggle = (val) => {
    setHideNsfw(val);
    storage.set(STORAGE_KEYS.LIVE_TV_HIDE_NSFW, val ? 1 : 0);
  };

  const countryOptions = [
    { value: "", label: "— No country filter —" },
    ...countries.map((c) => ({ value: c.code, label: c.name, image: `https://flagcdn.com/20x15/${c.code.toLowerCase()}.png` })),
  ];

  if (loadingCountries) {
    return <div style={{ color: "var(--text3)", fontSize: 13 }}>Loading country list…</div>;
  }

  return (
    <div style={{ marginBottom: 40 }}>

      {/* ── Country Filter ────────────────────────────────────────────────── */}
      <div className="settings-section-title">Country Filter</div>
      <div style={{ fontSize: 13, color: "var(--text3)", marginBottom: 16, lineHeight: 1.6 }}>
        Adds a dedicated navbar tab showing only channels from that country. Category and language filters are available directly on the Live TV page.
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 32 }}>
        <SettingsSelect value={selectedCountry} onChange={(v) => setSelectedCountry(v)} options={countryOptions} />
        <button className="btn btn-primary" onClick={handleCountrySave}>Save</button>
        {selectedCountry && <button className="btn btn-ghost" onClick={handleCountryClear}>Clear</button>}
        {countrySaved && <span style={{ fontSize: 13, color: "#48c774" }}>✓ Saved</span>}
      </div>

      {/* ── Content Filter (NSFW) ─────────────────────────────────────────── */}
      <div className="settings-section-title">Content Filter</div>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Toggle value={hideNsfw} onChange={handleNsfwToggle} />
        <div>
          <div style={{ fontSize: 14, fontWeight: 500, color: "var(--text)" }}>Hide adult channels</div>
          <div style={{ fontSize: 12, color: "var(--text3)", marginTop: 2 }}>
            Filters out channels flagged as NSFW using iptv-org channel metadata.
          </div>
        </div>
      </div>
    </div>
  );
}

// The first tab (id "playback", kept for old links) now holds App version, TMDB
// token and Content filters — its playback settings were removed, so it's
// labelled "General". Subtitles and Library tabs were removed too.
const TV_TABS = [
  { id: "playback",  label: "General",   icon: "⚙",  sections: ["updates", "content"] },
  { id: "interface", label: "Interface", icon: "✦",  sections: ["interface"] },
  { id: "data",      label: "Data",      icon: "🗄", sections: ["backup", "storage"] },
  { id: "live-tv",   label: "Live TV",   icon: "📺", sections: ["live-tv"] },
  { id: "feedback",  label: "Feedback",  icon: "💬", sections: ["feedback"] },
];

const TV_TAB_OF = {
  updates: "playback", content: "playback",
  interface: "interface",
  backup: "data", storage: "data",
  "live-tv": "live-tv",
  feedback: "feedback",
};

function sectionToTab(sectionId) {
  return TV_TAB_OF[sectionId] ?? "playback";
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function SettingsPage({
  apiKey,
  onChangeApiKey,
  initialSection,
}) {
  const [activeTab, setActiveTab] = useState(
    () => initialSection ? sectionToTab(initialSection) : "playback",
  );
  const navZoneRef = useRef("sidebar"); // "sidebar" | "panel" — ref avoids effect re-registration
  const sidebarRef = useRef(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetHovered, setResetHovered] = useState(false);

  // Ref for find-in-page search scope
  const contentRef = useRef(null);

  // initialSection handled via activeTab state initialiser above — no scroll needed

  // ── Settings D-pad navigation ──────────────────────────────────────────────
  const getPanelFocusables = useCallback(() => {
    if (!contentRef.current) return [];
    return Array.from(
      contentRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
  }, []);

  useEffect(() => {
    // Focus first tab on mount so D-pad works immediately
    sidebarRef.current?.querySelector("button.tv-settings-tab")?.focus();
  }, []);

  useEffect(() => {
    const handler = (e) => {
      // Focus is in the app's side menu: that's tvNav's job, not this page's.
      if (document.activeElement?.closest?.(".tv-navbar")) return;
      const zone = navZoneRef.current;

      if (zone === "sidebar") {
        const tabs = sidebarRef.current
          ? Array.from(sidebarRef.current.querySelectorAll("button.tv-settings-tab"))
          : [];
        if (!tabs.length) return;
        const ci = tabs.indexOf(document.activeElement);

        if (e.key === "ArrowDown") {
          e.preventDefault(); e.stopPropagation();
          const nextIdx = ci < 0 ? 0 : ci + 1 < tabs.length ? ci + 1 : 0;
          tabs[nextIdx].focus();
          setActiveTab(TV_TABS[nextIdx].id);
        } else if (e.key === "ArrowUp") {
          e.preventDefault(); e.stopPropagation();
          const prevIdx = ci <= 0 ? tabs.length - 1 : ci - 1;
          tabs[prevIdx].focus();
          setActiveTab(TV_TABS[prevIdx].id);
        } else if (e.key === "ArrowRight") {
          e.preventDefault(); e.stopPropagation();
          navZoneRef.current = "panel";
          const focusables = getPanelFocusables();
          if (focusables[0]) {
            focusables[0].focus();
          }
        }
        // ArrowLeft on a settings tab: not handled here — tvNav moves into the app's
        // side menu (it used to be absorbed when the menu was a top bar).
      } else {
        // panel zone
        const focusables = getPanelFocusables();
        const ci = focusables.indexOf(document.activeElement);

        if (e.key === "ArrowDown") {
          e.preventDefault(); e.stopPropagation();
          const next = focusables[ci + 1];
          if (next) { next.focus(); }
        } else if (e.key === "ArrowUp") {
          e.preventDefault(); e.stopPropagation();
          const prev = focusables[ci - 1];
          if (prev) { prev.focus(); }
        } else if (e.key === "ArrowLeft") {
          e.preventDefault(); e.stopPropagation();
          navZoneRef.current = "sidebar";
          sidebarRef.current?.querySelector(".tv-settings-tab--active")?.focus();
        } else if (e.key === "ArrowRight") {
          e.stopPropagation(); // absorb — don't let global nav jump sideways
        }
      }
    };

    // Capture phase: fires before tvNav.js bubble handler
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [getPanelFocusables]);

  // Scroll panel to top when tab changes so content always starts at position 0
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [activeTab]);

  // Age Rating
  const [ratingCountry, setRatingCountry] = useState(
    () => storage.get(STORAGE_KEYS.RATING_COUNTRY) || "US",
  );
  const [ageLimit, setAgeLimit] = useState(() => {
    const v = storage.get(STORAGE_KEYS.AGE_LIMIT);
    return v === null || v === undefined ? "" : String(v);
  });
  const [ageSaved, setAgeSaved] = useState(false);

  const saveAgeSettings = () => {
    storage.set(STORAGE_KEYS.RATING_COUNTRY, ratingCountry);
    if (ageLimit === "" || ageLimit === null) {
      storage.remove(STORAGE_KEYS.AGE_LIMIT);
    } else {
      storage.set(STORAGE_KEYS.AGE_LIMIT, Number(ageLimit));
    }
    setAgeSaved(true);
    setTimeout(() => setAgeSaved(false), 2000);
  };

  const handleResetApp = async () => {
    setShowResetConfirm(false);
    storage.clearAll();
    // Clear non-prefixed localStorage caches
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("dlDur_")) localStorage.removeItem(key);
    }
    window.location.reload();
  };

  return (
    <>
      {showResetConfirm && (
        <ResetConfirmDialog
          onConfirm={handleResetApp}
          onCancel={() => setShowResetConfirm(false)}
        />
      )}


      <div className="tv-settings-layout">
        <div
          className="tv-settings-sidebar"
          ref={sidebarRef}
          onFocus={() => { navZoneRef.current = "sidebar"; }}
        >
          <div className="tv-settings-sidebar-title">SETTINGS</div>
          {TV_TABS.map((tab) => (
            <button
              key={tab.id}
              className={`tv-settings-tab${activeTab === tab.id ? " tv-settings-tab--active" : ""}`}
              onClick={() => { setActiveTab(tab.id); navZoneRef.current = "sidebar"; }}
            >
              <span className="tv-settings-tab-icon">{tab.icon}</span>
              <span className="tv-settings-tab-label">{tab.label}</span>
            </button>
          ))}
        </div>
        <div
          ref={contentRef}
          className="tv-settings-panel fade-in"
          onFocus={() => { navZoneRef.current = "panel"; }}
        >

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: GENERAL                                                     */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: TV_TAB_OF.updates !== activeTab ? "none" : undefined }}>
          <SectionGroupHeader
            title="General"
            subtitle="App version, updates, and API credentials"
          />

          {/* Version & Updates */}
          <VersionSection />

          <Divider />

          {/* TMDB API Token */}
          <div style={{ marginBottom: 40 }}>
            <div className="settings-section-title">TMDB Read Access Token</div>
            <div
              style={{
                fontSize: 13,
                color: "var(--text3)",
                marginBottom: 16,
                lineHeight: 1.6,
              }}
            >
              Used to fetch movie and TV metadata, posters, ratings, and cast
              info from The Movie Database.
            </div>
            <div
              style={{
                display: "flex",
                gap: 12,
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <code
                style={{
                  fontSize: 13,
                  color: "var(--text2)",
                  background: "var(--surface2)",
                  padding: "6px 14px",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                }}
              >
                {apiKey ? apiKey.slice(0, 8) + "••••••••••••••••" : "(not set)"}
              </code>
              <button className="btn btn-ghost" onClick={onChangeApiKey}>
                Change API Token
              </button>
            </div>
          </div>
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: CONTENT                                                     */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: TV_TAB_OF.content !== activeTab ? "none" : undefined }}>
          <SectionGroupHeader
            title="Content"
            subtitle="Parental controls and content filtering by age rating"
          />

          <div style={{ marginBottom: 40 }}>
            <div className="settings-section-title">
              Age Rating &amp; Parental Controls
            </div>
            <div
              style={{
                fontSize: 13,
                color: "var(--text3)",
                marginBottom: 20,
                lineHeight: 1.6,
              }}
            >
              Set a maximum age rating. Content rated above this age will still
              be visible but{" "}
              <strong style={{ color: "var(--text)" }}>
                you won't be able to play it.
              </strong>{" "}
              Set to <em>No restriction</em> to disable this feature entirely.
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--text2)",
                    marginBottom: 8,
                  }}
                >
                  Rating Country
                </div>
                <SettingsSelect
                  value={ratingCountry}
                  onChange={(v) => setRatingCountry(v)}
                  options={RATING_COUNTRIES.map((c) => ({
                    value: c.code,
                    label: c.label,
                  }))}
                />
              </div>

              <div>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--text2)",
                    marginBottom: 8,
                  }}
                >
                  Maximum Allowed Age Rating
                </div>
                <SettingsSelect
                  value={ageLimit}
                  onChange={(v) => setAgeLimit(v)}
                  options={AGE_LIMIT_OPTIONS}
                />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <button className="btn btn-primary" onClick={saveAgeSettings}>
                  Save
                </button>
                {ageSaved && (
                  <span style={{ fontSize: 13, color: "#48c774" }}>
                    ✓ Saved
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: INTERFACE                                                   */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: TV_TAB_OF.interface !== activeTab ? "none" : undefined }}>
          <SectionGroupHeader
            title="Interface"
            subtitle="Choose, order and hide the rows on the Home page"
          />
          <HomeLayoutSection />
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: BACKUP                                                      */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: TV_TAB_OF.backup !== activeTab ? "none" : undefined }}>
          <SectionGroupHeader
            title="Backup & Restore"
            subtitle="Export your data or restore from a previous backup file"
          />
          <BackupRestoreSection />
          <WatchlistExportSection />
          <PersonalMediaExportSection />
          <LanSyncSection />
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: STORAGE & DATA                                              */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: TV_TAB_OF.storage !== activeTab ? "none" : undefined }}>
          <SectionGroupHeader
            title="Reset"
            subtitle="Erase everything and start again"
          />

          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              overflow: "hidden",
            }}
          >
            {/* Full Reset */}
            <div
              style={{
                padding: "22px 24px",
                background: "rgba(229,9,20,0.03)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 24,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 600,
                      color: "var(--text)",
                      marginBottom: 4,
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    Reset App
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        letterSpacing: 1,
                        color: "var(--red)",
                        background: "rgba(229,9,20,0.12)",
                        border: "1px solid rgba(229,9,20,0.25)",
                        padding: "2px 7px",
                        borderRadius: 4,
                        textTransform: "uppercase",
                      }}
                    >
                      Irreversible
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: "var(--text3)",
                      lineHeight: 1.6,
                    }}
                  >
                    Completely resets Rush Flix to factory defaults, clears all
                    settings, API Token, saved library, watch history/progress,
                    and all cached data. Your downloaded video files will not be
                    touched.
                  </div>
                </div>
                <div style={{ flexShrink: 0, paddingTop: 2 }}>
                  <button
                    className="btn"
                    onClick={() => setShowResetConfirm(true)}
                    onMouseEnter={() => setResetHovered(true)}
                    onMouseLeave={() => setResetHovered(false)}
                    style={{
                      color: resetHovered ? "#fff" : "var(--red)",
                      background: resetHovered
                        ? "rgba(229,9,20,0.85)"
                        : "rgba(229,9,20,0.08)",
                      border: resetHovered
                        ? "1px solid transparent"
                        : "1px solid rgba(229,9,20,0.3)",
                      transition: "all 0.2s",
                    }}
                  >
                    Reset App
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: LIVE TV                                                      */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: activeTab !== "live-tv" ? "none" : undefined }}>
          <SectionGroupHeader
            title="Live TV"
            subtitle="Country filter adds a dedicated navbar tab. Category &amp; language filters are on the Live TV page."
          />
          <LiveTvSettingsSection />
        </div>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* GROUP: FEEDBACK                                                     */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <div style={{ display: activeTab !== "feedback" ? "none" : undefined }}>
          <SectionGroupHeader
            title="Feedback"
            subtitle="Report a bug, request a feature, or send general feedback"
          />
          <FeedbackSection />
        </div>

      </div>
      </div>
    </>
  );
}
