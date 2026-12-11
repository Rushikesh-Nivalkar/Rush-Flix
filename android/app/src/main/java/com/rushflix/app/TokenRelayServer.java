package com.rushflix.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import android.util.Log;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import org.json.JSONObject;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Map;
import fi.iki.elonen.NanoHTTPD;

// Phone QR setup: the phone sends the TMDB token to the TV over the home network.
// Runs ONLY while the setup screen's QR tab is open (RushFlixBridge.startRelay /
// stopRelay; it also stops itself after 10 minutes). Every request except /api/my-ip
// must carry the one-time code from the QR (?c=… / "code"), so nothing else on the
// network can send the TV a token or read one. Too many wrong codes → it shuts down.
public class TokenRelayServer extends NanoHTTPD {
    private static final String TAG = "TokenRelayServer";
    // 8080 first (what older setups expect). Others only if it's taken — e.g. Kodi's
    // web server uses 8080 on many NVIDIA Shields.
    static final int[] PORTS = { 8080, 8090, 8181, 8765 };
    private static final int MAX_BAD_CODES = 20;
    private static final int MAX_TOKEN_CHARS = 2000;
    // The app's own page (Capacitor androidScheme https) polls from here.
    private static final String APP_ORIGIN = "https://localhost";
    private final Context context;
    private final byte[] code;
    private volatile String pendingToken = null;
    private int badCodes = 0;

    public TokenRelayServer(Context context, int port, String code) throws IOException {
        super(port);
        this.context = context.getApplicationContext();
        this.code = code.getBytes(StandardCharsets.UTF_8);
        start(SOCKET_READ_TIMEOUT, false);
        Log.i(TAG, "Token relay server started on port " + port);
    }

    // Starts on the first free port in PORTS; null if none could be opened.
    static TokenRelayServer startOnFreePort(Context context, String code) {
        for (int port : PORTS) {
            try {
                return new TokenRelayServer(context, port, code);
            } catch (IOException e) {
                Log.w(TAG, "Port " + port + " unavailable: " + e.getMessage());
            }
        }
        return null;
    }

