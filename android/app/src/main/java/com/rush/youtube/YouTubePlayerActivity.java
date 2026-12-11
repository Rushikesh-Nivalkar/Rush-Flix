// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import com.google.android.exoplayer2.C;
import com.google.android.exoplayer2.DefaultLoadControl;
import com.google.android.exoplayer2.DefaultRenderersFactory;
import com.google.android.exoplayer2.ExoPlaybackException;
import com.google.android.exoplayer2.ExoPlayerFactory;
import com.google.android.exoplayer2.Format;
import com.google.android.exoplayer2.Player;
import com.google.android.exoplayer2.SimpleExoPlayer;
import com.google.android.exoplayer2.analytics.AnalyticsListener;
import com.google.android.exoplayer2.source.MediaSource;
import com.google.android.exoplayer2.source.MediaSourceEventListener;
import com.google.android.exoplayer2.source.MergingMediaSource;
import com.google.android.exoplayer2.source.ExtractorMediaSource;
import com.google.android.exoplayer2.source.SingleSampleMediaSource;
import com.google.android.exoplayer2.source.dash.DashMediaSource;
import com.google.android.exoplayer2.source.dash.DefaultDashChunkSource;
import com.google.android.exoplayer2.source.dash.manifest.DashManifestParser2;
import com.google.android.exoplayer2.source.hls.HlsMediaSource;
import com.google.android.exoplayer2.source.sabr.DefaultSabrChunkSource;
import com.google.android.exoplayer2.source.sabr.SabrMediaSource;
import com.google.android.exoplayer2.source.sabr.manifest.SabrManifestParser;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.PoTokenError;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.SabrBackoffError;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.SabrReloadPlayerError;
import com.google.android.exoplayer2.text.Cue;
import com.google.android.exoplayer2.trackselection.AdaptiveTrackSelection;
import com.google.android.exoplayer2.trackselection.DefaultTrackSelector;
import com.google.android.exoplayer2.trackselection.MappingTrackSelector;
import com.google.android.exoplayer2.trackselection.TrackSelection;
import com.google.android.exoplayer2.ui.PlayerView;
import com.google.android.exoplayer2.ui.TrackSelectionDialogBuilder;
import com.google.android.exoplayer2.upstream.DataSource;
import com.google.android.exoplayer2.upstream.DefaultBandwidthMeter;
import com.google.android.exoplayer2.upstream.DefaultHttpDataSourceFactory;
import com.google.android.exoplayer2.upstream.ResolvingDataSource;
import com.google.android.exoplayer2.util.MimeTypes;
import com.liskovsoft.mediaserviceinterfaces.data.MediaItemFormatInfo;
import com.liskovsoft.mediaserviceinterfaces.data.MediaSubtitle;
import com.liskovsoft.youtubeapi.service.YouTubeServiceManager;
import java.util.List;

// Full-screen YouTube player. Streams come straight from YouTube via SmartTube's
// engine (YouTubeBridge) and play in SmartTube's own player (its ExoPlayer 2.10
// with SABR, YouTube's HD stream format) — the player never sees an ad.
// Remote keys: see "Remote" below. Shorts get a queue (Up / Down = next / previous).
public class YouTubePlayerActivity extends AppCompatActivity implements PlaybackService.Controls {
    static final String EXTRA_VIDEO_ID = "videoId";
    static final String EXTRA_TITLE = "title";
    private static final String TAG = "YouTubePlayer";
    private static final long SEEK_MS = 10_000;

    private PlayerView view;
    private SimpleExoPlayer player;
    private DefaultTrackSelector trackSelector;
    private volatile boolean closed = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // A TV always plays landscape, whatever the app's manifest allows (both apps let
        // the player turn with a phone now). canRotate below then stays false on a TV.
        if (isTv()) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        view = new PlayerView(this);
        view.setKeepScreenOn(true);
        view.setControllerShowTimeoutMs(3500);
        view.setBackgroundColor(0xFF000000);
        view.setRewindIncrementMs((int) SEEK_MS);
        view.setFastForwardIncrementMs((int) SEEK_MS);
        view.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        final com.google.android.exoplayer2.ui.SubtitleView subs = view.getSubtitleView();
        if (subs != null) {
            // Size is a fraction of the picture height, so it scales with every screen.
            // Ignore the stream's own font sizes so captions never come out huge.
            subs.setApplyEmbeddedFontSizes(false);
            subs.setFractionalTextSize(0.045f);
            subs.setBottomPaddingFraction(0.10f);
        }
        // Controls hidden again → the remote goes back to seek / pause / next-Short.
        // The CC / fullscreen buttons show and hide with the controls.
        view.setControllerVisibilityListener(visibility -> {
            if (visibility != View.VISIBLE) navigating = false;
            if (buttons != null) buttons.setVisibility(visibility);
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
        // One player at a time: a video still playing in the floating window (or in
        // the background) makes way for the one just opened.
        YouTubePlayerActivity older = current.get();
        if (older != null && older != this && !older.isFinishing()) older.finish();
        current = new java.lang.ref.WeakReference<>(this);

        StreamCache.warmUp(); // normally already done when the app started (YouTubeBridge)
        buildLayout();
        load(videoId, queueIndex, true);
    }

    // ── Layout ──────────────────────────────────────────────────────────────
    // Landscape: the video fills the screen (always on a TV: onCreate locks it).
    // Portrait (a phone — Rush-Tube and Rush Flix both let the player rotate since
    // core 2.2.0): the video at the top in 16:9, the title, channel,
    // views and description below; the fullscreen button or turning the phone
    // switches to landscape. Shorts fill the screen either way.
    private android.widget.LinearLayout root;
    private android.widget.FrameLayout videoFrame;
    private android.widget.LinearLayout buttons; // CC (+ fullscreen on a phone), top right, with the controls
    private FullscreenIcon fullscreenIcon;
    private android.widget.ScrollView details;
    private android.widget.TextView titleView, metaView, descView;
    private boolean canRotate;

    private void buildLayout() {
        int req = getRequestedOrientation();
        canRotate = !isTv()
            && req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            && req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
            && req != android.content.pm.ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE;
        float dp = getResources().getDisplayMetrics().density;

        root = new android.widget.LinearLayout(this);
        root.setOrientation(android.widget.LinearLayout.VERTICAL);
        root.setBackgroundColor(0xFF000000);
        videoFrame = new android.widget.FrameLayout(this);
        videoFrame.addView(view, new android.widget.FrameLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        root.addView(videoFrame, new android.widget.LinearLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));

        if (!shorts) {
            buttons = new android.widget.LinearLayout(this);
            buttons.setOrientation(android.widget.LinearLayout.HORIZONTAL);
            buttons.setVisibility(View.GONE);
            int pad = Math.round(8 * dp);
            buttons.setPadding(pad, pad, pad, pad);
            buttons.addView(ccButton(dp));
            if (canRotate) {
                fullscreenIcon = new FullscreenIcon(this);
                styleButton(fullscreenIcon, dp);
                fullscreenIcon.setContentDescription("Full screen");
                fullscreenIcon.setOnClickListener(v -> toggleFullscreen());
                buttons.addView(fullscreenIcon, new android.widget.LinearLayout.LayoutParams(Math.round(44 * dp), Math.round(44 * dp)));
            }
            videoFrame.addView(buttons, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                android.view.Gravity.TOP | android.view.Gravity.END));
        }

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
        else setupDoubleTap(dp);
        // Phone perks: picture-in-picture and background play, on any phone (RushTube,
        // and Rush Flix on a phone). Never on a TV.
        boolean tv = isTv();
        allowPip = !tv && android.os.Build.VERSION.SDK_INT >= 26
            && getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_PICTURE_IN_PICTURE);
        allowBackground = !tv && PlaybackService.available(this);
        if (allowPip && buttons != null) buttons.addView(minimizeButton(), 0);
        // Back on a phone: the video shrinks into a floating window over the app
        // (keep browsing while it plays), like YouTube. Shorts / TV: Back closes.
        getOnBackPressedDispatcher().addCallback(this, new androidx.activity.OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                if (minimize()) return;
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
        if (allowBackground && android.os.Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
                && !getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).getBoolean("askedNotify", false)) {
            // Once: the Play / Pause notification for background play needs it.
            getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).edit().putBoolean("askedNotify", true).apply();
            requestPermissions(new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 1);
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

