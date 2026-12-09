// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import android.os.SystemClock;
import android.util.Log;
import com.liskovsoft.mediaserviceinterfaces.data.MediaItemFormatInfo;
import com.liskovsoft.youtubeapi.service.YouTubeServiceManager;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.Future;
import java.util.concurrent.FutureTask;
import java.util.concurrent.LinkedBlockingDeque;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

// Where every video's stream list comes from (the engine's getFormatInfo).
//
// Why this exists — the engine was the slow part of starting a video:
//  - The first video after the app opened also had to fetch YouTube's player
//    script and start the JavaScript engine that unlocks the stream URLs
//    (several seconds on a TV). warmUp() now does that while the app starts.
//  - The engine fetches one video at a time (a global lock held for the whole
//    request). Swiping through Shorts started a new fetch per swipe, and the
//    Short you landed on waited behind every one you'd skipped past.
//    Here there is ONE worker and the newest request goes first; requests for
//    videos you've moved away from are cancelled before they start.
//  - Nothing was fetched ahead. The fetch now starts as you press play (while
//    the player screen opens), and the next / previous Shorts are fetched while
//    the current one plays, so a swipe starts at once.
//
// Results are kept for a few minutes (stream URLs stay valid for hours).
final class StreamCache {
    private static final String TAG = "YouTubeStreams";
    private static final long KEEP_MS = 20 * 60_000L;
    private static final int KEEP_MAX = 8;

    private static final class Entry {
        final FutureTask<MediaItemFormatInfo> task;
        final long at = SystemClock.elapsedRealtime();
        Entry(FutureTask<MediaItemFormatInfo> task) { this.task = task; }
    }

