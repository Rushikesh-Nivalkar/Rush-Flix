package com.rush.youtube;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

// SponsorBlock segments WITHOUT telling the server which video is playing.
//
// SponsorBlock's privacy endpoint takes only the first 4 hex characters of the
// SHA-256 of the video id and answers with the segments of every video sharing that
// prefix (hundreds of videos); the one we want is picked out here, on the device.
// (The engine's own lookup sent ?videoID=<full id> — no longer used.)
final class SponsorBlockLookup {
    static final String CATEGORY_SPONSOR = "sponsor";
    static final String CATEGORY_SELF_PROMO = "selfpromo";
    static final String CATEGORY_INTERACTION = "interaction";
    static final String ACTION_SKIP = "skip";

    private static final String BASE = "https://sponsor.ajay.app/api/skipSegments/";
    private static final int TIMEOUT_MS = 8000;
    private static final int MAX_BYTES = 4 * 1024 * 1024;

    static final class Seg {
        final long startMs, endMs;
        final String category, action;
        Seg(long startMs, long endMs, String category, String action) {
            this.startMs = startMs;
            this.endMs = endMs;
            this.category = category;
            this.action = action;
        }
    }

    private SponsorBlockLookup() {}

    static String hashPrefix(String videoId) throws Exception {
        byte[] d = MessageDigest.getInstance("SHA-256").digest(videoId.getBytes(StandardCharsets.UTF_8));
        return String.format("%02x%02x", d[0], d[1]);
    }

    // Blocking (call off the UI thread). Empty list when the video has none (404).
    static List<Seg> fetch(String videoId, Collection<String> categories) throws Exception {
        if (videoId == null || videoId.isEmpty()) return Collections.emptyList();
        JSONArray cats = new JSONArray();
        for (String c : categories) cats.put(c);
        URL url = new URL(BASE + hashPrefix(videoId) + "?categories="
            + URLEncoder.encode(cats.toString(), "UTF-8"));
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        try {
            c.setConnectTimeout(TIMEOUT_MS);
            c.setReadTimeout(TIMEOUT_MS);
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            if (code == 404) return Collections.emptyList();
            if (code != 200) throw new java.io.IOException("SponsorBlock HTTP " + code);
            return parse(readAll(c.getInputStream()), videoId);
        } finally {
            c.disconnect();
        }
    }

    // [{ "videoID": "...", "segments": [{ "segment": [s, e], "category", "actionType" }] }, ...]
    static List<Seg> parse(String json, String videoId) throws Exception {
        JSONArray all = new JSONArray(json);
        List<Seg> out = new ArrayList<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject v = all.optJSONObject(i);
            if (v == null || !videoId.equals(v.optString("videoID"))) continue;
            JSONArray segs = v.optJSONArray("segments");
            if (segs == null) continue;
            for (int j = 0; j < segs.length(); j++) {
                JSONObject s = segs.optJSONObject(j);
                JSONArray t = s == null ? null : s.optJSONArray("segment");
                if (t == null || t.length() < 2) continue;
                long start = Math.round(t.optDouble(0, -1) * 1000);
                long end = Math.round(t.optDouble(1, -1) * 1000);
                if (start < 0 || end <= start) continue;
                out.add(new Seg(start, end, s.optString("category", ""), s.optString("actionType", ACTION_SKIP)));
            }
        }
        return out;
    }

    private static String readAll(InputStream in) throws Exception {
        try (InputStream is = in; ByteArrayOutputStream buf = new ByteArrayOutputStream()) {
            byte[] b = new byte[16384];
            int n;
            while ((n = is.read(b)) > 0) {
                buf.write(b, 0, n);
                if (buf.size() > MAX_BYTES) throw new java.io.IOException("SponsorBlock answer too big");
            }
            return buf.toString("UTF-8");
        }
    }
}