    // Phone: the fullscreen button flips between the two layouts.
    private void toggleFullscreen() {
        boolean full = !isPortraitLayout(); // currently landscape → go back to portrait
        setRequestedOrientation(full
            ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        // Back to following the phone's rotation once it's held that way.
        ticker.postDelayed(() -> { if (!closed) setRequestedOrientation(
            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_USER); }, 2500);
    }

    private android.widget.TextView ccButton(float dp) {
        android.widget.TextView cc = new android.widget.TextView(this);
        cc.setText("CC");
        cc.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 15);
        cc.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        cc.setTextColor(0xFFFFFFFF);
        cc.setGravity(android.view.Gravity.CENTER);
        cc.setContentDescription("Captions");
        styleButton(cc, dp);
        cc.setOnClickListener(v -> showCaptionPicker());
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(Math.round(56 * dp), Math.round(44 * dp));
        lp.setMarginEnd(Math.round(8 * dp));
        cc.setLayoutParams(lp);
        return cc;
    }

    // Round dark button; a white ring when focused (TV remote).
    private static void styleButton(View b, float dp) {
        android.graphics.drawable.GradientDrawable normal = new android.graphics.drawable.GradientDrawable();
        normal.setColor(0x99000000);
        normal.setCornerRadius(22 * dp);
        android.graphics.drawable.GradientDrawable focused = new android.graphics.drawable.GradientDrawable();
        focused.setColor(0xCC000000);
        focused.setCornerRadius(22 * dp);
        focused.setStroke(Math.round(2 * dp), 0xFFFFFFFF);
        android.graphics.drawable.StateListDrawable bg = new android.graphics.drawable.StateListDrawable();
        bg.addState(new int[] { android.R.attr.state_focused }, focused);
        bg.addState(new int[] { android.R.attr.state_pressed }, focused);
        bg.addState(new int[] { }, normal);
        b.setBackground(bg);
        b.setFocusable(true);
        b.setClickable(true);
    }

    // Four corner brackets (enter full screen) or inward ones (exit).
    private static final class FullscreenIcon extends View {
        private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        boolean exit;
        FullscreenIcon(android.content.Context c) {
            super(c);
            p.setColor(0xFFFFFFFF);
            p.setStyle(android.graphics.Paint.Style.STROKE);
            p.setStrokeCap(android.graphics.Paint.Cap.SQUARE);
        }
        @Override protected void onDraw(android.graphics.Canvas c) {
            float w = getWidth(), h = getHeight(), s = Math.min(w, h);
            p.setStrokeWidth(s * 0.07f);
            float l = (w - s * 0.44f) / 2, t = (h - s * 0.44f) / 2, r = l + s * 0.44f, b = t + s * 0.44f, k = s * 0.14f;
            float[][] corners = { { l, t, 1, 1 }, { r, t, -1, 1 }, { l, b, 1, -1 }, { r, b, -1, -1 } };
            for (float[] q : corners) {
                float x = q[0], y = q[1], dx = q[2] * k, dy = q[3] * k;
                if (exit) { x += dx; y += dy; dx = -dx; dy = -dy; }
                c.drawLine(x, y, x + dx, y, p);
                c.drawLine(x, y, x, y + dy, p);
            }
        }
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
        Log.i(TAG, "details: title " + (title != null ? title.length() : -1) + " chars, author "
            + (info.getAuthor() != null) + ", description " + (info.getDescription() != null ? info.getDescription().length() : -1)
            + " chars, portrait " + isPortraitLayout() + ", details shown " + (details.getVisibility() == View.VISIBLE));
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
        // YouTube's TV answer (the SABR streams) often leaves these out: fetch them
        // separately, as SmartTube does.
        if (info.getTitle() == null || info.getAuthor() == null || info.getDescription() == null) loadMetadata(info.getVideoId());
    }

