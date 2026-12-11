package com.rushflix.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

// In-app updater: downloads the release APK and opens Android's installer.
//
// Uses its own downloader rather than Android's DownloadManager. DownloadManager
// backs off 30 s+ after a broken connection (seen: SSL BAD_DECRYPT mid-download on
// home Wi-Fi) and gives up after a few tries, so updates "dropped". Here a broken
// connection is retried after a couple of seconds and continues from the byte it
// reached (HTTP Range). It gives up only after MAX_FAILURES failures in a row with
// no progress. The download keeps going if the dialog is hidden; reopening the
// dialog re-attaches to it.
public class ApkUpdaterPlugin {
    private static final String TAG = "ApkUpdater";
    private static final String APK_NAME = "rush-flix-update.apk";
    private static final int MAX_FAILURES = 8;
    private static final long PROGRESS_EVERY_MS = 400;
    // Only our own GitHub release files are downloaded (src/utils/updateChecker.js
    // checks the same) …
    private static final java.util.regex.Pattern OWN_RELEASE = java.util.regex.Pattern.compile(
        "^https://github\\.com/Rushikesh-Nivalkar/Rush-Flix/releases/download/[^/?#]+/[^/?#]+\\.apk$");
    // … and only installed when signed with our release key (rush-flix-release.jks;
    // public certificate fingerprint, not a secret).
    static final String RELEASE_CERT_SHA256 = "63cfea241c5130b8cbee43d496f78ec6873fa3a870c73b17422cd866cd46d38b";

    private final MainActivity activity;
    private final WebView webView;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile String currentUrl; // non-null while a download is running
    private volatile int token = 0;     // bumped to stop the running download