    // 16 random bytes, URL-safe — a new one every time the QR screen opens.
    static String newCode() {
        byte[] b = new byte[16];
        new SecureRandom().nextBytes(b);
        return Base64.encodeToString(b, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private boolean codeOk(String given) {
        boolean ok = given != null && MessageDigest.isEqual(code, given.getBytes(StandardCharsets.UTF_8));
        if (!ok) {
            synchronized (this) {
                if (++badCodes >= MAX_BAD_CODES) {
                    Log.w(TAG, "Too many wrong codes — stopping");
                    new Thread(this::stop, "relay-stop").start();
                }
            }
        }
        return ok;
    }

    @SuppressWarnings("deprecation") // getParms(): NanoHTTPD 2.3.1's single-value map
    private static String param(IHTTPSession s, String name) {
        Map<String, String> p = s.getParms();
        return p != null ? p.get(name) : null;
    }

    @Override
    public Response serve(IHTTPSession session) {
        String uri = session.getUri();
        Method method = session.getMethod();

        // CORS preflight
        if (method == Method.OPTIONS) {
            return cors(newFixedLengthResponse(Response.Status.OK, "text/plain", ""));
        }

        // GET /api/my-ip — returns device's LAN IP so React can build the QR URL
        if (uri.equals("/api/my-ip") && method == Method.GET) {
            String ip = getLocalIpAddress();
            String json = ip != null ? "{\"ip\":\"" + ip + "\"}" : "{\"ip\":null}";
            return cors(newFixedLengthResponse(Response.Status.OK, "application/json", json));
        }

        // GET /api/token-status?c=… — the TV polls this while the QR screen is showing.
        // One-shot: the token is handed over once and wiped.
        if (uri.equals("/api/token-status") && method == Method.GET) {
            if (!codeOk(param(session, "c"))) return forbidden();
            String token;
            synchronized (this) {
                token = pendingToken;
                pendingToken = null;
            }
            String json;
            try {
                json = new JSONObject().put("token", token != null ? token : JSONObject.NULL).toString();
            } catch (Exception e) {
                json = "{\"token\":null}";
            }
            return cors(newFixedLengthResponse(Response.Status.OK, "application/json", json));
        }

        // POST /api/submit-token {"token","code"} — the phone sends the TMDB token
        if (uri.equals("/api/submit-token") && method == Method.POST) {
            String token = null, given = null;
            try {
                Map<String, String> body = new HashMap<>();
                session.parseBody(body);
                JSONObject j = new JSONObject(String.valueOf(body.get("postData")));
                token = j.optString("token", "").trim();
                given = j.optString("code", null);
            } catch (Exception e) {
                Log.w(TAG, "Bad token body", e);
            }
            if (!codeOk(given)) return forbidden();
            if (token == null || token.isEmpty() || token.length() > MAX_TOKEN_CHARS) {
                return cors(newFixedLengthResponse(Response.Status.BAD_REQUEST, "application/json", "{\"ok\":false}"));
            }
            synchronized (this) { pendingToken = token; }
            Log.i(TAG, "Token received from phone");
            return cors(newFixedLengthResponse(Response.Status.OK, "application/json", "{\"ok\":true}"));
        }

        // GET /?setup=phone&c=… — the phone's token form (only with the right code)
        if (method == Method.GET && (uri.equals("/") || uri.isEmpty())) {
            if (!codeOk(param(session, "c"))) {
                return newFixedLengthResponse(Response.Status.FORBIDDEN, "text/html; charset=utf-8", getExpiredHtml());
            }
            return newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", getPhoneSetupHtml());
        }

        return cors(newFixedLengthResponse(Response.Status.NOT_FOUND, "application/json", "{\"error\":\"not found\"}"));
    }

    private Response forbidden() {
        return cors(newFixedLengthResponse(Response.Status.FORBIDDEN, "application/json", "{\"error\":\"code\"}"));
    }

    // Only the app's own page may read answers from another origin (the phone page is
    // served from here, so it needs no CORS at all).
    private Response cors(Response r) {
        r.addHeader("Access-Control-Allow-Origin", APP_ORIGIN);
        r.addHeader("Vary", "Origin");
        r.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
        r.addHeader("Access-Control-Allow-Headers", "Content-Type");
        return r;
    }

    private static String getExpiredHtml() {
        return "<!DOCTYPE html><html><head><meta charset='utf-8'>" +
            "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Rush Flix</title>" +
            "<style>body{background:#0a0a0a;color:#fff;font-family:system-ui,sans-serif;display:flex;" +
            "align-items:center;justify-content:center;min-height:100vh;padding:24px;text-align:center}" +
            "p{color:#aaa;font-size:16px;line-height:1.6}</style></head><body><div>" +
            "<h2 style='color:#e50914'>This link has expired</h2>" +
            "<p>Open the token setup on the TV again and scan the new QR code.</p></div></body></html>";
    }

    // The address a phone on the same home network can reach. Asks Android for the
    // Wi-Fi / Ethernet network (active one first). The old "first interface with an
    // IPv4 address" could pick a VPN, Wi-Fi Direct or virtual interface — on an
    // NVIDIA Shield the QR then pointed somewhere the phone couldn't connect to.
    private String getLocalIpAddress() {
        try {
            ConnectivityManager cm = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null) {
                String ip = lanIpv4(cm, cm.getActiveNetwork());
                if (ip != null) return ip;
                for (Network n : cm.getAllNetworks()) {
                    ip = lanIpv4(cm, n);
                    if (ip != null) return ip;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "ConnectivityManager lookup failed", e);
        }
        // Fallback: Wi-Fi / Ethernet interfaces by name, private addresses only.
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces.hasMoreElements()) {
                NetworkInterface iface = interfaces.nextElement();
                String name = iface.getName();
                if (!iface.isUp() || iface.isLoopback() || iface.isVirtual() || name == null
                        || !(name.startsWith("wlan") || name.startsWith("eth"))) continue;
                Enumeration<InetAddress> addresses = iface.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress addr = addresses.nextElement();
                    if (addr instanceof Inet4Address && addr.isSiteLocalAddress()) {
                        return addr.getHostAddress();
                    }
                }
            }
        } catch (Exception e) {
            Log.e(TAG, "Error getting local IP", e);
        }
        return null;
    }

    // IPv4 address of a Wi-Fi or Ethernet network (never a VPN or mobile data).
    private static String lanIpv4(ConnectivityManager cm, Network n) {
        if (n == null) return null;
        NetworkCapabilities caps = cm.getNetworkCapabilities(n);
        if (caps == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                || !(caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                     || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) return null;
        LinkProperties lp = cm.getLinkProperties(n);
        if (lp == null) return null;
        for (LinkAddress la : lp.getLinkAddresses()) {
            InetAddress a = la.getAddress();
            if (a instanceof Inet4Address && !a.isLoopbackAddress() && !a.isLinkLocalAddress()) {
                return a.getHostAddress();
            }
        }
        return null;
    }

    private String getPhoneSetupHtml() {
        return "<!DOCTYPE html><html><head><meta charset='utf-8'>" +
            "<meta name='viewport' content='width=device-width,initial-scale=1'>" +
            "<title>Rush Flix — Add TMDB Token</title>" +
            "<style>*{box-sizing:border-box;margin:0;padding:0}" +
            "body{background:#0a0a0a;color:#fff;font-family:system-ui,sans-serif;" +
            "display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px}" +
            ".card{background:#1a1a1a;border-radius:16px;padding:32px 24px;max-width:480px;width:100%;text-align:center}" +
            ".logo{font-size:20px;font-weight:900;letter-spacing:.15em;color:#e50914;margin-bottom:16px}" +
            "h1{font-size:20px;font-weight:700;margin:0 0 16px}" +
            "p{font-size:14px;color:#aaa;line-height:1.7;margin-bottom:20px;text-align:left}" +
            "a{color:#e50914}" +
            "textarea{width:100%;background:#111;border:1px solid #333;border-radius:8px;" +
            "color:#fff;font-size:13px;padding:12px;resize:vertical;font-family:monospace}" +
            ".err{color:#e50914;font-size:13px;margin:10px 0 0;text-align:left;display:none}" +
            "button{margin-top:20px;width:100%;background:#e50914;color:#fff;border:none;" +
            "border-radius:8px;padding:16px;font-size:16px;font-weight:700;cursor:pointer}" +
            ".done{padding:24px 0;display:none}" +
            ".check{font-size:52px;color:#22c55e;margin-bottom:12px}" +
            ".done p{color:#aaa;font-size:16px;text-align:center}</style></head>" +
            "<body><div class='card'>" +
            "<div class='logo'>RUSH · FLIX</div>" +
            "<div id='form'>" +
            "<h1>Add TMDB Token</h1>" +
            "<p>Go to <a href='https://www.themoviedb.org/settings/api' target='_blank'>themoviedb.org → Settings → API</a>" +
            " and copy the <strong>API Read Access Token</strong> (long JWT starting with eyJ…).</p>" +
            "<textarea id='t' rows='5' placeholder='Paste token here (eyJ…)'></textarea>" +
            "<p class='err' id='err'>Could not reach TV. Make sure phone and TV are on the same Wi-Fi.</p>" +
            "<button onclick='send()' id='btn'>Send to TV</button>" +
            "</div>" +
            "<div class='done' id='done'>" +
            "<div class='check'>✓</div>" +
            "<p>Token received. Check your TV — it should load now.</p>" +
            "</div></div>" +
            "<script>" +
            "async function send(){" +
            "var t=document.getElementById('t').value.trim();" +
            "if(!t)return;" +
            "var btn=document.getElementById('btn'),err=document.getElementById('err');" +
            "btn.textContent='Sending…';btn.disabled=true;err.style.display='none';" +
            "try{" +
            "var c=new URLSearchParams(location.search).get('c')||'';" +
            "var r=await fetch('/api/submit-token',{method:'POST'," +
            "headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t,code:c})});" +
            "if(r.ok){document.getElementById('form').style.display='none';" +
            "document.getElementById('done').style.display='block';}" +
            "else{throw new Error();}" +
            "}catch(e){" +
            "err.style.display='block';btn.textContent='Send to TV';btn.disabled=false;" +
            "}}" +
            "</script></body></html>";
    }
}
