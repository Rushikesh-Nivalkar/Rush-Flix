package com.rushflix.app;

import android.app.UiModeManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

// Settings → Data backup files (src/utils/dataTransfer.js):
//  - isTv: TVs restore from a URL; phones save / pick files.
//  - saveDownload: write a .json backup to the phone's Downloads folder
//    (the WebView can't save blob downloads itself).
//  - fetchText: load a backup from a URL natively, so a plain NAS web share works
//    (no CORS headers needed, http allowed).
final class DataFiles {
    private static final int MAX_BYTES = 20 * 1024 * 1024;

    private DataFiles() {}

    static boolean isTv(Context ctx) {
        PackageManager pm = ctx.getPackageManager();
        if (pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) return true;
        if (pm.hasSystemFeature("amazon.hardware.fire_tv")) return true;
        UiModeManager ui = (UiModeManager) ctx.getSystemService(Context.UI_MODE_SERVICE);
        return ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    // Returns JSON: {"ok":true,"where":"Downloads/name.json"} or {"ok":false,"error":"…"}.
    static String saveDownload(Context ctx, String name, String text) {
        JSONObject out = new JSONObject();
        try {
            String safe = (name == null ? "" : name).replaceAll("[^A-Za-z0-9._-]", "_");
            if (!safe.endsWith(".json")) safe = safe + ".json";
            byte[] bytes = (text == null ? "" : text).getBytes(StandardCharsets.UTF_8);
            String where;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = ctx.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new IOException("Downloads folder unavailable");
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os == null) throw new IOException("Downloads folder unavailable");
                    os.write(bytes);
                }
                where = "Downloads/" + safe;
            } else {
                // Android 7–9: the app's own Downloads folder (no storage permission needed).
                File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) throw new IOException("Storage unavailable");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, safe);
                try (FileOutputStream os = new FileOutputStream(f)) { os.write(bytes); }
                where = f.getAbsolutePath();
            }
            out.put("ok", true);
            out.put("where", where);
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", "Could not save the file: " + e.getMessage()); } catch (Exception ignored) {}
        }
        return out.toString();
    }

    static String fetchText(String address) throws IOException {
        URL url = new URL(address);
        String proto = url.getProtocol();
        if (!"http".equals(proto) && !"https".equals(proto)) throw new IOException("Only http:// and https:// addresses work.");
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setInstanceFollowRedirects(true);
        try {
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) throw new IOException("The address answered with an error (HTTP " + code + ").");
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
                byte[] chunk = new byte[8192];
                int n;
                while ((n = in.read(chunk)) != -1) {
                    buf.write(chunk, 0, n);
                    if (buf.size() > MAX_BYTES) throw new IOException("That file is too big to be a backup.");
                }
                return new String(buf.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }
}