    private void loadMetadata(String id) {
        if (id == null) return;
        new Thread(() -> {
            com.liskovsoft.mediaserviceinterfaces.data.MediaItemMetadata m = null;
            try {
                m = YouTubeServiceManager.instance().getMediaItemService().getMetadata(id);
            } catch (Throwable e) {
                Log.w(TAG, "video details lookup failed", e);
            }
            if (m == null) return;
            final com.liskovsoft.mediaserviceinterfaces.data.MediaItemMetadata md = m;
            runOnUiThread(() -> {
                if (closed || !id.equals(videoId) || titleView == null) return;
                if (md.getTitle() != null && !md.getTitle().isEmpty()) titleView.setText(md.getTitle());
                java.util.List<String> meta = new java.util.ArrayList<>();
                if (md.getAuthor() != null && !md.getAuthor().isEmpty()) meta.add(md.getAuthor());
                String views = viewsText(md.getViewCount());
                if (views != null) meta.add(views);
                if (md.getPublishedDate() != null && !md.getPublishedDate().isEmpty()) meta.add(md.getPublishedDate());
                if (!meta.isEmpty()) metaView.setText(android.text.TextUtils.join("  ·  ", meta));
                if (md.getDescription() != null && !md.getDescription().isEmpty()) descView.setText(md.getDescription());
                Log.i(TAG, "details from metadata: title " + (md.getTitle() != null) + ", description "
                    + (md.getDescription() != null ? md.getDescription().length() : -1) + " chars");
                if (allowBackground) PlaybackService.update(this); // the notification shows the title
            });
        }, "yt-details").start();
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

    // ── Shorts ──────────────────────────────────────────────────────────────
    // One behaviour everywhere, no player controls:
    //   phone: swipe up = next Short, swipe down = previous, tap = pause / play
    //   TV:    Down = next, Up = previous, OK = pause / play (dispatchKeyEvent)
    // A play icon shows in the middle while paused.
    private android.widget.ImageView pausedIcon;

    private void togglePause() {
        if (player == null) return;
        player.setPlayWhenReady(!player.getPlayWhenReady());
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

    // ── Double tap to seek (phones / tablets, not Shorts) ───────────────────
    // Double tap the left / right part of the video = 10 s back / forward; each
    // further quick tap there adds 10 s. The first tap still reaches the player (it
    // shows the controls); the repeats are ours. Buttons on the controls take their
    // own taps first, so this only sees taps on the picture.
    private static final long DOUBLE_TAP_MS = 400;
    private static final float SIDE_ZONE = 0.35f;
    private long tapAt = 0;
    private int tapSide = 0;
    private boolean tapSwallow = false;
    private long tapTotalMs = 0;
    private android.widget.TextView seekBubble;
    private final Runnable hideSeekBubble = () -> { if (seekBubble != null) seekBubble.setVisibility(View.GONE); };

    private void setupDoubleTap(float dp) {
        seekBubble = text(18, 0xFFFFFFFF, false);
        seekBubble.setPadding(Math.round(18 * dp), Math.round(10 * dp), Math.round(18 * dp), Math.round(10 * dp));
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(0x99000000);
        bg.setCornerRadius(24 * dp);
        seekBubble.setBackground(bg);
        seekBubble.setVisibility(View.GONE);
        view.getOverlayFrameLayout().addView(seekBubble, new android.widget.FrameLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT, android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
            android.view.Gravity.CENTER_VERTICAL | android.view.Gravity.START));
        final int margin = Math.round(56 * dp);
        view.setOnTouchListener((v, e) -> {
            int act = e.getActionMasked();
            if (act == android.view.MotionEvent.ACTION_DOWN) {
                int side = 0;
                if (player != null && !inPip() && v.getWidth() > 0) {
                    float fx = e.getX() / v.getWidth();
                    side = fx < SIDE_ZONE ? -1 : fx > 1f - SIDE_ZONE ? 1 : 0;
                }
                long now = e.getEventTime();
                boolean again = side != 0 && side == tapSide && now - tapAt < DOUBLE_TAP_MS;
                if (!again) tapTotalMs = 0;
                tapAt = now;
                tapSide = side;
                if (!again) { tapSwallow = false; return false; }
                tapSwallow = true;
                tapTotalMs += SEEK_MS;
                seekBy(side * SEEK_MS);
                android.widget.FrameLayout.LayoutParams lp =
                    (android.widget.FrameLayout.LayoutParams) seekBubble.getLayoutParams();
                lp.gravity = android.view.Gravity.CENTER_VERTICAL
                    | (side < 0 ? android.view.Gravity.START : android.view.Gravity.END);
                lp.leftMargin = lp.rightMargin = margin;
                seekBubble.setLayoutParams(lp);
                long s = tapTotalMs / 1000;
                seekBubble.setText(side < 0 ? "⏪  " + s + " s" : s + " s  ⏩");
                seekBubble.setVisibility(View.VISIBLE);
                seekBubble.removeCallbacks(hideSeekBubble);
                seekBubble.postDelayed(hideSeekBubble, 700);
                return true;
            }
            if (tapSwallow) {
                if (act == android.view.MotionEvent.ACTION_UP || act == android.view.MotionEvent.ACTION_CANCEL) {
                    tapSwallow = false;
                }
                return true;
            }
            return false;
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
        return canRotate && !shorts && !inPip()
            && getResources().getConfiguration().orientation == android.content.res.Configuration.ORIENTATION_PORTRAIT;
    }

    private void applyLayout() {
        boolean portrait = isPortraitLayout();
        android.widget.LinearLayout.LayoutParams lp = (android.widget.LinearLayout.LayoutParams) videoFrame.getLayoutParams();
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
        videoFrame.setLayoutParams(lp);
        if (fullscreenIcon != null) {
            fullscreenIcon.exit = !portrait;
            fullscreenIcon.setContentDescription(portrait ? "Full screen" : "Exit full screen");
            fullscreenIcon.invalidate();
        }
        androidx.core.view.ViewCompat.requestApplyInsets(root);
    }

    // Gets the streams for a video (StreamCache: often already fetched, or being
    // fetched since play was pressed), then plays it. Only the newest request
    // wins (fast Up / Down through Shorts).
    private int loadToken = 0;
    private long loadStartedAt;
    private long resumeOverrideMs = -1; // set when an error reload restarts the same video
    private void load(String videoId, int index, boolean first) {
        final int token = ++loadToken;
        loadStartedAt = android.os.SystemClock.elapsedRealtime();
        if (shorts) StreamCache.keepOnly(neighbours(index)); // skipped-past Shorts aren't fetched
        final java.util.concurrent.Future<MediaItemFormatInfo> streams = StreamCache.get(videoId);
        new Thread(() -> {
            MediaItemFormatInfo info = null;
            String error = null;
            try {
                info = streams.get(45, java.util.concurrent.TimeUnit.SECONDS);
            } catch (java.util.concurrent.ExecutionException e) {
                Log.w(TAG, "format info failed", e.getCause());
                error = e.getCause() != null ? e.getCause().getMessage() : null;
            } catch (Throwable e) {
                Log.w(TAG, "format info failed", e);
                error = e instanceof java.util.concurrent.TimeoutException ? "YouTube took too long to answer." : e.getMessage();
            }
            if (info == null || info.isUnplayable()) StreamCache.forget(videoId);
            Log.i(TAG, "streams ready for " + videoId + " after " + (android.os.SystemClock.elapsedRealtime() - loadStartedAt) + " ms");
            MediaItemFormatInfo fi = info;
            String err = error;
            runOnUiThread(() -> { if (!closed && token == loadToken) start(videoId, index, fi, err, first); });
        }, "yt-format").start();
    }

    // The Short at index and the ones either side of it.
    private java.util.List<String> neighbours(int index) {
        java.util.List<String> ids = new java.util.ArrayList<>(3);
        for (int i = index - 1; i <= index + 1; i++) if (queue != null && i >= 0 && i < queue.length) ids.add(queue[i]);
        return ids;
    }

    // Shorts: fetch the next (first) and previous Short while this one plays.
    private void prefetchNeighbours(int index) {
        if (!shorts || queue == null) return;
        if (index - 1 >= 0) StreamCache.prefetch(queue[index - 1]);
        if (index + 1 < queue.length) StreamCache.prefetch(queue[index + 1]); // newest request goes first
    }

    // One player for the whole screen: reused from Short to Short (building a new
    // one each time also restarted the video decoder).
    private DefaultBandwidthMeter bandwidth;
    private void createPlayer() {
        // Start high and start soon: the default assumes ~1 Mbps until it has
        // measured the connection (videos began at 360p and climbed slowly) and
        // waits for 2.5 s of video. Here quality starts as if on ~10 Mbps (drops only
        // if the connection really can't keep up) and playback begins after 1 s.
        bandwidth = new DefaultBandwidthMeter.Builder(this).setInitialBitrateEstimate(10_000_000L).build();
        trackSelector = new DefaultTrackSelector(new AdaptiveTrackSelection.Factory());
        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 50_000, 1_000, 2_000).createDefaultLoadControl();
        player = ExoPlayerFactory.newSimpleInstance(this, new DefaultRenderersFactory(this), trackSelector,
            loadControl, null, bandwidth);
        if (shorts) player.setRepeatMode(Player.REPEAT_MODE_ONE); // Shorts loop, like YouTube
        // Pauses for calls / other apps' audio and resumes after, like any media app.
        player.setAudioAttributes(new com.google.android.exoplayer2.audio.AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA).setContentType(C.CONTENT_TYPE_MOVIE).build(), true);
        view.setPlayer(player);
        applySavedCaptions();
        // Runs after PlayerView's own caption output, so this layout wins.
        player.addTextOutput(cues -> {
            if (view.getSubtitleView() != null) view.getSubtitleView().setCues(centredCues(cues));
        });
        player.addVideoListener(new com.google.android.exoplayer2.video.VideoListener() {
            @Override public void onRenderedFirstFrame() {
                Log.i(TAG, "first frame of " + videoId + " after " + (android.os.SystemClock.elapsedRealtime() - loadStartedAt) + " ms");
            }
        });
        player.addListener(new Player.EventListener() {
            @Override public void onPlayerError(ExoPlaybackException error) { recover(error); }
            @Override public void onPlayerStateChanged(boolean playWhenReady, int state) {
                updatePip();
                if (allowBackground) PlaybackService.update(YouTubePlayerActivity.this);
                if (!screenOn() || floating) {
                    Log.i(TAG, "state " + (state == Player.STATE_BUFFERING ? "loading" : state == Player.STATE_READY ? "ready"
                        : state == Player.STATE_ENDED ? "ended" : "idle") + ", play " + playWhenReady
                        + (screenOn() ? "" : " (screen off)"));
                }
                ticker.removeCallbacks(stallCheck);
                if (playWhenReady && state == Player.STATE_BUFFERING) ticker.postDelayed(stallCheck, STALL_MS);
            }
            @Override public void onTracksChanged(com.google.android.exoplayer2.source.TrackGroupArray groups,
                    com.google.android.exoplayer2.trackselection.TrackSelectionArray selections) {
                pickOriginalAudio();
            }
        });
        // Logged for diagnosis: every quality the player picks (and its bandwidth
        // estimate), and the real download speed of each video piece.
        player.addAnalyticsListener(new AnalyticsListener() {
            @Override public void onDecoderInputFormatChanged(EventTime t, int trackType, Format f) {
                if (trackType == C.TRACK_TYPE_AUDIO) Log.i(TAG, "audio " + f.language + " " + (f.bitrate / 1000) + " kbps");
                if (trackType != C.TRACK_TYPE_VIDEO) return;
                Log.i(TAG, "quality " + f.height + "p " + f.codecs + " " + (f.bitrate / 1000) + " kbps (estimate "
                    + (bandwidth.getBitrateEstimate() / 1000) + " kbps)");
            }
            @Override public void onLoadCompleted(EventTime t, MediaSourceEventListener.LoadEventInfo load,
                    MediaSourceEventListener.MediaLoadData data) {
                if (data.trackType != C.TRACK_TYPE_VIDEO || load.loadDurationMs <= 0) return;
                Log.i(TAG, "video piece " + (load.bytesLoaded / 1024) + " KB in " + load.loadDurationMs + " ms = "
                    + (load.bytesLoaded * 8 / load.loadDurationMs) + " kbps"
                    + (data.trackFormat != null ? " (" + data.trackFormat.height + "p)" : ""));
            }
        });
    }

    private void start(String videoId, int index, MediaItemFormatInfo info, String error, boolean first) {
        if (info == null || info.isUnplayable()) {
            String why = info != null && info.getPlayabilityReason() != null ? info.getPlayabilityReason()
                : error != null ? error : "This video can't be played.";
            fail(why, first);
            return;
        }
        // Streams must be fetched as the same YouTube client the engine used.
        MediaItemFormatInfo.ClientInfo client = info.getClientInfo();
        String ua = client != null && client.getUserAgent() != null ? client.getUserAgent() : "Mozilla/5.0";
        DataSource.Factory http = new DefaultHttpDataSourceFactory(ua, null, 15_000, 20_000, true);

        MediaSource source = null;
        String path = "none"; // logged: which kind of stream this video got
        try {
            if (info.isLive() && info.containsHlsUrl()) {
                source = new HlsMediaSource.Factory(http).createMediaSource(Uri.parse(info.getHlsManifestUrl()));
                path = "live-hls";
            } else if (info.containsSabrFormats()) {
                // YouTube's HD format (what SmartTube plays). SABR answers fast when healthy:
                // a short read timeout lets it switch servers before the buffer runs dry.
                DataSource.Factory sabrHttp = new DefaultHttpDataSourceFactory(ua, null, 15_000, 4_000, true);
                source = new SabrMediaSource.Factory(new DefaultSabrChunkSource.Factory(sabrHttp, 1), null)
                    .setLoadErrorHandlingPolicy(new SabrErrorPolicy())
                    .createMediaSource(new SabrManifestParser().parse(info));
                path = "sabr";
            } else if (info.containsDashFormats()) {
                source = new DashMediaSource.Factory(new DefaultDashChunkSource.Factory(withPoToken(http, info), 1), null)
                    .setLoadErrorHandlingPolicy(new DashErrorPolicy())
                    .createMediaSource(new DashManifestParser2().parse(info));
                path = "dash";
            } else if (info.containsHlsUrl()) {
                source = withCaptions(new HlsMediaSource.Factory(http).createMediaSource(Uri.parse(info.getHlsManifestUrl())), http, info);
                path = "hls";
            } else if (info.containsUrlFormats()) {
                List<String> urls = info.createUrlList();
                if (urls != null && !urls.isEmpty()) {
                    DataSource.Factory src = withPoToken(http, info);
                    source = withCaptions(new ExtractorMediaSource.Factory(src).createMediaSource(Uri.parse(urls.get(0))), src, info);
                    path = "single-file (low quality)";
                }
            }
        } catch (Throwable e) {
            Log.w(TAG, "building media source failed", e);
        }
        Log.i(TAG, "stream for " + videoId + ": " + path + " (sabr " + info.containsSabrFormats() + ", dash "
            + info.containsDashFormats() + ", hls " + info.containsHlsUrl() + ")");
        if (source == null) {
            fail("This video can't be played.", first);
            return;
        }
        // Moving to another Short: save where the old one got to, then reuse the player.
        if (player != null) {
            if (!videoId.equals(this.videoId)) reportHistory();
            ticker.removeCallbacks(sponsorTick);
            ticker.removeCallbacks(historyTick);
            player.stop(true);
        } else {
            createPlayer();
        }
        if (!videoId.equals(this.videoId)) {
            segments = java.util.Collections.emptyList();
            skipped.clear();
            fixAttempts = 0;
            stallReloads = 0;
        }
        queueIndex = index;
        long resumeMs;
        if (resumeOverrideMs >= 0) {
            resumeMs = resumeOverrideMs; // an error reload: carry on where it stopped
            resumeOverrideMs = -1;
        } else {
            resumeMs = info.isLive() ? 0 : resumePosition(videoId, info.getMediaDurationMs(), first);
            if (resumeMs > 0) Toast.makeText(this, "Resuming from " + clock(resumeMs), Toast.LENGTH_SHORT).show();
        }
        player.prepare(source, true, true);
        if (resumeMs > 0) player.seekTo(resumeMs);
        player.setPlayWhenReady(true);
        this.videoId = videoId;
        this.live = info.isLive();
        showDetails(info);
        if (allowBackground) PlaybackService.start(this, this);
        updatePip();
        if (pausedIcon != null) pausedIcon.setVisibility(View.GONE); // a new Short starts playing
        if (!live) loadSponsorSegments(videoId);
        ticker.postDelayed(sponsorTick, SPONSOR_EVERY_MS);
        reportHistory();
        ticker.postDelayed(historyTick, HISTORY_EVERY_MS);
        prefetchNeighbours(index);
    }

    // DASH / single-file streams: YouTube's video servers want the engine's proof-
    // of-origin token on every request ("pot"). (SABR sends it itself.)
    private static DataSource.Factory withPoToken(DataSource.Factory http, MediaItemFormatInfo info) {
        final String pot = info.getPoToken();
        if (pot == null || pot.isEmpty()) return http;
        return new ResolvingDataSource.Factory(http, new ResolvingDataSource.Resolver() {
            @Override public com.google.android.exoplayer2.upstream.DataSpec resolveDataSpec(
                    com.google.android.exoplayer2.upstream.DataSpec spec) {
                Uri u = spec.uri;
                String host = u.getHost();
                if (host != null && host.endsWith("googlevideo.com") && u.getQueryParameter("pot") == null) {
                    return spec.withUri(u.buildUpon().appendQueryParameter("pot", pot).build());
                }
                return spec;
            }
        });
    }

    // HLS / single-file streams: YouTube's caption files added as extra tracks.
    // (SABR and DASH streams already list them.)
    private MediaSource withCaptions(MediaSource video, DataSource.Factory http, MediaItemFormatInfo info) {
        List<MediaSubtitle> subs = info.getSubtitles();
        if (subs == null || subs.isEmpty()) return video;
        List<MediaSource> all = new java.util.ArrayList<>();
        all.add(video);
        SingleSampleMediaSource.Factory factory = new SingleSampleMediaSource.Factory(http);
        int n = 0;
        for (MediaSubtitle s : subs) {
            if (s == null || s.getBaseUrl() == null) continue;
            String mime = s.getMimeType() != null && s.getMimeType().startsWith("text/") ? s.getMimeType() : MimeTypes.TEXT_VTT;
            Format f = Format.createTextSampleFormat("cc" + (n++), mime, 0, s.getLanguageCode(), null);
            all.add(factory.createMediaSource(Uri.parse(s.getBaseUrl()), f, C.TIME_UNSET));
        }
        return new MergingMediaSource(all.toArray(new MediaSource[0]));
    }

    // ── Audio language ──────────────────────────────────────────────────────
    // Many videos now carry extra audio tracks: dubbed and AI-dubbed voices in
    // other languages. Like YouTube (and SmartTube), play the creator's ORIGINAL
    // audio. The engine labels each track "<lang> (original | dubbed | dubbed-auto
    // | descriptive)"; without a choice the player took whichever came first.
    private void pickOriginalAudio() {
        if (player == null || trackSelector == null) return;
        MappingTrackSelector.MappedTrackInfo mapped = trackSelector.getCurrentMappedTrackInfo();
        if (mapped == null) return;
        int r = -1;
        for (int i = 0; i < mapped.getRendererCount(); i++) if (mapped.getRendererType(i) == C.TRACK_TYPE_AUDIO) { r = i; break; }
        if (r < 0) return;
        com.google.android.exoplayer2.source.TrackGroupArray groups = mapped.getTrackGroups(r);
        int original = -1;
        java.util.List<Integer> tracks = new java.util.ArrayList<>();
        boolean others = false; // any non-original language present?
        for (int g = 0; g < groups.length; g++) {
            for (int t = 0; t < groups.get(g).length; t++) {
                String lang = groups.get(g).getFormat(t).language;
                boolean orig = lang != null && lang.contains("original");
                if (orig && (original < 0 || original == g)) { original = g; tracks.add(t); }
                else if (!orig && lang != null) others = true;
            }
        }
        if (original < 0 || !others) return; // no dubs: nothing to choose
        int[] picked = new int[tracks.size()];
        for (int i = 0; i < picked.length; i++) picked[i] = tracks.get(i);
        DefaultTrackSelector.SelectionOverride current = trackSelector.getParameters().getSelectionOverride(r, groups);
        if (current != null && current.groupIndex == original && current.length == picked.length) return;
        TrackSelection now = player.getCurrentTrackSelections().get(r);
        if (current == null && now != null && now.getTrackGroup() == groups.get(original)
                && now.getSelectedFormat() != null && now.getSelectedFormat().language != null
                && now.getSelectedFormat().language.contains("original")
                && groups.get(original).length == picked.length) return; // already the original
        Log.i(TAG, "audio: original track (" + groups.get(original).getFormat(picked[0]).language + ")");
        trackSelector.setParameters(trackSelector.buildUponParameters()
            .setSelectionOverride(r, groups, new DefaultTrackSelector.SelectionOverride(original, picked)));
    }

    // ── Errors ──────────────────────────────────────────────────────────────
    // As SmartTube does: a SABR server asking for a fresh answer, backing off or
    // rejecting the token → fix that in the engine and reload the video where it
    // stopped (a few tries per video). Anything else: try another YouTube client.
    private static final int MAX_FIX_ATTEMPTS = 3;
    private int fixAttempts = 0;

    private void recover(ExoPlaybackException error) {
        String id = videoId;
        if (id == null || closed) return;
        Throwable cause = error;
        Throwable sabr = null;
        while (cause != null) {
            if (cause instanceof SabrReloadPlayerError || cause instanceof SabrBackoffError || cause instanceof PoTokenError) { sabr = cause; break; }
            cause = cause.getCause();
        }
        Log.w(TAG, "playback error (attempt " + (fixAttempts + 1) + "): " + error + (sabr != null ? " / " + sabr : ""));
        if (++fixAttempts > MAX_FIX_ATTEMPTS) {
            fail("This video can't be played right now.", false);
            return;
        }
        com.liskovsoft.mediaserviceinterfaces.ServiceManager yt = YouTubeServiceManager.instance();
        try {
            if (sabr instanceof SabrReloadPlayerError) {
                yt.reloadPlayerResponse(id, ((SabrReloadPlayerError) sabr).reloadPlaybackToken);
            } else if (sabr instanceof PoTokenError) {
                yt.switchNextClient();
            } else if (sabr instanceof SabrBackoffError || fixAttempts == 1) {
                yt.invalidateFormatCache();
            } else {
                yt.switchNextClient();
            }
        } catch (Throwable e) {
            Log.w(TAG, "error fix failed", e);
        }
        StreamCache.forget(id);
        resumeOverrideMs = player != null && !live ? Math.max(0, player.getCurrentPosition()) : 0;
        load(id, queueIndex, false);
    }

    // Stuck loading for 20 s while meant to play (e.g. the stream's link went stale
    // with the phone locked): reload the video where it stopped, a few times at most.
    private static final long STALL_MS = 20_000;
    private int stallReloads = 0;
    private final Runnable stallCheck = new Runnable() {
        @Override public void run() {
            if (closed || player == null || videoId == null) return;
            if (!player.getPlayWhenReady() || player.getPlaybackState() != Player.STATE_BUFFERING) return;
            if (++stallReloads > 3) { Log.w(TAG, "still stuck loading: giving up reloads"); return; }
            Log.w(TAG, "stuck loading for " + (STALL_MS / 1000) + " s at " + (player.getCurrentPosition() / 1000)
                + " s" + (screenOn() ? "" : " (screen off)") + ": reloading");
            try { YouTubeServiceManager.instance().invalidateFormatCache(); } catch (Throwable ignored) { }
            StreamCache.forget(videoId);
            resumeOverrideMs = !live ? Math.max(0, player.getCurrentPosition()) : 0;
            load(videoId, queueIndex, false);
        }
    };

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
    // Community-marked segments (sponsor.ajay.app) are skipped automatically:
    // sponsors, self-promotion and "like & subscribe" reminders. The lookup sends only
    // a 4-character hash prefix, never the video id (SponsorBlockLookup). Intros /
    // outros are left alone (real content). A segment is skipped once — seeking back
    // into it on purpose plays it.
    private static final long SPONSOR_EVERY_MS = 500;
    private static final List<String> SPONSOR_CATEGORIES = java.util.Arrays.asList(
        SponsorBlockLookup.CATEGORY_SPONSOR, SponsorBlockLookup.CATEGORY_SELF_PROMO, SponsorBlockLookup.CATEGORY_INTERACTION);
    private volatile List<SponsorBlockLookup.Seg> segments = java.util.Collections.emptyList();
    private final java.util.Set<SponsorBlockLookup.Seg> skipped = new java.util.HashSet<>();

    private void loadSponsorSegments(String id) {
        new Thread(() -> {
            try {
                List<SponsorBlockLookup.Seg> list = SponsorBlockLookup.fetch(id, SPONSOR_CATEGORIES);
                if (list != null && id.equals(videoId)) segments = list;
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
                for (SponsorBlockLookup.Seg s : segments) {
                    if (s == null || skipped.contains(s)) continue;
                    if (s.action != null && !s.action.isEmpty() && !SponsorBlockLookup.ACTION_SKIP.equals(s.action)) continue;
                    if (pos >= s.startMs && pos < s.endMs - 300) {
                        skipped.add(s);
                        player.seekTo(s.endMs);
                        Toast.makeText(YouTubePlayerActivity.this, skipLabel(s.category), Toast.LENGTH_SHORT).show();
                        break;
                    }
                }
            }
            ticker.postDelayed(this, SPONSOR_EVERY_MS);
        }
    };

    private static String skipLabel(String category) {
        if (SponsorBlockLookup.CATEGORY_SELF_PROMO.equals(category)) return "Skipped self-promotion";
        if (SponsorBlockLookup.CATEGORY_INTERACTION.equals(category)) return "Skipped subscribe reminder";
        return "Skipped sponsor";
    }

    // ── Captions ────────────────────────────────────────────────────────────
    // CC button (top right, with the controls): pick a language or None. Turning
    // captions on keeps them on (same language) for the next videos until turned off.
    private static final String CAPTION_PREFS = "yt_player";
    private static final String CAPTION_LANG = "captionLang"; // "" = off

    private int textRenderer() {
        if (player == null) return -1;
        for (int i = 0; i < player.getRendererCount(); i++) if (player.getRendererType(i) == C.TRACK_TYPE_TEXT) return i;
        return -1;
    }

    private void applySavedCaptions() {
        applyCaptions(getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).getString(CAPTION_LANG, ""));
    }

    private void applyCaptions(String lang) {
        int r = textRenderer();
        DefaultTrackSelector.ParametersBuilder p = trackSelector.buildUponParameters();
        if (r >= 0) p.clearSelectionOverrides(r).setRendererDisabled(r, false);
        if (lang == null || lang.isEmpty()) {
            p.setPreferredTextLanguage(null).setSelectUndeterminedTextLanguage(false)
                .setDisabledTextTrackSelectionFlags(C.SELECTION_FLAG_DEFAULT | C.SELECTION_FLAG_FORCED);
        } else {
            p.setPreferredTextLanguage(lang).setSelectUndeterminedTextLanguage(true).setDisabledTextTrackSelectionFlags(0);
        }
        trackSelector.setParameters(p);
    }

    private void showCaptionPicker() {
        int r = textRenderer();
        MappingTrackSelector.MappedTrackInfo mapped = trackSelector != null ? trackSelector.getCurrentMappedTrackInfo() : null;
        if (r < 0 || mapped == null || mapped.getTrackGroups(r).length == 0) {
            Toast.makeText(this, "No captions for this video", Toast.LENGTH_SHORT).show();
            return;
        }
        android.app.Dialog d = new TrackSelectionDialogBuilder(this, "Captions", trackSelector, r)
            .setShowDisableOption(true).setAllowAdaptiveSelections(false).build();
        d.setOnDismissListener(x -> ticker.postDelayed(this::rememberCaptions, 300));
        d.show();
    }

    // Saves the language now showing ("" = off), and keeps choosing it by language
    // (so the next video picks the same one).
    private void rememberCaptions() {
        if (player == null) return;
        String lang = "";
        int r = textRenderer();
        if (r >= 0 && !trackSelector.getParameters().getRendererDisabled(r)) {
            TrackSelection sel = player.getCurrentTrackSelections().get(r);
            if (sel != null && sel.length() > 0) {
                Format f = sel.getSelectedFormat();
                lang = f != null && f.language != null ? f.language : "und";
            }
        }
        getSharedPreferences(CAPTION_PREFS, MODE_PRIVATE).edit().putString(CAPTION_LANG, lang).apply();
        applyCaptions(lang);
    }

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
        return java.util.Collections.singletonList(new Cue(text, android.text.Layout.Alignment.ALIGN_CENTER,
            Cue.DIMEN_UNSET, Cue.TYPE_UNSET, Cue.TYPE_UNSET, Cue.DIMEN_UNSET, Cue.TYPE_UNSET, 0.9f));
    }

