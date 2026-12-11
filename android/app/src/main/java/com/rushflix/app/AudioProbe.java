package com.rushflix.app;

import android.app.Activity;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.util.Log;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.util.Collections;

// Audio languages of a title BEFORE it's played (movie / series page "Audio" button:
// the list is always there, this only marks which languages the stream has).
//
// AUDIO_HOOK runs in every frame of a player page. Whenever the player loads an HLS
// master playlist it reads the audio renditions (#EXT-X-MEDIA:TYPE=AUDIO →
// LANGUAGE / NAME) and reports them as ISO-639-1 codes via RushFlixAudio.found(csv).
// In the real player (overlay) it also rewrites that playlist so the language the
// viewer picked (RushFlixAudio.wanted()) is the DEFAULT track — the player then
// starts in it by itself, whatever player the server uses.
//
// AudioProbe loads the first server's player in a hidden, muted WebView behind the
// app, presses its Play like the overlay does, waits for the master playlist, then
// throws the WebView away. ~10–20 s; gives up after PROBE_TIMEOUT_MS (answer "",
// "couldn't check"). Nothing of this is ever shown.
final class AudioProbe {
    private static final String TAG = "AudioProbe";
    private static final long PROBE_TIMEOUT_MS = 30000;

    static final String AUDIO_HOOK =
        "(function(){if(window.__rfAud)return;window.__rfAud=1;" +
        "var C3={eng:'en',hin:'hi',mar:'mr',ita:'it',spa:'es',fre:'fr',fra:'fr',ger:'de',deu:'de',jpn:'ja',kor:'ko'," +
        "tam:'ta',tel:'te',por:'pt',rus:'ru',chi:'zh',zho:'zh',ara:'ar',tur:'tr',pol:'pl',dut:'nl',nld:'nl',ben:'bn'," +
        "mal:'ml',kan:'kn',guj:'gu',pan:'pa',urd:'ur',tha:'th',vie:'vi',ind:'id',swe:'sv',dan:'da',nor:'no',fin:'fi'," +
        "gre:'el',ell:'el',heb:'he',ukr:'uk',ces:'cs',cze:'cs',hun:'hu',ron:'ro',rum:'ro',fil:'tl',tgl:'tl',may:'ms',msa:'ms'};" +
        "var NM={english:'en',hindi:'hi',marathi:'mr',italian:'it',italiano:'it',spanish:'es',french:'fr',german:'de'," +
        "japanese:'ja',korean:'ko',tamil:'ta',telugu:'te',portuguese:'pt',russian:'ru',chinese:'zh',mandarin:'zh'," +
        "cantonese:'zh',arabic:'ar',turkish:'tr',polish:'pl',dutch:'nl',bengali:'bn',malayalam:'ml',kannada:'kn'," +
        "gujarati:'gu',punjabi:'pa',urdu:'ur',thai:'th',vietnamese:'vi',indonesian:'id'};" +
        "function attr(l,k){var m=new RegExp(k+'=\"([^\"]*)\"').exec(l);return m?m[1]:'';}" +
        "function code(l){var g=attr(l,'LANGUAGE').toLowerCase().split(/[-_]/)[0];if(/^[a-z]{2}$/.test(g))return g;if(C3[g])return C3[g];" +
        "var n=attr(l,'NAME').toLowerCase().replace(/\\(.*?\\)|\\[.*?\\]/g,' ').trim().split(/[^a-z]+/)[0];return NM[n]||'';}" +
        "function isAud(l){return l.indexOf('#EXT-X-MEDIA:')===0&&/TYPE=AUDIO/.test(l);}" +
        "function want(){try{return (window.RushFlixAudio&&RushFlixAudio.wanted())||'';}catch(e){return '';}}" +
        "function seen(t){if(typeof t!=='string'||t.indexOf('#EXTM3U')<0||(t.indexOf('#EXT-X-STREAM-INF')<0&&t.indexOf('TYPE=AUDIO')<0))return t;" +
        "var ls=t.split('\\n'),cs=[];ls.forEach(function(l){if(isAud(l)){var c=code(l);if(c&&cs.indexOf(c)<0)cs.push(c);}});" +
        "try{if(window.RushFlixAudio)RushFlixAudio.found(cs.join(','));}catch(e){}" +
        "var w=want();if(!w||cs.indexOf(w)<0)return t;" +
        "return ls.map(function(l){if(!isAud(l))return l;var v=code(l)===w?'YES':'NO';" +
        "l=/DEFAULT=/.test(l)?l.replace(/DEFAULT=(YES|NO)/,'DEFAULT='+v):l+',DEFAULT='+v;" +
        "l=/AUTOSELECT=/.test(l)?l.replace(/AUTOSELECT=(YES|NO)/,'AUTOSELECT='+v):l+',AUTOSELECT='+v;return l;}).join('\\n');}" +
        "try{var P=XMLHttpRequest.prototype,rt=Object.getOwnPropertyDescriptor(P,'responseText'),rs=Object.getOwnPropertyDescriptor(P,'response');" +
        "Object.defineProperty(P,'responseText',{configurable:true,get:function(){return seen(rt.get.call(this));}});" +
        "Object.defineProperty(P,'response',{configurable:true,get:function(){var r=rs.get.call(this);" +
        "return (this.responseType===''||this.responseType==='text')?seen(r):r;}});}catch(e){}" +
        "try{var tx=Response.prototype.text;Response.prototype.text=function(){return tx.call(this).then(seen);};}catch(e){}" +
        "})();";

