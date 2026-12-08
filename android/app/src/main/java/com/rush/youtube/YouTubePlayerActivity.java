// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Toast;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AppCompatActivity;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.text.Cue;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.dash.DashMediaSource;
import androidx.media3.exoplayer.dash.DefaultDashChunkSource;
import androidx.media3.exoplayer.dash.manifest.DashManifest;
import androidx.media3.exoplayer.dash.manifest.DashManifestParser;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import androidx.media3.ui.PlayerView;
import com.liskovsoft.mediaserviceinterfaces.data.MediaItemFormatInfo;
import com.liskovsoft.mediaserviceinterfaces.data.MediaSubtitle;
import com.liskovsoft.mediaserviceinterfaces.data.SponsorSegment;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import com.liskovsoft.youtubeapi.service.YouTubeServiceManager;
import java.io.InputStream;
import java.util.List;

// Full-screen YouTube player. Streams come straight from YouTube via SmartTube's
// engine (YouTubeBridge) — the player never sees an ad.
// Remote keys: see "Remote" below. Shorts get a queue (Up / Down = next / previous).
@OptIn(markerClass = UnstableApi.class)
public class YouTubePlayerActivity extends AppCompatActivity {
    static final String EXTRA_VIDEO_ID = "videoId";
    static final String EXTRA_TITLE = "title";
    private static final String TAG = "YouTubePlayer";
    private static final long SEEK_MS = 10_000;