    // Top-to-bottom order of a caption line; lines without a position go last.
    private static float lineOf(Cue c) {
        if (c.line == Cue.DIMEN_UNSET) return Float.MAX_VALUE;
        if (c.lineType == Cue.LINE_TYPE_NUMBER && c.line < 0) return 1000f + c.line;
        return c.line;
    }

    // ── Resume ──────────────────────────────────────────────────────────────
    // Exact position saved on this device (yt_resume prefs: videoId → "posMs,durMs,savedAt"),
    // else YouTube's own "% watched" (passed in from the card). Not for the first
    // 10 s or the last 5% / 30 s — a finished video starts from the beginning.
    static final String EXTRA_PERCENT = "percent";
    private static final String RESUME_PREFS = "yt_resume";
    private static final int RESUME_KEEP = 300;
    private boolean live;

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
    //         Up / Down = open the controls (then the remote moves around them,
    //         including CC at the top right).
    // Shorts: Up / Down = previous / next Short, OK = pause / play; no controls
    //         (Left / Right do nothing) — the same feed as swiping on a phone.
    // While moving around the controls OK selects the focused button and Back
    // closes the controls; once they hide, the keys above apply again.
    private boolean navigating = false;
    private int swallowUp = -1; // a key we handled on press: also eat its release (OK clicks on release)

