// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.lang.ref.WeakReference;

// Phone perk (RushTube): keeps a YouTube video playing when you leave the app or
// the screen goes off, with Play / Pause and Close in a notification. Android only
// lets a media app keep playing in the background as a "foreground service" like
// this one. The player itself stays in YouTubePlayerActivity.
//
// Only apps that declare this service in their manifest get background play
// (RushTube does; Rush Flix on a TV doesn't) — see available().
public class PlaybackService extends Service {
    static final String ACTION_TOGGLE = "com.rush.youtube.TOGGLE";
    static final String ACTION_CLOSE = "com.rush.youtube.CLOSE";
    private static final String CHANNEL = "playback";
    private static final int ID = 7101;

    // What the notification controls: the player screen that's playing.
    interface Controls {
        boolean isPlaying();
        void toggle();
        void close();
        String title();
    }

    private static WeakReference<Controls> controls = new WeakReference<>(null);
    private static boolean running = false;

    static boolean available(Context c) {
        try {
            c.getPackageManager().getServiceInfo(new ComponentName(c, PlaybackService.class), 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    // Called while the player screen is visible (Android doesn't allow starting
    // this from the background).
    static void start(Context c, Controls ctl) {
        controls = new WeakReference<>(ctl);
        try {
            ContextCompat.startForegroundService(c, new Intent(c, PlaybackService.class));
        } catch (Throwable e) {
            android.util.Log.w("YouTubePlayer", "background play unavailable", e);
        }
    }

    // Play / pause / new title → refresh the notification.
    static void update(Context c) {
        if (running) start(c, controls.get());
    }

    static void stop(Context c, Controls ctl) {
        if (controls.get() != ctl) return; // a newer player owns it
        controls = new WeakReference<>(null);
        c.stopService(new Intent(c, PlaybackService.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Controls ctl = controls.get();
        String action = intent != null ? intent.getAction() : null;
        if (ctl != null && ACTION_TOGGLE.equals(action)) ctl.toggle();
        if (ctl == null || ACTION_CLOSE.equals(action)) {
            if (ctl != null) ctl.close();
            stopForegroundCompat();
            stopSelf();
            return START_NOT_STICKY;
        }
        Notification n = build(ctl);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(ID, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(ID, n);
        }
        running = true;
        keepAwake(ctl.isPlaying());
        return START_NOT_STICKY;
    }

    // While a video plays, keep the CPU and Wi-Fi awake. Without this, once the
    // phone locks, the network naps and the player can't fetch the next part of
    // the video, so the sound stops when its buffer runs dry (after ~50 s).
    private android.os.PowerManager.WakeLock wakeLock;
    private android.net.wifi.WifiManager.WifiLock wifiLock;

    private void keepAwake(boolean on) {
        try {
            if (wakeLock == null) {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                wakeLock = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "RushYouTube:playback");
                wakeLock.setReferenceCounted(false);
            }
            if (wifiLock == null) {
                android.net.wifi.WifiManager wm = (android.net.wifi.WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                if (wm != null) {
                    int mode = Build.VERSION.SDK_INT >= 29
                        ? android.net.wifi.WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                        : android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF;
                    wifiLock = wm.createWifiLock(mode, "RushYouTube:playback");
                    wifiLock.setReferenceCounted(false);
                }
            }
            boolean was = wakeLock.isHeld();
            if (on) {
                wakeLock.acquire();
                if (wifiLock != null) wifiLock.acquire();
            } else {
                if (wakeLock.isHeld()) wakeLock.release();
                if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
            }
            if (was != on) android.util.Log.i("YouTubePlayer", "keep awake: " + (on ? "on" : "off"));
        } catch (Throwable e) {
            android.util.Log.w("YouTubePlayer", "keep awake failed", e);
        }
    }

    private Notification build(Controls ctl) {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Playing video", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int imm = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        // Tap: back to the player (the same one, not a new copy).
        Intent open = new Intent(this, YouTubePlayerActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, imm | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent togglePi = PendingIntent.getService(this, 1,
            new Intent(this, PlaybackService.class).setAction(ACTION_TOGGLE), imm | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent closePi = PendingIntent.getService(this, 2,
            new Intent(this, PlaybackService.class).setAction(ACTION_CLOSE), imm | PendingIntent.FLAG_UPDATE_CURRENT);
        boolean playing = ctl.isPlaying();
        String title = ctl.title();
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(playing ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause)
            .setContentTitle(title != null && !title.isEmpty() ? title : "Playing video")
            .setContentText(getApplicationInfo().loadLabel(getPackageManager()))
            .setContentIntent(openPi)
            .setDeleteIntent(closePi)
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", togglePi)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Close", closePi)
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle().setShowActionsInCompactView(0, 1))
            .setOnlyAlertOnce(true)
            .setOngoing(playing)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .build();
    }

    private void stopForegroundCompat() {
        keepAwake(false);
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        running = false;
    }

    @Override
    public void onDestroy() {
        keepAwake(false);
        running = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
