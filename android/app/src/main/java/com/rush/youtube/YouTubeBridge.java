// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import android.app.Activity;
import android.content.Intent;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.liskovsoft.mediaserviceinterfaces.ContentService;
import com.liskovsoft.mediaserviceinterfaces.SignInService;
import com.liskovsoft.mediaserviceinterfaces.oauth.Account;
import io.reactivex.disposables.Disposable;
import com.liskovsoft.mediaserviceinterfaces.data.MediaGroup;
import com.liskovsoft.mediaserviceinterfaces.data.MediaItem;
import com.liskovsoft.sharedutils.prefs.GlobalPreferences;
import com.liskovsoft.youtubeapi.service.YouTubeServiceManager;
import io.reactivex.Observable;
import io.reactivex.schedulers.Schedulers;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

// YouTube for the app's screens (src/youtube-core/youtube.js → window.RushYouTube).
// The work is done by SmartTube's engine (MediaServiceCore, MIT — libs/youtube):
// it talks to YouTube directly, so there are no ads. Every call runs on a
// background thread and answers via window.__rfYt[id](ok, json).
public final class YouTubeBridge {
    private static final String TAG = "YouTubeBridge";
    private final Activity activity;
    private final WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private volatile Disposable signInJob;

    public YouTubeBridge(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        // The engine keeps its settings / sign-in in Android preferences.
        GlobalPreferences.instance(activity.getApplicationContext());
        // Load YouTube's player script now, not when the first video is opened.
        StreamCache.warmUp();
        // Start the engine now so the saved sign-in is restored while the app
        // starts up (it only restores once the sign-in service first exists).
        pool.execute(() -> {
            try { signIn().isSigned(); } catch (Throwable e) { Log.w(TAG, "engine warm-up failed", e); }
        });
    }

    // The engine loads the saved sign-in on a background thread when the app
    // starts. Right after start-up, give it a few seconds before treating the
    // user as a guest (otherwise the page showed "Sign in" after every update).
    private final long createdAt = android.os.SystemClock.elapsedRealtime();
    private static final long RESTORE_WAIT_MS = 6000;