    private void seekBy(long deltaMs) {
        if (player == null) return;
        long dur = player.getDuration();
        long to = Math.max(0, player.getCurrentPosition() + deltaMs);
        if (dur != C.TIME_UNSET && dur > 0) to = Math.min(to, dur);
        player.seekTo(to);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        if (e.getAction() == KeyEvent.ACTION_UP && code == swallowUp) {
            swallowUp = -1;
            return true;
        }
        if (e.getAction() != KeyEvent.ACTION_DOWN || player == null) return super.dispatchKeyEvent(e);
        if (!view.isControllerVisible()) navigating = false;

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
                    else player.setPlayWhenReady(!player.getPlayWhenReady());
                }
                return handled(code);
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                if (shorts) return handled(code); // no controls in Shorts
                seekBy(code == KeyEvent.KEYCODE_DPAD_LEFT ? -SEEK_MS : SEEK_MS);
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

    // ── Picture-in-picture + background play (phone) ────────────────────────
    // Leaving the app while a video plays (Home / swipe up) shrinks it into a
    // floating window; you can browse RushTube or other apps meanwhile. Closing
    // that window stops it. With picture-in-picture off (Android settings) or the
    // screen off, the sound carries on, with Play / Pause / Close in a notification.
    private static java.lang.ref.WeakReference<YouTubePlayerActivity> current = new java.lang.ref.WeakReference<>(null);
    private boolean allowPip = false, allowBackground = false;

