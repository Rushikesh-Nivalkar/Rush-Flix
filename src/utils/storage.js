// All storage is localStorage-based (no Electron dependency).
// Profile-aware: keys are prefixed with rushflix_{profileId}_ for per-profile data,
// or rushflix_ for global app data.

const APP_PREFIX = "rushflix_";

// Global app storage (TMDB key, settings, trending cache, etc.)
export const storage = {
  get(key) {
    try {
      const raw = localStorage.getItem(APP_PREFIX + key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(APP_PREFIX + key, JSON.stringify(value));
    } catch {}
  },
  remove(key) {
    try {
      localStorage.removeItem(APP_PREFIX + key);
    } catch {}
  },
  clearAll() {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(APP_PREFIX))
        .forEach((k) => localStorage.removeItem(k));
    } catch {}
  },
};

// Per-profile storage — prefixed with rushflix_{profileId}_
export function profileStorage(profileId) {
  const prefix = `${APP_PREFIX}${profileId}_`;
  return {
    get(key) {
      try {
        const raw = localStorage.getItem(prefix + key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(prefix + key, JSON.stringify(value));
      } catch {}
    },
    remove(key) {
      try {
        localStorage.removeItem(prefix + key);
      } catch {}
    },
  };
}

export const STORAGE_KEYS = {
  API_KEY: "apikey",
  WATCH_PROGRESS: "progress",
  WATCHED: "watched",
  HISTORY: "history",
  SAVED: "saved",
  SAVED_ORDER: "savedOrder",
  AGE_LIMIT: "ageLimit",
  RATING_COUNTRY: "ratingCountry",
  HOME_ROW_ORDER: "homeRowOrder",
  HOME_ROW_VISIBLE: "homeRowVisible",
  EPISODE_RELEASE_CACHE: "episodeReleaseCache",
  // TV-specific
  TV_NAV_SOUND: "tvNavSound",
  PLAYER_SOURCE: "playerSource",
  WATCH_TIMESTAMPS: "timestamps",
  PLAYER_SOURCE_OVERRIDES: "playerSourceOverrides",
  SERIES_NEXT: "seriesNext",
  // Global (TMDB data, not personal): last aired episode of series you've watched —
  // Home shows a finished series again once a newer one airs. "Cache": not backed up.
  SERIES_AIRED_CACHE: "seriesAiredCache",
  LIVE_TV_COUNTRY: "liveTvCountry",
  LIVE_TV_HIDE_NSFW: "liveTvHideNsfw",
};

// Simple API key storage (no OS keychain, just localStorage)
export const secureStorage = {
  async get(key) {
    return storage.get(key) || null;
  },
  async set(key, value) {
    if (value) storage.set(key, value);
    else storage.remove(key);
  },
};

export const getApiKey = () => storage.get(STORAGE_KEYS.API_KEY);

// Returns per-profile storage for the currently active profile.
// Falls back to global storage when no profile is active (guest / setup).
export function getCurrentPStore() {
  const id = localStorage.getItem("rushflix_activeProfile");
  return id ? profileStorage(id) : storage;
}