    private void awaitSavedSignIn() {
        try {
            while (!signIn().isSigned()
                    && android.os.SystemClock.elapsedRealtime() - createdAt < RESTORE_WAIT_MS) {
                Thread.sleep(200);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static ContentService content() {
        return YouTubeServiceManager.instance().getContentService();
    }

    // Home streams its rows in batches (as SmartTube's own Home does). Signed out,
    // YouTube often sends no Home rows at all — then show the topic feeds instead.
    @JavascriptInterface
    public void home(String id) {
        run(id, () -> {
            awaitSavedSignIn(); // signed in → the personal Home, not the guest one
            List<MediaGroup> rows = collect(content().getHomeObserve());
            if (rows.isEmpty()) rows = topics();
            return groupsJson(rows);
        });
    }

    @JavascriptInterface
    public void trending(String id) {
        run(id, () -> {
            List<MediaGroup> rows = collect(content().getTrendingObserve());
            if (rows.isEmpty()) rows = topics();
            return groupsJson(rows);
        });
    }

    private static List<MediaGroup> topics() {
        // Fetched side by side; rows keep this order (concatEager), each feed capped.
        ContentService c = content();
        List<Observable<List<MediaGroup>>> feeds = new ArrayList<>();
        for (Observable<List<MediaGroup>> f : new Observable[] {
                c.getMusicObserve(), c.getGamingObserve(), c.getNewsObserve(), c.getLiveObserve() }) {
            if (f != null) feeds.add(f.subscribeOn(Schedulers.io())
                    .timeout(15, TimeUnit.SECONDS)
                    .onErrorResumeNext(Observable.<List<MediaGroup>>empty()));
        }
        return collect(Observable.concatEager(feeds));
    }

    // Every batch an engine feed sends (a feed that fails or stalls just adds nothing).
    private static List<MediaGroup> collect(Observable<List<MediaGroup>> feed) {
        List<MediaGroup> all = new ArrayList<>();
        if (feed == null) return all;
        try {
            for (List<MediaGroup> batch : feed.timeout(15, TimeUnit.SECONDS).blockingIterable()) {
                if (batch != null) all.addAll(batch);
            }
        } catch (Throwable e) {
            Log.w(TAG, "YouTube feed stopped early", e);
        }
        return all;
    }

    @JavascriptInterface
    public void search(String query, String id) {
        run(id, () -> groupsJson(content().getSearch(query)));
    }

    // ── Signed-in feeds (Stage 2) ─────────────────────────────────────────
    @JavascriptInterface
    public void subscriptions(String id) {
        run(id, () -> groupsJson(one(content().getSubscriptionsObserve())));
    }

    @JavascriptInterface
    public void history(String id) {
        run(id, () -> groupsJson(one(content().getHistoryObserve())));
    }

    // Watch Later, Liked videos and the user's own playlists — one row each.
    @JavascriptInterface
    public void library(String id) {
        run(id, () -> groupsJson(collect(content().getPlaylistRowsObserve())));
    }

    // Topic sections (SmartTube's side menu): work signed in or not.
    // "channels" (subscribed channels) needs sign-in.
    @JavascriptInterface
    public void section(String name, String id) {
        run(id, () -> {
            ContentService c = content();
            switch (name == null ? "" : name) {
                case "shorts": return groupsJson(one(c.getShortsObserve()));
                case "music": return groupsJson(collect(c.getMusicObserve()));
                case "gaming": return groupsJson(collect(c.getGamingObserve()));
                case "news": return groupsJson(collect(c.getNewsObserve()));
                case "sports": return groupsJson(collect(c.getSportsObserve()));
                case "live": return groupsJson(collect(c.getLiveObserve()));
                case "kids": return groupsJson(collect(c.getKidsHomeObserve()));
                case "channels": return groupsJson(one(c.getSubscribedChannelsObserve()));
                default: throw new IllegalArgumentException("Unknown section");
            }
        });
    }

    // One channel's page (its rows of videos).
    @JavascriptInterface
    public void channel(String channelId, String id) {
        run(id, () -> {
            if (channelId == null || !channelId.matches("[A-Za-z0-9_-]{3,64}")) throw new IllegalArgumentException("Bad channel");
            return groupsJson(collect(content().getChannelObserve(channelId)));
        });
    }

    // ── Account (TV-code sign-in; the login is kept on this device only) ──
    private static SignInService signIn() {
        return YouTubeServiceManager.instance().getSignInService();
    }

    // {signed, accounts:[{id, name, email, avatar, selected}]}
    @JavascriptInterface
    public void account(String id) {
        run(id, () -> {
            awaitSavedSignIn();
            JSONObject out = new JSONObject();
            JSONArray list = new JSONArray();
            Account sel = signIn().getSelectedAccount();
            List<Account> accounts = signIn().getAccounts();
            if (accounts != null) {
                // The engine gives every account id 0 (e.g. a personal + a brand
                // channel) — so accounts are told apart by their place in the list.
                for (int i = 0; i < accounts.size(); i++) {
                    Account a = accounts.get(i);
                    if (a == null) continue;
                    JSONObject o = new JSONObject();
                    o.put("id", i);
                    o.put("name", a.getName() != null ? a.getName() : "");
                    o.put("email", a.getEmail() != null ? a.getEmail() : "");
                    o.put("avatar", a.getAvatarImageUrl() != null ? a.getAvatarImageUrl() : "");
                    o.put("selected", sel != null ? sel == a || sel.equals(a) : a.isSelected());
                    list.put(o);
                }
            }
            out.put("signed", signIn().isSigned());
            out.put("accounts", list);
            return out.toString();
        });
    }

    // Starts sign-in: the page gets {type:"code", code, url, qr} (the code can be
    // renewed while waiting), then {type:"signed"} or {type:"error", message}
    // via window.__rfYtSignIn.
    @JavascriptInterface
    public void signInStart() {
        signInCancel();
        signInJob = signIn().signInObserve()
                .subscribeOn(Schedulers.io())
                .subscribe(
                        code -> {
                            JSONObject o = new JSONObject();
                            o.put("type", "code");
                            o.put("code", code);
                            o.put("url", "https://yt.be/activate");
                            o.put("qr", "https://youtube.com/qr/activate/" + code.replace(" ", "-"));
                            signInEvent(o);
                        },
                        e -> {
                            Log.w(TAG, "YouTube sign-in failed", e);
                            JSONObject o = new JSONObject();
                            o.put("type", "error");
                            o.put("message", e.getMessage() != null ? e.getMessage() : "Sign-in failed");
                            signInEvent(o);
                        },
                        () -> {
                            YouTubeServiceManager.instance().invalidateCache();
                            JSONObject o = new JSONObject();
                            o.put("type", "signed");
                            signInEvent(o);
                        });
    }

    @JavascriptInterface
    public void signInCancel() {
        Disposable job = signInJob;
        signInJob = null;
        if (job != null && !job.isDisposed()) job.dispose();
    }

    @JavascriptInterface
    public void selectAccount(int index, String id) {
        run(id, () -> {
            List<Account> accounts = signIn().getAccounts();
            if (accounts != null && index >= 0 && index < accounts.size() && accounts.get(index) != null) {
                signIn().selectAccount(accounts.get(index));
            }
            YouTubeServiceManager.instance().invalidateCache();
            return "true";
        });
    }

    // Signs this device out of the chosen YouTube account (removes it from the device).
    @JavascriptInterface
    public void signOut(String id) {
        run(id, () -> {
            Account sel = signIn().getSelectedAccount();
            if (sel != null) signIn().removeAccount(sel);
            YouTubeServiceManager.instance().invalidateCache();
            return "true";
        });
    }

    private void signInEvent(JSONObject o) {
        String js = "(function(){var f=window.__rfYtSignIn;if(f)f(" + o.toString() + ");})();";
        web.post(() -> web.evaluateJavascript(js, null));
    }

    private static List<MediaGroup> one(Observable<MediaGroup> feed) {
        List<MediaGroup> all = new ArrayList<>();
        try {
            MediaGroup g = feed.timeout(30, TimeUnit.SECONDS).blockingFirst();
            if (g != null) all.add(g);
        } catch (Throwable e) {
            // The engine answers "nothing here" (e.g. no new subscription videos)
            // with a null result — that's an empty list, not an error.
            String msg = String.valueOf(e.getMessage());
            if (e instanceof java.util.NoSuchElementException || msg.contains("fromNullable")) return all;
            Log.w(TAG, "YouTube feed failed", e);
            throw e;
        }
        return all;
    }

    // Opens the full-screen player (YouTubePlayerActivity).
    @JavascriptInterface
    public void play(String videoId, String title) {
        playAt(videoId, title, 0);
    }

    // percentWatched: YouTube's own progress for the video (0–100) — the player
    // resumes from it when this device has no exact saved position.
    @JavascriptInterface
    public void playAt(String videoId, String title, int percentWatched) {
        if (videoId == null || !videoId.matches("[A-Za-z0-9_-]{6,20}")) return;
        StreamCache.prefetch(videoId); // fetch while the player screen opens
        activity.runOnUiThread(() -> {
            Intent i = new Intent(activity, YouTubePlayerActivity.class);
            i.putExtra(YouTubePlayerActivity.EXTRA_VIDEO_ID, videoId);
            i.putExtra(YouTubePlayerActivity.EXTRA_PERCENT, Math.max(0, Math.min(100, percentWatched)));
            i.putExtra(YouTubePlayerActivity.EXTRA_TITLE, title != null ? title : "");
            activity.startActivity(i);
        });
    }

    // Shorts: the whole row is passed so Up / Down in the player moves through it.
    @JavascriptInterface
    public void playShorts(String idsJson, int index) {
        java.util.List<String> ids = new java.util.ArrayList<>();
        try {
            org.json.JSONArray arr = new org.json.JSONArray(idsJson);
            for (int k = 0; k < arr.length() && ids.size() < 200; k++) {
                String v = arr.optString(k, "");
                if (v.matches("[A-Za-z0-9_-]{6,20}")) ids.add(v);
            }
        } catch (Exception e) {
            return;
        }
        if (ids.isEmpty()) return;
        String[] queue = ids.toArray(new String[0]);
        int start = Math.max(0, Math.min(queue.length - 1, index));
        StreamCache.prefetch(queue[start]); // fetch while the player screen opens
        activity.runOnUiThread(() -> {
            Intent i = new Intent(activity, YouTubePlayerActivity.class);
            i.putExtra(YouTubePlayerActivity.EXTRA_QUEUE, queue);
            i.putExtra(YouTubePlayerActivity.EXTRA_INDEX, start);
            activity.startActivity(i);
        });
    }

    private void run(String id, Callable<String> task) {
        pool.execute(() -> {
            boolean ok;
            String body;
            try {
                body = task.call();
                ok = true;
            } catch (Throwable e) {
                Log.w(TAG, "YouTube call failed", e);
                ok = false;
                body = e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
            }
            String js = "(function(){var f=window.__rfYt&&window.__rfYt[" + JSONObject.quote(id) + "];"
                + "if(f)f(" + ok + "," + JSONObject.quote(body) + ");})();";
            web.post(() -> web.evaluateJavascript(js, null));
        });
    }

    // [{title, items:[{videoId, title, author, thumb, durationMs, live, channelId}]}]
    private static String groupsJson(List<MediaGroup> groups) throws Exception {
        JSONArray out = new JSONArray();
        if (groups != null) {
            for (MediaGroup g : groups) {
                if (g == null || g.getMediaItems() == null) continue;
                JSONArray items = new JSONArray();
                for (MediaItem m : g.getMediaItems()) {
                    if (m == null) continue;
                    if (m.getVideoId() == null) {
                        // Channels open their own page; playlists: not yet.
                        if (m.getType() != MediaItem.TYPE_CHANNEL || m.getChannelId() == null) continue;
                        JSONObject ch = new JSONObject();
                        ch.put("kind", "channel");
                        ch.put("channelId", m.getChannelId());
                        ch.put("title", m.getTitle() != null ? m.getTitle() : "");
                        CharSequence sub = m.getSecondTitle();
                        ch.put("author", sub != null ? sub.toString() : "");
                        ch.put("thumb", m.getCardImageUrl() != null ? m.getCardImageUrl() : "");
                        items.put(ch);
                        continue;
                    }
                    JSONObject o = new JSONObject();
                    o.put("videoId", m.getVideoId());
                    o.put("title", m.getTitle() != null ? m.getTitle() : "");
                    CharSequence second = m.getSecondTitle();
                    o.put("author", m.getAuthor() != null ? m.getAuthor() : second != null ? second.toString() : "");
                    o.put("thumb", m.getCardImageUrl() != null ? m.getCardImageUrl() : "");
                    o.put("durationMs", m.getDurationMs());
                    o.put("live", m.isLive());
                    o.put("percent", Math.max(0, m.getPercentWatched()));
                    o.put("channelId", m.getChannelId() != null ? m.getChannelId() : "");
                    items.put(o);
                }
                if (items.length() == 0) continue;
                JSONObject grp = new JSONObject();
                grp.put("title", g.getTitle() != null ? g.getTitle() : "");
                grp.put("items", items);
                out.put(grp);
            }
        }
        return out.toString();
    }
}