    // A TV (Android TV / Google TV / Fire TV): no floating window, no background play.
    private boolean isTv() {
        android.app.UiModeManager ui = (android.app.UiModeManager) getSystemService(UI_MODE_SERVICE);
        return (ui != null && ui.getCurrentModeType() == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION)
            || getPackageManager().hasSystemFeature("android.software.leanback");
    }

    // In-app picture-in-picture: Back / the minimise button → floating window over
    // the app. Returns false when it can't (Shorts, TV, nothing playing).
    private boolean minimize() {
        if (!allowPip || shorts || inPip() || player == null || isFinishing()
                || player.getPlaybackState() == Player.STATE_ENDED) return false;
        try {
            // Android can say no (e.g. mid-transition): then Back just closes as usual.
            boolean ok = enterPictureInPictureMode(pipParams());
            Log.i(TAG, "minimise: " + (ok ? "floating window" : "refused by Android"));
            return ok;
        } catch (Throwable e) {
            Log.w(TAG, "picture-in-picture unavailable", e);
            return false;
        }
    }

    private View minimizeButton() {
        float dp = getResources().getDisplayMetrics().density;
        ChevronIcon b = new ChevronIcon(this);
        styleButton(b, dp);
        b.setContentDescription("Minimise");
        b.setOnClickListener(v -> minimize());
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(Math.round(44 * dp), Math.round(44 * dp));
        lp.setMarginEnd(Math.round(8 * dp));
        b.setLayoutParams(lp);
        return b;
    }