    ApkUpdaterPlugin(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    @JavascriptInterface
    public void downloadAndInstall(String url) {
        activity.runOnUiThread(() -> {
            // Android 8+ requires explicit "install unknown apps" grant for this package
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (!activity.getPackageManager().canRequestPackageInstalls()) {
                    postMessage("{\"type\":\"rushflix_update_permission_needed\"}");
                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName()));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                    return;
                }
            }
            // Same update already downloading (dialog closed and reopened): it keeps
            // posting progress, so just carry on.
            if (url != null && url.equals(currentUrl)) return;
            startDownload(url);
        });
    }

    @JavascriptInterface
    public void cancelDownload() {
        activity.runOnUiThread(() -> {
            token++;
            currentUrl = null;
            postMessage("{\"type\":\"rushflix_update_cancelled\"}");
        });
    }

    private void startDownload(String url) {
        if (url == null || !OWN_RELEASE.matcher(url).matches()) {
            postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"This update link isn't from Rush Flix's GitHub\"}");
            return;
        }
        File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (dir == null) {
            postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"Storage unavailable\"}");
            return;
        }
        final int my = ++token;
        currentUrl = url;
        postMessage(progressJson(0, 0, false));
        new Thread(() -> run(url, dir, my), "apk-update").start();
    }

    private void run(String url, File dir, int my) {
        File part = new File(dir, APK_NAME + ".part");
        File apk = new File(dir, APK_NAME);
        part.delete();
        apk.delete();
        long have = 0, total = -1, lastPost = 0;
        int failures = 0;
        while (true) {
            if (my != token) return;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(20000);
                c.setInstanceFollowRedirects(true); // GitHub → its file server
                c.setRequestProperty("Accept-Encoding", "identity");
                if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
                int code = c.getResponseCode();
                boolean append;
                if (code == HttpURLConnection.HTTP_PARTIAL && have > 0) {
                    append = true;
                    long t = totalFromContentRange(c.getHeaderField("Content-Range"));
                    if (t > 0) total = t;
                } else if (code == HttpURLConnection.HTTP_OK) {
                    append = false; // server ignored the range: start the file again
                    have = 0;
                    total = c.getContentLengthLong();
                } else if (code == 416 && total > 0 && have >= total) {
                    break; // already have it all
                } else {
                    throw new IOException("Server replied " + code);
                }
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, append)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (my != token) return;
                        out.write(buf, 0, n);
                        have += n;
                        failures = 0; // progress made: the failure count starts over
                        long now = System.currentTimeMillis();
                        if (now - lastPost >= PROGRESS_EVERY_MS) {
                            lastPost = now;
                            postMessage(progressJson(have, total, false));
                        }
                    }
                }
                if (total <= 0 || have >= total) break;
                throw new IOException("Connection closed early");
            } catch (IOException e) {
                if (my != token) return;
                failures++;
                Log.w(TAG, "download interrupted at " + have + " bytes (" + failures + "/" + MAX_FAILURES + ")", e);
                if (failures >= MAX_FAILURES) {
                    currentUrl = null;
                    postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"" +
                        escape("Network error — " + e.getMessage()) + "\"}");
                    return;
                }
                postMessage(progressJson(have, total, true));
                try { Thread.sleep(Math.min(2000L * failures, 10000L)); } catch (InterruptedException ie) { return; }
            } finally {
                if (c != null) c.disconnect();
            }
        }
        if (my != token) return;
        if (!part.renameTo(apk)) {
            currentUrl = null;
            postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"Storage error\"}");
            return;
        }
        String bad = verifyApk(apk);
        if (my != token) return;
        if (bad != null) {
            Log.w(TAG, "update refused: " + bad);
            apk.delete();
            currentUrl = null;
            postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"" +
                escape("The downloaded update isn't signed by Rush Flix, so it wasn't installed") + "\"}");
            return;
        }
        handler.post(() -> {
            if (my != token) return;
            currentUrl = null;
            triggerInstall(apk);
        });
    }

    // null = OK to install. Checks the APK's signature with Google's apksig (v1/v2/v3,
    // works on every Android version — the system's own archive check can't read
    // v2-only signatures before Android 9), the signer = our release key, and that it's
    // this app (not another package).
    private String verifyApk(File apk) {
        try {
            com.android.apksig.ApkVerifier.Result r = new com.android.apksig.ApkVerifier.Builder(apk).build().verify();
            if (!r.isVerified()) return "signature not valid";
            java.util.List<java.security.cert.X509Certificate> certs = r.getSignerCertificates();
            if (certs == null || certs.size() != 1) return "unexpected signers";
            byte[] d = java.security.MessageDigest.getInstance("SHA-256").digest(certs.get(0).getEncoded());
            StringBuilder hex = new StringBuilder();
            for (byte b : d) hex.append(String.format("%02x", b));
            if (!RELEASE_CERT_SHA256.equals(hex.toString())) return "signed with another key";
            android.content.pm.PackageInfo pi = activity.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
            if (pi == null || !activity.getPackageName().equals(pi.packageName)) return "not this app";
            return null;
        } catch (Throwable e) {
            return "check failed: " + e;
        }
    }

    // "bytes 100-999/1000" → 1000
    private static long totalFromContentRange(String v) {
        if (v == null) return -1;
        int slash = v.lastIndexOf('/');
        if (slash < 0) return -1;
        try { return Long.parseLong(v.substring(slash + 1).trim()); } catch (NumberFormatException e) { return -1; }
    }

    private static String progressJson(long have, long total, boolean retrying) {
        int percent = total > 0 ? (int) (have * 100 / total) : 0;
        return "{\"type\":\"rushflix_update_progress\",\"percent\":" + percent +
            ",\"downloaded\":" + have + ",\"total\":" + Math.max(0, total) + ",\"retrying\":" + retrying + "}";
    }

    private void triggerInstall(File apkFile) {
        if (!apkFile.exists()) {
            postMessage("{\"type\":\"rushflix_update_error\",\"message\":\"APK file not found after download\"}");
            return;
        }

        Uri apkUri = FileProvider.getUriForFile(
            activity,
            activity.getPackageName() + ".fileprovider",
            apkFile);

        Intent intent = new Intent(Intent.ACTION_VIEW)
            .setDataAndType(apkUri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        postMessage("{\"type\":\"rushflix_update_complete\"}");
        activity.startActivity(intent);
    }

    private void postMessage(String json) {
        String js = "window.postMessage(" + json + ",'*')";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private static String escape(String s) {
        return String.valueOf(s).replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ");
    }
}