    private PlayerView view;
    private ExoPlayer player;
    private volatile boolean closed = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setControllerShowTimeoutMs(3500);
        view.setBackgroundColor(0xFF000000);
        view.setShowSubtitleButton(true);
        final androidx.media3.ui.SubtitleView subs = view.getSubtitleView();
        if (subs != null) {
            // Size is a fraction of the picture height, so it scales with every screen.
            // Ignore the stream's own font sizes so captions never come out huge.
            subs.setApplyEmbeddedFontSizes(false);
            subs.setFractionalTextSize(0.045f);
            subs.setBottomPaddingFraction(0.10f);
        }
        // Controls hidden again → the remote goes back to seek / pause / next-Short.
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> {
            if (visibility != View.VISIBLE) navigating = false;
        });
        queue = getIntent().getStringArrayExtra(EXTRA_QUEUE);
        String videoId;
        if (queue != null && queue.length > 0) {
            shorts = true;
            queueIndex = Math.max(0, Math.min(queue.length - 1, getIntent().getIntExtra(EXTRA_INDEX, 0)));
            videoId = queue[queueIndex];
        } else {
            queue = null;
            videoId = getIntent().getStringExtra(EXTRA_VIDEO_ID);
        }
        if (videoId == null) { finish(); return; }

        buildLayout();
        load(videoId, queueIndex, true);
    }

    // ── Layout ──────────────────────────────────────────────────────────────
    // Landscape: the video fills the screen (always on a TV: Rush Flix's manifest
    // locks the player to landscape). Portrait (a phone app that lets the player
    // rotate, like Rush-Tube): the video at the top in 16:9, the title, channel,
    // views and description below; the fullscreen button or turning the phone
    // switches to landscape. Shorts fill the screen either way.
    private android.widget.LinearLayout root;
    private android.widget.ScrollView details;
    private android.widget.TextView titleView, metaView, descView;
    private boolean canRotate;

    private void buildLayout() {
        int req = getRequestedOrientation();
        canRotate = req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            && req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            && req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE;

        root = new android.widget.LinearLayout(this);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFF000000);
        root.addView(view, new android.widget.LinearLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));

        float dp = getResources().getDisplayMetrics().density;
        int pad = Math.round(16 * dp);
        android.widget.LinearLayout col = new android.widget.LinearLayout(this);
        col.setOrientation(android.widget.LinearLayout.VERTICAL);
        col.setPadding(pad, Math.round(12 * dp), pad, pad);
        titleView = text(18, 0xFFFFFFFF, true);
        metaView = text(13, 0xB3FFFFFF, false);
        metaView.setPadding(0, Math.round(6 * dp), 0, Math.round(14 * dp));
        descView = text(14, 0xD9FFFFFF, false);
        descView.setLineSpacing(0, 1.25f);
        descView.setAutoLinkMask(android.text.util.Linkify.WEB_URLS);
        descView.setLinkTextColor(0xFF00B8F0);
        col.addView(titleView); col.addView(metaView); col.addView(descView);
        details = new android.widget.ScrollView(this);
        details.addView(col);
        root.addView(details, new android.widget.LinearLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        // Shorts (phone and TV alike): a feed with no player controls.
        if (shorts) setupShorts();
        // Phone: the fullscreen button flips between the two layouts.
        if (canRotate && !shorts) {
            view.setFullscreenButtonClickListener(full -> {
                setRequestedOrientation(full
                    ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
                // Back to following the phone's rotation once it's held that way.
                ticker.postDelayed(() -> { if (!closed) setRequestedOrientation(
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER); }, 2500);
            });
        }
        // Keep the video clear of the status and navigation bars in portrait.
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars());
            boolean portrait = isPortraitLayout();
            v.setPadding(0, portrait ? bars.top : 0, 0, portrait ? bars.bottom : 0);
            return insets;
        });
        applyLayout();
    }

    // ── Shorts ──────────────────────────────────────────────────────────────
    // One behaviour everywhere, no player controls:
    //   phone: swipe up = next Short, swipe down = previous, tap = pause / play
    //   TV:    Down = next, Up = previous, OK = pause / play (dispatchKeyEvent)
    // A play icon shows in the middle while paused.
    private android.widget.ImageView pausedIcon;

    private void togglePause() {
        if (player == null) return;
        if (player.isPlaying()) player.pause(); else player.play();
        if (pausedIcon != null) pausedIcon.setVisibility(player.getPlayWhenReady() ? View.GONE : View.VISIBLE);
    }

    private void setupShorts() {
        view.setUseController(false);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS);
        float dp = getResources().getDisplayMetrics().density;
        pausedIcon = new android.widget.ImageView(this);
        pausedIcon.setImageResource(android.R.drawable.ic_media_play);
        pausedIcon.setAlpha(0.85f);
        pausedIcon.setVisibility(View.GONE);
        int size = Math.round(72 * dp);
        view.getOverlayFrameLayout().addView(pausedIcon,
            new android.widget.FrameLayout.LayoutParams(size, size, android.view.Gravity.CENTER));

        final float minSwipe = 60 * dp;
        final android.view.GestureDetector gestures = new android.view.GestureDetector(this,
            new android.view.GestureDetector.SimpleOnGestureListener() {
                @Override public boolean onDown(android.view.MotionEvent e) { return true; }

                @Override public boolean onSingleTapConfirmed(android.view.MotionEvent e) {
                    togglePause();
                    return true;
                }

                @Override public boolean onFling(android.view.MotionEvent e1, android.view.MotionEvent e2, float vx, float vy) {
                    if (e1 == null || e2 == null) return false;
                    float dy = e2.getY() - e1.getY(), dx = e2.getX() - e1.getX();
                    if (Math.abs(dy) < Math.abs(dx) || Math.abs(dy) < minSwipe) return false;
                    moveShort(dy < 0 ? 1 : -1); // finger moved up → next
                    return true;
                }
            });
        view.setOnTouchListener((v, e) -> {
            gestures.onTouchEvent(e);
            if (e.getAction() == android.view.MotionEvent.ACTION_UP) v.performClick();
            return true;
        });
    }

    private android.widget.TextView text(int sp, int color, boolean bold) {
        android.widget.TextView t = new android.widget.TextView(this);
        t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        t.setTextIsSelectable(false);
        return t;
    }

    private boolean isPortraitLayout() {
        return canRotate && !shorts
            && getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT;
    }

    private void applyLayout() {
        boolean portrait = isPortraitLayout();
        android.widget.LinearLayout.LayoutParams lp = (android.widget.LinearLayout.LayoutParams) view.getLayoutParams();
        if (portrait) {
            lp.height = Math.round(getResources().getDisplayMetrics().widthPixels * 9f / 16f);
            lp.weight = 0;
            details.setVisibility(View.VISIBLE);
            showSystemBars();
        } else {
            lp.height = android.view.ViewGroup.LayoutParams.MATCH_PARENT;
            lp.weight = 1;
            details.setVisibility(View.GONE);
            hideSystemBars();
        }
        view.setLayoutParams(lp);
        if (canRotate && !shorts) view.setFullscreenButtonState(!portrait);
        androidx.core.view.ViewCompat.requestApplyInsets(root);
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        if (root != null) applyLayout();
    }

    // Title, channel · views · date, description (shown under the video in portrait).
    private void showDetails(MediaItemFormatInfo info) {
        if (titleView == null) return;
        String title = info.getTitle();
        if (title == null || title.isEmpty()) title = getIntent().getStringExtra(EXTRA_TITLE);
        titleView.setText(title != null ? title : "");
        java.util.List<String> meta = new java.util.ArrayList<>();
        if (info.getAuthor() != null && !info.getAuthor().isEmpty()) meta.add(info.getAuthor());
        String views = viewsText(info.getViewCount());
        if (views != null) meta.add(views);
        if (info.getUploadDate() != null && !info.getUploadDate().isEmpty()) meta.add(info.getUploadDate());
        metaView.setText(android.text.TextUtils.join("  ·  ", meta));
        descView.setText(info.getDescription() != null ? info.getDescription() : "");
        details.scrollTo(0, 0);
    }

    static String viewsText(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        try {
            long n = Long.parseLong(raw.trim());
            return java.text.NumberFormat.getIntegerInstance(java.util.Locale.getDefault()).format(n) + (n == 1 ? " view" : " views");
        } catch (NumberFormatException e) {
            return raw.trim();
        }
    }

    // Fetches the streams for a video on a background thread, then plays it.
    // Only the newest request wins (fast Up / Down through Shorts).
    private int loadToken = 0;
    private void load(String videoId, int index, boolean first) {
        final int token = ++loadToken;
        new Thread(() -> {
            MediaItemFormatInfo info = null;
            String error = null;
            long t0 = android.os.SystemClock.elapsedRealtime();
            try {
                info = YouTubeServiceManager.instance().getMediaItemService().getFormatInfo(videoId);
            } catch (Throwable e) {
                Log.w(TAG, "format info failed", e);
                error = e.getMessage();
            }
            Log.i(TAG, "format info for " + videoId + " took " + (android.os.SystemClock.elapsedRealtime() - t0) + " ms");
            MediaItemFormatInfo fi = info;
            String err = error;
            runOnUiThread(() -> { if (!closed && token == loadToken) start(videoId, index, fi, err, first); });
        }, "yt-format").start();
    }

    private void start(String videoId, int index, MediaItemFormatInfo info, String error, boolean first) {
        if (info == null || info.isUnplayable()) {
            String why = info != null && info.getPlayabilityReason() != null ? info.getPlayabilityReason()
                : error != null ? error : "This video can't be played.";
            fail(why, first);
            return;
        }
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15000).setReadTimeoutMs(20000);
        // Streams must be fetched as the same YouTube client the engine used.
        MediaItemFormatInfo.ClientInfo client = info.getClientInfo();
        if (client != null && client.getUserAgent() != null) http.setUserAgent(client.getUserAgent());

        MediaSource source = null;
        String path = "none"; // logged: which kind of stream this video got
        // Captions: the DASH manifest already lists them; HLS / single-file
        // streams get them attached here.
        DefaultMediaSourceFactory withCaptions = new DefaultMediaSourceFactory(http);
        List<androidx.media3.common.MediaItem.SubtitleConfiguration> captions = captionTracks(info);
        try {
            if (info.isLive() && info.containsHlsUrl()) {
                source = new HlsMediaSource.Factory(http).createMediaSource(
                    androidx.media3.common.MediaItem.fromUri(info.getHlsManifestUrl()));
                path = "live-hls";
            } else if (info.containsDashFormats()) {
                path = "dash";
                InputStream mpd = info.createMpdStream();
                DashManifest manifest = new DashManifestParser().parse(Uri.parse("https://www.youtube.com/watch?v=" + videoId), mpd);
                source = new DashMediaSource.Factory(new DefaultDashChunkSource.Factory(http), null)
                    .createMediaSource(manifest, new androidx.media3.common.MediaItem.Builder()
                        .setUri(Uri.EMPTY).setMimeType(MimeTypes.APPLICATION_MPD).build());
            } else if (info.containsHlsUrl()) {
                path = "hls";
                source = withCaptions.createMediaSource(new androidx.media3.common.MediaItem.Builder()
                    .setUri(info.getHlsManifestUrl()).setMimeType(MimeTypes.APPLICATION_M3U8)
                    .setSubtitleConfigurations(captions).build());
            } else if (info.containsUrlFormats()) {
                List<String> urls = info.createUrlList();
                if (urls != null && !urls.isEmpty()) {
                    path = "single-file (low quality)";
                    source = withCaptions.createMediaSource(new androidx.media3.common.MediaItem.Builder()
                        .setUri(urls.get(0)).setSubtitleConfigurations(captions).build());
                }
            }
        } catch (Throwable e) {
            Log.w(TAG, "building media source failed", e);
        }
        Log.i(TAG, "stream for " + videoId + ": " + path);
        if (source == null) {
            fail(info.containsSabrFormats()
                ? "This video only comes in a format this app can't play yet."
                : "This video can't be played.", first);
            return;
        }
        // Moving to another Short: save where the old one got to, then swap players.
        if (player != null) {
            reportHistory();
            ticker.removeCallbacks(sponsorTick);
            ticker.removeCallbacks(historyTick);
            player.release();
            player = null;
        }
        segments = java.util.Collections.emptyList();
        skipped.clear();
        queueIndex = index;
        // Start high and start soon: Android's defaults assume ~1 Mbps until they've
        // measured the connection (so videos began at 360p and climbed slowly) and
        // wait for 2.5 s of video. Here quality starts as if on ~10 Mbps (drops only
        // if the connection really can't keep up) and playback begins after 1 s.
        player = new ExoPlayer.Builder(this)
            .setSeekBackIncrementMs(SEEK_MS).setSeekForwardIncrementMs(SEEK_MS)
            .setBandwidthMeter(new androidx.media3.exoplayer.upstream.DefaultBandwidthMeter.Builder(this)
                .setInitialBitrateEstimate(10_000_000L).build())
            .setLoadControl(new androidx.media3.exoplayer.DefaultLoadControl.Builder()
                .setBufferDurationsMs(15_000, 50_000, 1_000, 2_000).build())
            .build();
        if (shorts) player.setRepeatMode(androidx.media3.common.Player.REPEAT_MODE_ONE); // Shorts loop, like YouTube
        view.setPlayer(player);
        applySavedCaptions();
        // Only the viewer's own CC choice is remembered (the saved choice applied
        // above happens before this listener exists).
        player.addListener(new androidx.media3.common.Player.Listener() {
            @Override public void onTrackSelectionParametersChanged(androidx.media3.common.TrackSelectionParameters p) {
                ticker.postDelayed(() -> { if (player != null) rememberCaptions(player.getCurrentTracks()); }, 600);
            }
            // Runs after PlayerView's own listener, so this layout wins.
            @Override public void onCues(androidx.media3.common.text.CueGroup group) {
                if (view.getSubtitleView() != null) view.getSubtitleView().setCues(centredCues(group.cues));
            }
        });
        player.setMediaSource(source);
        long resumeMs = info.isLive() ? 0 : resumePosition(videoId, info.getMediaDurationMs(), first);
        if (resumeMs > 0) {
            player.seekTo(resumeMs);
            Toast.makeText(this, "Resuming from " + clock(resumeMs), Toast.LENGTH_SHORT).show();
        }
        player.prepare();
        player.play();
        this.videoId = videoId;
        this.live = info.isLive();
        showDetails(info);
        if (pausedIcon != null) pausedIcon.setVisibility(View.GONE); // a new Short starts playing
        if (!live) loadSponsorSegments(videoId);
        ticker.postDelayed(sponsorTick, SPONSOR_EVERY_MS);
        reportHistory();
        ticker.postDelayed(historyTick, HISTORY_EVERY_MS);
    }

    // Signed in: tell YouTube how far this video was watched (History + better
    // recommendations). Guests send nothing. Fire-and-forget on a background thread.
    private static final long HISTORY_EVERY_MS = 60_000;
    private final android.os.Handler ticker = new android.os.Handler(android.os.Looper.getMainLooper());
    private String videoId;
    private final Runnable historyTick = new Runnable() {
        @Override public void run() {
            if (closed) return;
            if (player != null && player.isPlaying()) reportHistory();
            ticker.postDelayed(this, HISTORY_EVERY_MS);
        }
    };

    // ── SponsorBlock ────────────────────────────────────────────────────────
    // Community-marked segments (sponsor.ajay.app, via the engine) are skipped
    // automatically: sponsors, self-promotion and "like & subscribe" reminders.
    // Intros / outros are left alone (real content). A segment is skipped once —
    // seeking back into it on purpose plays it.
    private static final long SPONSOR_EVERY_MS = 500;
    private static final java.util.Set<String> SPONSOR_CATEGORIES = new java.util.HashSet<>(java.util.Arrays.asList(
        SponsorSegment.CATEGORY_SPONSOR, SponsorSegment.CATEGORY_SELF_PROMO, SponsorSegment.CATEGORY_INTERACTION));
    private volatile List<SponsorSegment> segments = java.util.Collections.emptyList();
    private final java.util.Set<SponsorSegment> skipped = new java.util.HashSet<>();

    private void loadSponsorSegments(String id) {
        new Thread(() -> {
            try {
                List<SponsorSegment> list = YouTubeServiceManager.instance().getMediaItemService()
                    .getSponsorSegments(id, SPONSOR_CATEGORIES);
                if (list != null) segments = list;
            } catch (Throwable e) {
                Log.w(TAG, "SponsorBlock lookup failed", e); // most videos have none
            }
        }, "yt-sponsor").start();
    }

    private final Runnable sponsorTick = new Runnable() {
        @Override public void run() {
            if (closed) return;
            if (player != null && player.isPlaying()) {
                long pos = player.getCurrentPosition();
                for (SponsorSegment s : segments) {
                    if (s == null || skipped.contains(s)) continue;
                    String action = s.getAction();
                    if (action != null && !SponsorSegment.ACTION_SKIP.equals(action)) continue;
                    if (pos >= s.getStartMs() && pos < s.getEndMs() - 300) {
                        skipped.add(s);
                        player.seekTo(s.getEndMs());
                        Toast.makeText(YouTubePlayerActivity.this, skipLabel(s.getCategory()), Toast.LENGTH_SHORT).show();
                        break;
                    }
                }
            }
            ticker.postDelayed(this, SPONSOR_EVERY_MS);
        }
    };

    private static String skipLabel(String category) {
        if (SponsorSegment.CATEGORY_SELF_PROMO.equals(category)) return "Skipped self-promotion";
        if (SponsorSegment.CATEGORY_INTERACTION.equals(category)) return "Skipped subscribe reminder";
        return "Skipped sponsor";
    }

    // ── Captions ────────────────────────────────────────────────────────────
    // CC button in the controls. Turning captions on keeps them on (same
    // language) for the next videos until turned off. Slightly larger for TV.
    private static final String CAPTION_PREFS = "yt_player";
    private static final String CAPTION_LANG = "captionLang"; // "" = off

    private List<androidx.media3.common.MediaItem.SubtitleConfiguration> captionTracks(MediaItemFormatInfo info) {
        List<androidx.media3.common.MediaItem.SubtitleConfiguration> out = new java.util.ArrayList<>();
        List<MediaSubtitle> subs = info.getSubtitles();
        if (subs == null) return out;
        for (MediaSubtitle s : subs) {
            if (s == null || s.getBaseUrl() == null) continue;
            String mime = s.getMimeType() != null && s.getMimeType().startsWith("text/") ? s.getMimeType() : MimeTypes.TEXT_VTT;
            out.add(new androidx.media3.common.MediaItem.SubtitleConfiguration.Builder(Uri.parse(s.getBaseUrl()))
                .setMimeType(mime).setLanguage(s.getLanguageCode()).setLabel(s.getName()).build());
        }
        return out;
    }

    private void applySavedCaptions() {
        String lang = getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).getString(CAPTION_LANG, "");
        androidx.media3.common.TrackSelectionParameters.Builder p = player.getTrackSelectionParameters().buildUpon();
        if (lang == null || lang.isEmpty()) {
            p.setIgnoredTextSelectionFlags(androidx.media3.common.C.SELECTION_FLAG_DEFAULT | androidx.media3.common.C.SELECTION_FLAG_FORCED);
        } else {
            p.setPreferredTextLanguage(lang).setSelectUndeterminedTextLanguage(true);
        }
        player.setTrackSelectionParameters(p.build());
    }

    private void rememberCaptions(androidx.media3.common.Tracks tracks) {
        String lang = "";
        for (androidx.media3.common.Tracks.Group g : tracks.getGroups()) {
            if (g.getType() != androidx.media3.common.C.TRACK_TYPE_TEXT || !g.isSelected()) continue;
            for (int i = 0; i < g.length; i++) {
                if (g.isTrackSelected(i)) {
                    String l = g.getTrackFormat(i).language;
                    lang = l != null ? l : "und";
                }
            }
        }
        getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).edit().putString(CAPTION_LANG, lang).apply();
    }

    // ── Resume ──────────────────────────────────────────────────────────────
    // Exact position saved on this device (yt_resume prefs: videoId → "posMs,durMs,savedAt"),
    // else YouTube's own "% watched" (passed in from the card). Not for the first
    // 10 s or the last 5% / 30 s — a finished video starts from the beginning.
    static final String EXTRA_PERCENT = "percent";
    private static final String RESUME_PREFS = "yt_resume";
    private static final int RESUME_KEEP = 300;
    private boolean live;

    // YouTube's captions carry their own screen positions (often left-aligned, sometimes
    // several separate lines). Drop those and show one centred block at the bottom,
    // 90% of the picture wide, so nothing sits on or past an edge.
    private static List<Cue> centredCues(List<Cue> cues) {
        List<Cue> sorted = new java.util.ArrayList<>(cues);
        java.util.Collections.sort(sorted, (a, b) -> Float.compare(lineOf(a), lineOf(b)));
        android.text.SpannableStringBuilder text = new android.text.SpannableStringBuilder();
        for (Cue c : sorted) {
            if (c.text == null || c.text.toString().trim().isEmpty()) continue;
            if (text.length() > 0) text.append('\n');
            text.append(c.text);
        }
        if (text.length() == 0) return java.util.Collections.emptyList();
        return java.util.Collections.singletonList(new Cue.Builder()
            .setText(text)
            .setTextAlignment(android.text.Layout.Alignment.ALIGN_CENTER)
            .setSize(0.9f)
            .build());
    }

    // Top-to-bottom order of a caption line; lines without a position go last.
    private static float lineOf(Cue c) {
        if (c.line == Cue.DIMEN_UNSET) return Float.MAX_VALUE;
        if (c.lineType == Cue.LINE_TYPE_NUMBER && c.line < 0) return 1000f + c.line;
        return c.line;
    }

    private long resumePosition(String id, long durMs, boolean first) {
        long pos = 0;
        String saved = getSharedPreferences(RESUME_PREFS, MODE_PRIVATE).getString(id, null);
        if (saved != null) {
            try { pos = Long.parseLong(saved.split(",")[0]); } catch (Exception ignored) { }
        } else if (first) { // the card's "% watched" belongs to the video that was opened
            int pct = getIntent().getIntExtra(EXTRA_PERCENT, 0);
            if (pct > 0 && pct < 100 && durMs > 0) pos = durMs * pct / 100;
        }
        return worthResuming(pos, durMs) ? pos : 0;
    }

    private static boolean worthResuming(long posMs, long durMs) {
        if (posMs < 10_000) return false;
        if (durMs <= 0) return true;
        return posMs < durMs - 30_000 && posMs < durMs * 95 / 100;
    }

    private void saveResume() {
        if (player == null || videoId == null || live) return;
        long pos = player.getCurrentPosition();
        long dur = player.getDuration();
        android.content.SharedPreferences prefs = getSharedPreferences(RESUME_PREFS, MODE_PRIVATE);
        android.content.SharedPreferences.Editor ed = prefs.edit();
        if (worthResuming(pos, dur)) ed.putString(videoId, pos + "," + Math.max(0, dur) + "," + System.currentTimeMillis());
        else if (pos >= 10_000) ed.remove(videoId); // finished: next time from the start
        // Keep the list small: drop the oldest entries.
        java.util.Map<String, ?> all = prefs.getAll();
        if (all.size() > RESUME_KEEP) {
            java.util.List<java.util.Map.Entry<String, ?>> list = new java.util.ArrayList<>(all.entrySet());
            java.util.Collections.sort(list, (a, b) -> Long.compare(savedAt(a.getValue()), savedAt(b.getValue())));
            for (int i = 0; i < list.size() - RESUME_KEEP; i++) ed.remove(list.get(i).getKey());
        }
        ed.apply();
    }

    private static long savedAt(Object v) {
        try { String[] p = String.valueOf(v).split(","); return Long.parseLong(p[2]); } catch (Exception e) { return 0; }
    }

    private static String clock(long ms) {
        long s = ms / 1000, h = s / 3600, m = (s % 3600) / 60, sec = s % 60;
        return h > 0 ? String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, sec)
                     : String.format(java.util.Locale.US, "%d:%02d", m, sec);
    }

    private void reportHistory() {
        if (player == null || videoId == null) return;
        saveResume();
        float sec = Math.max(0, player.getCurrentPosition()) / 1000f;
        String id = videoId;
        new Thread(() -> {
            try {
                com.liskovsoft.mediaserviceinterfaces.ServiceManager yt = YouTubeServiceManager.instance();
                if (yt.getSignInService().isSigned()) yt.getMediaItemService().updateHistoryPosition(id, sec);
            } catch (Throwable e) {
                Log.w(TAG, "history update failed", e);
            }
        }, "yt-history").start();
    }

    // First video can't play → close. A later Short can't → say so and keep the current one.
    private void fail(String message, boolean first) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        if (first) finish();
    }

    // ── Shorts queue ────────────────────────────────────────────────────────
    static final String EXTRA_QUEUE = "queue"; // String[] of Short video ids
    static final String EXTRA_INDEX = "index";
    private String[] queue;
    private int queueIndex = 0;
    private boolean shorts = false;

    private void moveShort(int delta) {
        if (queue == null) return;
        int target = queueIndex + delta;
        if (target < 0) return;
        if (target >= queue.length) {
            Toast.makeText(this, "No more Shorts here", Toast.LENGTH_SHORT).show();
            return;
        }
        load(queue[target], target, false);
    }

    // ── Remote ──────────────────────────────────────────────────────────────
    // Videos: Left / Right = 10 s back / forward, OK = pause / play,
    //         Up / Down = open the controls (then the remote moves around them).
    // Shorts: Up / Down = previous / next Short, OK = pause / play; no controls
    //         (Left / Right do nothing) — the same feed as swiping on a phone.
    // While moving around the controls OK selects the focused button and Back
    // closes the controls; once they hide, the keys above apply again.
    private boolean navigating = false;
    private int swallowUp = -1; // a key we handled on press: also eat its release (OK clicks on release)

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (e.getAction() == KeyEvent.ACTION_UP && code == swallowUp) {
            swallowUp = -1;
            return true;
        }
        if (e.getAction() != KeyEvent.ACTION_DOWN || player == null) return super.dispatchKeyEvent(e);
        if (!view.isControllerFullyVisible()) navigating = false;

        if (code == KeyEvent.KEYCODE_BACK && navigating) {
            view.hideController();
            navigating = false;
            return handled(code);
        }
        if (shorts && (code == KeyEvent.KEYCODE_MEDIA_NEXT || code == KeyEvent.KEYCODE_MEDIA_PREVIOUS)) {
            moveShort(code == KeyEvent.KEYCODE_MEDIA_NEXT ? 1 : -1);
            return handled(code);
        }
        if (navigating) return super.dispatchKeyEvent(e);

        switch (code) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (e.getRepeatCount() == 0) {
                    if (shorts) togglePause();
                    else if (player.isPlaying()) player.pause(); else player.play();
                }
                return handled(code);
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                if (shorts) return handled(code); // no controls in Shorts
                if (code == KeyEvent.KEYCODE_DPAD_LEFT) player.seekBack(); else player.seekForward();
                view.showController(); // shows where you are; keys still seek until Up / Down
                return handled(code);
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (!shorts) return openControls(code);
                if (e.getRepeatCount() == 0) moveShort(code == KeyEvent.KEYCODE_DPAD_DOWN ? 1 : -1);
                return handled(code);
            default:
                return super.dispatchKeyEvent(e);
        }
    }

    private boolean openControls(int code) {
        view.showController(); // focus lands on play / pause
        navigating = true;
        return handled(code);
    }

    private boolean handled(int code) {
        swallowUp = code;
        return true;
    }

    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // Portrait on a phone: status and navigation bars stay visible (light icons on black).
    private void showSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (player != null) { reportHistory(); player.pause(); }
    }

    @Override
    protected void onDestroy() {
        closed = true;
        ticker.removeCallbacksAndMessages(null);
        if (player != null) { player.release(); player = null; }
        super.onDestroy();
    }
}