    // Probe page only: never make a sound, never open windows.
    private static final String PROBE_MUTE =
        "(function(){try{window.open=function(){return null;};}catch(e){}" +
        "try{var p=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){this.muted=true;this.volume=0;return p.apply(this,arguments);};}catch(e){}" +
        "document.addEventListener('playing',function(e){try{e.target.muted=true;}catch(x){}},true);})();";

    interface Done { void result(String codesCsv); }

    private final Activity activity;
    private final AdBlocker adBlocker;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebView web;
    private Done done;
    private volatile String host;

    AudioProbe(Activity activity, AdBlocker adBlocker) {
        this.activity = activity;
        this.adBlocker = adBlocker;
    }

    // UI thread. A new probe replaces any running one (its callback is dropped).
    void start(String url, Done d) {
        stop();
        done = d;
        host = Uri.parse(url).getHost();
        try {
            web = new WebView(activity);
        } catch (Exception e) {
            Log.w(TAG, "no WebView", e);
            finish("");
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, PROBE_MUTE + AUDIO_HOOK, Collections.singleton("*"));
        }
        web.addJavascriptInterface(new Object() {
            @JavascriptInterface public String wanted() { return ""; }
            // "none" = the stream has one audio track ("" stays "couldn't check" — timeout).
            @JavascriptInterface public void found(String csv) {
                handler.post(() -> finish(csv == null || csv.isEmpty() ? "none" : csv));
            }
        }, "RushFlixAudio");
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView v, boolean dialog, boolean gesture, Message msg) { return false; }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                if (adBlocker.isBlocked(r.getUrl().getHost(), host)) return adBlocker.emptyResponse();
                return super.shouldInterceptRequest(v, r);
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame() || r.isRedirect()) return false;
                String h = r.getUrl().getHost();
                return h == null || !h.equals(host); // ad redirects: stay on the player
            }
            @Override
            public void onPageFinished(WebView v, String u) {
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
                    v.evaluateJavascript(PROBE_MUTE + AUDIO_HOOK, null);
                }
            }
        });
        // Full size (players lay out for a real screen) but behind the app and see-through.
        web.setFocusable(false);
        web.setAlpha(0.01f);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
        decor.addView(web, 0, new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(url);
        // The landing page needs its Play pressed before the stream loads (as in the overlay).
        for (long at : new long[] { 3000, 5500, 8000, 11000 }) handler.postDelayed(this::tapCentre, at);
        handler.postDelayed(() -> finish(""), PROBE_TIMEOUT_MS);
    }

    private void tapCentre() {
        if (web == null) return;
        float x = web.getWidth() / 2f, y = web.getHeight() / 2f;
        long t = SystemClock.uptimeMillis();
        MotionEvent down = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, x, y, 0);
        MotionEvent up = MotionEvent.obtain(t, t + 50, MotionEvent.ACTION_UP, x, y, 0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        web.dispatchTouchEvent(down);
        web.dispatchTouchEvent(up);
        down.recycle();
        up.recycle();
    }

    private void finish(String csv) {
        Done d = done;
        done = null;
        stop();
        if (d != null) d.result(csv == null ? "" : csv);
    }

    // UI thread. Tears the hidden player down (no callback).
    void stop() {
        handler.removeCallbacksAndMessages(null);
        done = null;
        WebView w = web;
        web = null;
        if (w != null) {
            ViewGroup p = (ViewGroup) w.getParent();
            if (p != null) p.removeView(w);
            w.stopLoading();
            w.loadUrl("about:blank");
            w.destroy();
        }
    }
}