    // A down chevron (minimise).
    private static final class ChevronIcon extends View {
        private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        ChevronIcon(android.content.Context c) {
            super(c);
            p.setColor(0xFFFFFFFF);
            p.setStyle(android.graphics.Paint.Style.STROKE);
            p.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            p.setStrokeJoin(android.graphics.Paint.Join.ROUND);
        }
        @Override protected void onDraw(android.graphics.Canvas c) {
            float w = getWidth(), h = getHeight(), s = Math.min(w, h);
            p.setStrokeWidth(s * 0.07f);
            float cx = w / 2, cy = h / 2 + s * 0.05f, dx = s * 0.2f, dy = s * 0.11f;
            android.graphics.Path path = new android.graphics.Path();
            path.moveTo(cx - dx, cy - dy);
            path.lineTo(cx, cy + dy);
            path.lineTo(cx + dx, cy - dy);
            c.drawPath(path, p);
        }
    }

    private boolean inPip() {
        return android.os.Build.VERSION.SDK_INT >= 24 && isInPictureInPictureMode();
    }

    private android.app.PictureInPictureParams pipParams() {
        android.util.Rational ratio = new android.util.Rational(16, 9);
        Format f = player != null ? player.getVideoFormat() : null;
        if (f != null && f.width > 0 && f.height > 0) {
            float r = (float) f.width / f.height;
            if (r > 2.39f) ratio = new android.util.Rational(239, 100);
            else if (r < 1 / 2.39f) ratio = new android.util.Rational(100, 239);
            else ratio = new android.util.Rational(f.width, f.height);
        }
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder().setAspectRatio(ratio);
        if (android.os.Build.VERSION.SDK_INT >= 31) {
            // Android 12+: the swipe-home gesture shrinks the video smoothly by itself.
            b.setAutoEnterEnabled(!shorts && player != null && player.getPlayWhenReady());
            b.setSeamlessResizeEnabled(true);
        }
        return b.build();
    }