    // A deque used as a stack: the newest request is taken first.
    private static final LinkedBlockingDeque<Runnable> queue = new LinkedBlockingDeque<Runnable>() {
        @Override public boolean offer(Runnable r) { return offerFirst(r); }
    };
    private static final ThreadPoolExecutor worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, queue, r -> {
        Thread t = new Thread(r, "yt-streams");
        t.setDaemon(true);
        return t;
    });
    private static final LinkedHashMap<String, Entry> cache = new LinkedHashMap<>(16, 0.75f, true);
    private static volatile boolean warmed = false;

    private StreamCache() { }

    // App start: load YouTube's player script + client data now, on the worker,
    // so the first video doesn't wait for it (and doesn't race a second copy).
    static void warmUp() {
        if (warmed) return;
        warmed = true;
        worker.execute(() -> {
            long t0 = SystemClock.elapsedRealtime();
            try {
                com.liskovsoft.youtubeapi.app.AppService.instance().warmUpCacheIfNeeded(
                    com.liskovsoft.youtubeapi.service.internal.FormatInfoWrapper.getActualClient());
            } catch (Throwable e) {
                Log.w(TAG, "direct warm-up failed, using the engine's own", e);
                try { YouTubeServiceManager.instance().warmUpCacheIfNeeded(); } catch (Throwable ignored) { }
            }
            Log.i(TAG, "engine warm-up took " + (SystemClock.elapsedRealtime() - t0) + " ms");
        });
    }

    // The streams for a video: a cached / in-flight fetch, or a new one at the
    // front of the queue.
    static synchronized Future<MediaItemFormatInfo> get(String videoId) {
        prune();
        Entry e = cache.get(videoId);
        if (e != null && !failed(e.task)) {
            if (!e.task.isDone()) bump(e.task); // wanted now: move it to the front
            return e.task;
        }
        FutureTask<MediaItemFormatInfo> task = new FutureTask<>(() -> {
            long t0 = SystemClock.elapsedRealtime();
            MediaItemFormatInfo info = YouTubeServiceManager.instance().getMediaItemService().getFormatInfo(videoId);
            Log.i(TAG, "streams for " + videoId + " took " + (SystemClock.elapsedRealtime() - t0) + " ms");
            if (info != null && !info.isUnplayable() && !playable(info)) info = otherClients(videoId, info);
            return info;
        });
        cache.put(videoId, new Entry(task));
        worker.execute(task);
        return task;
    }

    // Streams the player can play at full quality: SABR (YouTube's HD format,
    // SmartTube's player), DASH or HLS.
    private static boolean playable(MediaItemFormatInfo info) {
        return info.containsSabrFormats() || info.containsDashFormats() || info.containsHlsUrl();
    }

    // Last resort, when the engine's answer has only a low-quality single file
    // (which YouTube also rate-limits, HTTP 429): ask other YouTube clients in turn
    // (within a time limit) and keep the first full-quality answer. Note: their
    // DASH streams can be throttled (the engine marks ANDROID_VR / IOS / MWEB as
    // "playback broken"), so this only beats a 360p file.
    private static final long OTHER_CLIENTS_BUDGET_MS = 10_000;
    private static MediaItemFormatInfo otherClients(String videoId, MediaItemFormatInfo fallback) {
        com.liskovsoft.youtubeapi.common.helpers.AppClient[] clients = {
            com.liskovsoft.youtubeapi.common.helpers.AppClient.ANDROID_VR,
            com.liskovsoft.youtubeapi.common.helpers.AppClient.TV_SAMSUNG,
            com.liskovsoft.youtubeapi.common.helpers.AppClient.IOS,
            com.liskovsoft.youtubeapi.common.helpers.AppClient.VISIONOS,
            com.liskovsoft.youtubeapi.common.helpers.AppClient.MWEB,
        };
        long start = SystemClock.elapsedRealtime();
        for (com.liskovsoft.youtubeapi.common.helpers.AppClient c : clients) {
            if (SystemClock.elapsedRealtime() - start > OTHER_CLIENTS_BUDGET_MS) break;
            MediaItemFormatInfo info = ask(c, videoId);
            if (info != null) return info;
        }
        return fallback;
    }

    // One YouTube client's answer, or null unless it has full-quality streams.
    private static MediaItemFormatInfo ask(com.liskovsoft.youtubeapi.common.helpers.AppClient c, String videoId) {
        long t0 = SystemClock.elapsedRealtime();
        try {
            try { com.liskovsoft.youtubeapi.app.AppService.instance().resetClientPlaybackNonce(); } catch (Throwable ignored) { }
            MediaItemFormatInfo info = com.liskovsoft.youtubeapi.service.data.YouTubeMediaItemFormatInfo.from(
                com.liskovsoft.youtubeapi.videoinfo.V2.VideoInfoService.instance().getVideoInfo(c, videoId, null));
            boolean ok = info != null && !info.isUnplayable() && playable(info);
            Log.i(TAG, "client " + c + " for " + videoId + ": " + (info == null ? "nothing"
                : "dash " + info.containsDashFormats() + ", hls " + info.containsHlsUrl() + ", sabr " + info.containsSabrFormats()
                + (info.isUnplayable() ? ", unplayable" : "")) + " (" + (SystemClock.elapsedRealtime() - t0) + " ms)");
            return ok ? info : null;
        } catch (Throwable e) {
            Log.w(TAG, "client " + c + " failed: " + e);
            return null;
        }
    }

    // Fetch ahead without waiting (Shorts neighbours, the video about to open).
    static void prefetch(String videoId) {
        if (videoId != null) get(videoId);
    }

    // Shorts: drop queued (not yet started) fetches for videos other than these.
    static synchronized void keepOnly(java.util.Collection<String> wanted) {
        Iterator<Map.Entry<String, Entry>> it = cache.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Entry> m = it.next();
            FutureTask<MediaItemFormatInfo> t = m.getValue().task;
            if (!wanted.contains(m.getKey()) && !t.isDone() && queue.remove(t)) {
                t.cancel(false);
                it.remove();
            }
        }
    }

    // A failed or unplayable result isn't kept: the next try asks YouTube again.
    static synchronized void forget(String videoId) {
        cache.remove(videoId);
    }

    private static void bump(FutureTask<MediaItemFormatInfo> t) {
        if (queue.remove(t)) queue.offerFirst(t);
    }

    private static boolean failed(FutureTask<MediaItemFormatInfo> t) {
        if (t.isCancelled()) return true;
        if (!t.isDone()) return false;
        try {
            MediaItemFormatInfo info = t.get();
            return info == null || info.isUnplayable();
        } catch (Throwable e) {
            return true;
        }
    }

    private static void prune() {
        long now = SystemClock.elapsedRealtime();
        Iterator<Map.Entry<String, Entry>> it = cache.entrySet().iterator();
        while (it.hasNext()) {
            Entry e = it.next().getValue();
            if (e.task.isDone() && now - e.at > KEEP_MS) it.remove();
        }
        // Oldest-used first (access order); never drop one still being fetched.
        it = cache.entrySet().iterator();
        while (cache.size() > KEEP_MAX && it.hasNext()) {
            if (it.next().getValue().task.isDone()) it.remove();
        }
    }
}