    private void updatePip() {
        if (!allowPip || closed) return;
        try { setPictureInPictureParams(pipParams()); } catch (Throwable ignored) { }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Android 12+ shrinks the video by itself (auto-enter, set in pipParams);
        // asking again here as well made it fail now and then.
        if (android.os.Build.VERSION.SDK_INT >= 31) return;
        if (allowPip && !shorts && !inPip() && player != null && player.getPlayWhenReady() && !isFinishing()) {
            try {
                boolean ok = enterPictureInPictureMode(pipParams());
                Log.i(TAG, "left the app: " + (ok ? "floating window" : "floating refused by Android"));
            } catch (Throwable e) { Log.w(TAG, "picture-in-picture unavailable", e); }
        }
    }

    // True from entering the floating window until it is opened full-size again.
    private boolean floating = false;

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration c) {
        super.onPictureInPictureModeChanged(inPip, c);
        Log.i(TAG, "floating window " + (inPip ? "on" : "off"));
        if (inPip) {
            floating = true;
            view.hideController();
            view.setUseController(false);
            if (buttons != null) buttons.setVisibility(View.GONE);
        } else {
            view.setUseController(!shorts);
            // Swiped away / X: Android leaves floating after onStop, so the check in
            // onStop can miss it. Stopped and screen on here = closed, not expanded.
            if (floating && !getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED)
                    && screenOn() && player != null) {
                Log.i(TAG, "floating window closed: stop");
                player.setPlayWhenReady(false);
                finish();
            }
            floating = false;
        }
        applyLayout();
    }

    private boolean screenOn() {
        android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
        return pm == null || pm.isInteractive();
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent); // the notification brings this player back: nothing to reload
    }

    // PlaybackService.Controls (the notification)
    @Override public boolean isPlaying() { return player != null && player.getPlayWhenReady(); }
    @Override public void toggle() {
        if (player == null) return;
        player.setPlayWhenReady(!player.getPlayWhenReady());
        if (pausedIcon != null) pausedIcon.setVisibility(player.getPlayWhenReady() ? View.GONE : View.VISIBLE);
    }
    @Override public void close() { finish(); }
    @Override public String title() { return titleView != null ? titleView.getText().toString() : null; }

    @Override
    protected void onStop() {
        super.onStop();
        if (player == null) return;
        reportHistory();
        boolean screenOff = !screenOn();
        if ((inPip() || floating) && !screenOff) {
            // The floating window was closed (swiped away / X): stop, like YouTube.
            Log.i(TAG, "floating window closed: stop");
            floating = false;
            player.setPlayWhenReady(false);
            finish();
        } else if (allowBackground && player.getPlayWhenReady() && !isFinishing()) {
            // Screen off / phone locked, or picture-in-picture turned off: keep playing.
            Log.i(TAG, "background play (" + (screenOff ? "screen off" : "left the app") + (inPip() ? ", floating" : "") + ")");
        } else {
            Log.i(TAG, "stopped: paused");
            player.setPlayWhenReady(false);
        }
    }

    @Override
    protected void onDestroy() {
        closed = true;
        ticker.removeCallbacksAndMessages(null);
        if (allowBackground) PlaybackService.stop(this, this);
        if (player != null) { reportHistory(); player.release(); player = null; }
        super.onDestroy();
    }
}
