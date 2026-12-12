package com.rushflix.app;

import android.content.pm.PackageManager;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.os.SystemClock;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "MainActivity";
    private volatile TokenRelayServer tokenRelayServer; // read from the JS bridge thread
    private WebView overlayWebView;
    private boolean overlayVisible = false;
    private volatile double pendingSeekTo = 0;
    // Players currently playing ("overlay", "live", "video"). While any is
    // playing the screen is kept on so the TV screensaver doesn't start.
    // UI thread only.
    private final Set<String> keepAwakeReasons = new HashSet<>();
    // Host of the embed URL currently loaded — top-level navigations elsewhere are ads.
    // volatile: read by shouldInterceptRequest on WebView network threads.
    private volatile String playerHost = null;
    // Audio language picked on the movie / series page ("" = the stream's own default).
    private volatile String audioLang = "";
    private AudioProbe audioProbe; // UI thread only
    // Drops ad/tracker requests made inside the player (assets/adblock/domains.txt).
    private final AdBlocker adBlocker = new AdBlocker();
    // True once PLAYER_SCRIPT found a <video> in any frame of the current player page.
    private volatile boolean videoAttached = false;
    // Remote is driving the player's own buttons/menus (set by PLAYER_SCRIPT).
    private volatile boolean controlsMode = false;
    // Autoplay next episode: episodes finished in a row with no remote press / tap.
    // At AUTOPLAY_LIMIT the next one waits behind "Are you still watching?".
    private static final int AUTOPLAY_LIMIT = 3;
    private volatile int autoStreak = 0;
    private volatile String lastEpisode = null;
    // URL the overlay player was opened with (…/tv/{id}/{s}/{e}); next episodes reuse it.
    private volatile String playerUrl = null;
    // Label of the next episode to open HELD behind the still-watching prompt ("" = none).
    private volatile String pendingHold = "";
    // Our own centre taps (landing Play button) must not count as "someone's watching".
    private volatile boolean syntheticTouch = false;
    // Phone / tablet: double tap the left or right part of the player = 10 s back /
    // forward (each further quick tap there adds 10 s). The first tap still reaches the
    // player; the second (and later) ones are ours. UI thread only.
    private static final long DOUBLE_TAP_MS = 400;
    private static final float SIDE_ZONE = 0.35f;
    private static final int TAP_SEEK_S = 10;
    private long tapAt = 0;
    private int tapSide = 0;
    private boolean tapSwallow = false;
    private int tapTotal = 0;
    private TextView seekBubble;
    // False when the WebView can't inject at document start → onPageFinished fallback.
    private boolean scriptInAllFrames = false;
    // Pointer mode: before the video exists (landing page, a "slide the puzzle" check)
    // the arrows move an on-screen pointer and OK presses / releases a finger there,
    // so the viewer can drag a slider with the remote. UI thread only.
    private boolean pointerMode = false;
    private boolean pointerDown = false;
    private float pointerX, pointerY;
    private long pointerDownTime;
    private View pointerView;
    private TextView pointerHint;
    // PLAYER_SCRIPT saw a puzzle check and nothing has played since: arrows go to the
    // pointer even though a <video> may already exist under the puzzle.
    private volatile boolean puzzleUp = false;
    // The video has really played since this page loaded. Until then the arrows drive
    // the pointer: seeking / player buttons are no use before playback, and a puzzle
    // the script can't read (canvas, image text) still gets a pointer.
    private volatile boolean everPlayed = false;

    // ── Backup servers (Cineby first, then FMHY-listed embeds; list comes from the
    // app: utils/api.js getServerUrls). If no video plays within SERVER_WAIT_MS — or
    // the page says "not found" — the next server is loaded at the same position.
    // Server menu: Back while nothing has played yet, or hold Down while playing;
    // on phones tap the "Server" label. UI thread only unless noted.
    private static final long SERVER_WAIT_MS = 25000;
    private String[] serverUrls = new String[0];
    private String[] serverNames = new String[0];
    private String[] serverIds = new String[0];
    private int serverIndex = 0;
    // The viewer picked this server from the menu: it's never skipped automatically
    // (no 25 s move, no "not found" move). Resets for the next title.
    private volatile boolean manualServer = false;
    private double startSeekTo = 0;                 // resume point the player was opened with
    private volatile double lastPlayTime = 0;       // latest reported position (any server)
    private volatile boolean notFoundSeen = false;  // this page already reported "not found"
    private volatile boolean serverOkSent = false;  // told the app this server played
    private TextView serverChip;
    private final Runnable serverWatch = this::serverWatchdog;
    private final Runnable hideServerChip = () -> { if (serverChip != null) serverChip.setVisibility(View.GONE); };
    private LinearLayout serverPanel;
    private boolean serverPanelOpen = false;
    private int serverPanelSel = 0;

    // Runs in EVERY frame of the overlay WebView (embed players nest the real
    // <video> inside cross-origin iframes, which evaluateJavascript can't reach).
    // - blocks window.open popups
    // - finds the <video>, autoplays it, reports progress via RushFlixProgress
    //   (Java interfaces are exposed to all frames)
    // - window.__rfCmd(action, value) applies toggle / seek_rel / seek_abs to this
    //   frame's video and relays the command to every child frame via postMessage
    // - each command carries an id and is applied once per frame: embed pages
    //   (Cineby / vsembed) also forward parent messages to their player frame, so
    //   without the id a toggle arrived twice (pause → instant resume)
    // - refuses <script src> from third-party throwaway-TLD hosts: the QR-scam ad
    //   loader arrives that way. Video streams also use such domains but via
    //   fetch/XHR, which stays allowed (blocking those domains outright broke playback)
    private static final String PLAYER_SCRIPT =
        "(function(){" +
        "if(window.__rfInit)return;window.__rfInit=1;" +
        "try{window.open=function(){return null;};}catch(e){}" +
        // Cineby keeps its own movie position and resumes from it, which would override
        // a start-over. The app's saved time (seek_abs) is the only resume source.
        "try{Object.keys(localStorage).forEach(function(k){if(k.indexOf('vs_mov_')===0)localStorage.removeItem(k);});}catch(e){}" +
        "var BAD=/\\.(cfd|cyou|sbs|space|rest|icu|buzz|quest|click|bond|mom|lol|autos|boats|yachts|motorcycles|beauty|hair|skin|makeup|pics|monster|cam)$/i;" +
        "function badSrc(u){try{var h=new URL(u,location.href).hostname;return h!==location.hostname&&BAD.test(h);}catch(e){return false;}}" +
        "try{var sd=Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype,'src');" +
        "Object.defineProperty(HTMLScriptElement.prototype,'src',{configurable:true,get:sd.get," +
        "set:function(u){if(badSrc(u)){this.type='rf/blocked';return;}sd.set.call(this,u);}});" +
        "var sa=Element.prototype.setAttribute;" +
        "Element.prototype.setAttribute=function(n,u){" +
        "if(this instanceof HTMLScriptElement&&String(n).toLowerCase()==='src'&&badSrc(u)){this.type='rf/blocked';return;}" +
        "return sa.apply(this,arguments);};}catch(e){}" +
        // Puzzle / human check shown instead of the video: report which site serves it
        // (host, path start, third-party script/frame hosts; never query strings) so it
        // can be identified from Feedback. Checks for ~3 min and stops once a video is
        // really playing: Cineby shows the puzzle over its player, so a <video> may exist.
        "var pzN=0,nfN=0;function pz(){var pv=document.querySelector('video');" +
        "if(pzN++>120||(pv&&pv.currentTime>0.5))return;var b=document.body;" +
        "var t=b?(b.innerText||b.textContent||''):'';" +
        // Error page instead of a player (title not on this server): short page text that
        // says so, seen on two checks in a row → the app tries the next server at once.
        "if(t.length<300&&/(not found|no (available )?(sources?|servers?|streams?|links?)( found)?|(video|media|file|content) (is )?unavailable|failed to (load|fetch)|could ?n.?t (be )?(found|loaded)|404)/i.test(t)){" +
        "if(++nfN>=2){try{RushFlixProgress.notFound(t.replace(/\\s+/g,' ').trim().slice(0,80));}catch(x){}return;}}else nfN=0;" +
        "if(/slide to complete|drag the slider|fit the puzzle|complete the puzzle|verify you are human|captcha/i.test(t)){" +
        "var hs={};[].forEach.call(document.querySelectorAll('script[src],iframe[src]'),function(e){" +
        "try{var h=new URL(e.getAttribute('src'),location.href).hostname;if(h&&h!==location.hostname)hs[h]=1;}catch(x){}});" +
        "try{RushFlixProgress.puzzle(location.hostname,location.pathname.split('/').slice(0,3).join('/')," +
        "Object.keys(hs).slice(0,12).join(' '),t.replace(/\\s+/g,' ').trim().slice(0,100));}catch(x){}return;}" +
        "setTimeout(pz,1500);}setTimeout(pz,1500);" +
        "var v=null,ctl=false,sel=-1,opener=null;" +
        // The player's own wrapper (Cineby: #player). Its show/hide timer runs on pointer
        // events, so wake() = synthetic pointermove → bar shows, 2.8 s auto-hide restarts.
        // Remote commands that bypass the player UI must wake() or the bar never hides.
        "function root(){return document.querySelector('#player')||(v&&v.parentElement)||document.body;}" +
        "var lastAct=0;" +
        "['pointermove','pointerdown','keydown'].forEach(function(t){document.addEventListener(t,function(){lastAct=Date.now();},true);});" +
        "function wake(){lastAct=Date.now();try{var r=root(),b=r.getBoundingClientRect(),o={bubbles:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2};" +
        "r.dispatchEvent(new PointerEvent('pointermove',o));if(!cb()){var t=v||r;t.dispatchEvent(new PointerEvent('pointermove',o));t.dispatchEvent(new MouseEvent('mousemove',o));}}catch(e){}}" +
        "function vis(e){var r=e.getBoundingClientRect();if(r.width<2||r.height<2)return false;" +
        "var cs=getComputedStyle(e);return cs.display!=='none'&&cs.visibility!=='hidden'&&cs.pointerEvents!=='none';}" +
        // Cineby's own player (custom bar, #controls). Any other server's player (Vidrock,
        // VixSrc = JW Player, VidNest…) uses the generic controls mode below.
        "function cb(){return !!document.querySelector('#controls button.jw-btn');}" +
        // Generic controls mode: every visible button / menu item on screen; the arrows move
        // by position (nearest in that direction), OK clicks, Back closes a menu it opened.
        // Skips cast / AirPlay / PiP / fullscreen / download / share (no use on a TV).
        "var G='button,[role=button],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=option],[role=tab],[role=radio],select,.jw-settings-content-item';" +
        "var SKIP=/cast|airplay|picture.in.picture|\\bpip\\b|full.?screen|download|share/i,gOpen=null;" +
        "function gvis(e){if(!vis(e))return false;var cs=getComputedStyle(e);if(cs.opacity<0.05)return false;" +
        "for(var p=e.parentElement,k=0;p&&k<8;p=p.parentElement,k++){if(getComputedStyle(p).opacity<0.05)return false;}return true;}" +
        // Plus plain clickable boxes (Vidrock's quality rows are <div>s with a pointer
        // cursor): the outermost pointer element only. Never links, never the wide seek bar.
        "function gItems(){var W=innerWidth,H=innerHeight;var c=[].slice.call(document.querySelectorAll(G));" +
        "[].forEach.call(document.querySelectorAll('div,span,li,label'),function(e){if(c.indexOf(e)>=0)return;var p=e.parentElement;" +
        "if(getComputedStyle(e).cursor==='pointer'&&!(p&&getComputedStyle(p).cursor==='pointer')&&!e.closest('a,button'))c.push(e);});" +
        "var l=c.filter(function(e){" +
        "if(e.disabled||e.closest('[aria-hidden=\"true\"]')||!gvis(e))return false;var r=e.getBoundingClientRect();" +
        "if(r.width*r.height>W*H*0.25||r.width>W*0.6||r.right<0||r.bottom<0||r.left>W||r.top>H)return false;" +
        "return !SKIP.test((e.getAttribute('aria-label')||'')+' '+(e.title||'')+' '+e.id+' '+(typeof e.className==='string'?e.className:''));});" +
        "return l.filter(function(e){return !l.some(function(o){return o!==e&&e.contains(o);});});}" +
        "function gStart(l){for(var i=0;i<l.length;i++){var s=(l[i].getAttribute('aria-label')||'')+' '+(l[i].title||'');if(/^\\s*(play|pause)\\b/i.test(s))return i;}" +
        "var b=0;for(i=1;i<l.length;i++){var r=l[i].getBoundingClientRect(),q=l[b].getBoundingClientRect();if(r.top>q.top+8||(Math.abs(r.top-q.top)<=8&&r.left<q.left))b=i;}return b;}" +
        // While a menu it opened is showing, the arrows stay inside that menu.
        "function gMove(d){var l=gItems();if(!l.length)return;var c=document.querySelector('.rf-focus');" +
        "if(!c||l.indexOf(c)<0){sel=gStart(l);mark(l);return;}" +
        "var pool=l;if(gOpen&&gOpen.items.some(gvis)){var m=l.filter(function(x){return gOpen.base.indexOf(x)<0;});if(m.length&&m.indexOf(c)>=0)pool=m;}" +
        "var a=c.getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2,best=null,bs=1e9;" +
        "for(var i=0;i<pool.length;i++){if(pool[i]===c)continue;var r=pool[i].getBoundingClientRect(),dx=r.left+r.width/2-ax,dy=r.top+r.height/2-ay,s;" +
        "if(d===1){if(dx>-4)continue;s=-dx+Math.abs(dy)*3;}else if(d===2){if(dx<4)continue;s=dx+Math.abs(dy)*3;}" +
        "else if(d===3){if(dy>-4)continue;s=-dy+Math.abs(dx)*2;}else{if(dy<4)continue;s=dy+Math.abs(dx)*2;}" +
        "if(s<bs){bs=s;best=pool[i];}}if(best){sel=l.indexOf(best);mark(l);}}" +
        "function isClose(x){return /^\\s*(\u00d7|\u2715|x|close)\\s*$/i.test(x.getAttribute('aria-label')||x.textContent||'');}" +
        "function gOk(e){var before=gItems();opener=e;" +
        "if(e.tagName==='SELECT'){e.selectedIndex=(e.selectedIndex+1)%e.options.length;e.dispatchEvent(new Event('change',{bubbles:true}));}else e.click();" +
        "setTimeout(function(){if(!ctl)return;var l=gItems(),nw=l.filter(function(x){return before.indexOf(x)<0;});" +
        "if(nw.length){var inMenu=gOpen&&gOpen.items.some(gvis)&&gOpen.base.indexOf(e)<0;" +
        "gOpen={opener:inMenu?gOpen.opener:e,base:inMenu?gOpen.base:before,items:nw};" +
        "var k=nw.filter(function(x){return !isClose(x);});var pk=k.length?k:nw;sel=l.indexOf(pk[pick(pk)]);}" +
        "else{var i=l.indexOf(e);sel=i>=0?i:gStart(l);}" +
        "mark(l);wake();},250);}" +
        "function gBack(){var m=gOpen;gOpen=null;if(m&&m.items.some(gvis)){" +
        "var t=document.activeElement||document.body;t.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',keyCode:27,bubbles:true}));" +
        "setTimeout(function(){if(m.items.some(gvis)&&m.opener&&gvis(m.opener))m.opener.click();" +
        "setTimeout(function(){var l=gItems(),i=l.indexOf(m.opener);sel=i>=0?i:gStart(l);mark(l);wake();},200);},150);return;}" +
        "setCtl(false);wake();}" +
        // Leave generic controls mode once the player hides its bar (nothing highlighted on screen).
        "setInterval(function(){if(!ctl||cb()||document.getElementById('rf-still')||document.getElementById('rf-next'))return;" +
        "var f=document.querySelector('.rf-focus');if((!f||!gvis(f))&&Date.now()-lastAct>2500)setCtl(false);},1000);" +
        // Controls mode: remote highlight over the player's buttons / open menu items.
        "function items(){var ps=document.getElementById('rf-still')||document.getElementById('rf-next');if(ps)return [].slice.call(ps.querySelectorAll('button'));" +
        "if(!cb())return gItems();" +
        "var m=document.querySelector('.jw-menu.is-open');" +
        "var l=m?m.querySelectorAll('.jw-row,.jw-result,.jw-menu-close,button,select,input')" +
        ":document.querySelectorAll('#controls button.jw-btn,#rew,#bigPlay,#fwd,#upnextPlay,#upnextCancel');" +
        "return [].filter.call(l,function(e){return vis(e)&&!/^(airBtn|castBtn|fsBtn)$/.test(e.id);});}" +
        "function css(){if(document.getElementById('rf-st'))return;var s=document.createElement('style');s.id='rf-st';" +
        "s.textContent='.rf-focus{outline:3px solid #e50914!important;outline-offset:2px!important;border-radius:6px}';" +
        "(document.head||document.documentElement).appendChild(s);}" +
        "function mark(l){[].forEach.call(document.querySelectorAll('.rf-focus'),function(e){e.classList.remove('rf-focus');});" +
        "if(sel>=0&&l[sel]){l[sel].classList.add('rf-focus');try{l[sel].scrollIntoView({block:'nearest'});}catch(e){}}}" +
        "function setCtl(on){if(ctl===on)return;ctl=on;if(!on){sel=-1;mark([]);}" +
        "try{RushFlixProgress.controlsMode(on);}catch(e){}}" +
        // Other players show their bar a moment after the wake-up mouse move.
        "function ctlEnter(){wake();if(!cb()&&!document.getElementById('rf-still')&&!document.getElementById('rf-next')){" +
        "setTimeout(function(){var l=gItems();if(!l.length)return;css();setCtl(true);gOpen=null;sel=gStart(l);mark(l);wake();},250);return;}" +
        "var l=items();if(!l.length)return;css();setCtl(true);" +
        "var p=l.indexOf(document.querySelector('#play'));if(p<0)p=l.indexOf(document.querySelector('#bigPlay'));" +
        "sel=p>=0?p:0;mark(l);}" +
        // dir: 1=left 2=right 3=up 4=down. Bar = left/right; open menu = up/down (left/right too).
        "function ctlMove(d){wake();if(!cb()&&!document.getElementById('rf-still')&&!document.getElementById('rf-next')){gMove(d);return;}" +
        "var l=items();if(!l.length)return;" +
        "var cur=l.indexOf(document.querySelector('.rf-focus'));if(cur<0)cur=0;" +
        "var menu=!!document.querySelector('.jw-menu.is-open,#rf-still,#rf-next');" +
        "var st=menu?((d===2||d===4)?1:-1):(d===2?1:d===1?-1:0);" +
        "sel=Math.max(0,Math.min(l.length-1,cur+st));mark(l);}" +
        "function ctlOk(){var l=items(),e=document.querySelector('.rf-focus')||l[sel];if(!e)return;" +
        "if(!cb()&&!document.getElementById('rf-still')&&!document.getElementById('rf-next')){gOk(e);return;}" +
        "if(!document.querySelector('.jw-menu.is-open'))opener=e;" +
        "if(e.tagName==='SELECT'){e.selectedIndex=(e.selectedIndex+1)%e.options.length;" +
        "e.dispatchEvent(new Event('change',{bubbles:true}));}else e.click();" +
        "setTimeout(function(){if(!ctl)return;var l2=items(),i=l2.indexOf(e);sel=i>=0?i:pick(l2);mark(l2);wake();},150);}" +
        // Menu just opened / rebuilt: start on its selected row, else its first row.
        "function pick(l){for(var i=0;i<l.length;i++)if(/(^|\\s)(active|selected|is-active)(\\s|$)/.test(l[i].className)||l[i].getAttribute('aria-checked')==='true')return i;" +
        "for(i=0;i<l.length;i++)if(!l[i].classList.contains('jw-menu-close'))return i;return 0;}" +
        // Back: close an open menu (player's own Escape handler) else leave controls mode.
        "function ctlBack(){if(document.getElementById('rf-still')){stillStop();return;}" +
        "var rn=document.getElementById('rf-no');if(rn){rn.click();return;}" +
        "if(!cb()){gBack();return;}" +
        "if(document.querySelector('.jw-menu.is-open')){" +
        "document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));" +
        "[].forEach.call(document.querySelectorAll('.jw-menu.is-open'),function(m){m.classList.remove('is-open');});" +
        "setTimeout(function(){var l=items();sel=Math.max(0,l.indexOf(opener));mark(l);wake();},120);" +
        "return;}setCtl(false);wake();}" +
        // Play/pause through the player's own button when it's showing (keeps its UI in sync).
        "function setPlaying(want){if(!v||want===!v.paused)return;var b=document.querySelector('#play');" +
        "if(b&&vis(b))b.click();else if(want)v.play().catch(function(){});else v.pause();}" +
        // ── Autoplay next episode, Netflix-style ──
        // Cineby's auto-next is switched on only so it works out WHICH episode is next
        // (it shows #upnext with the S/E). Its own in-place load is cancelled: its
        // single-use stream pass expires ~1 min after the page opens, so after a real
        // episode it failed (media unavailable / replayed the old episode). Instead the
        // app reloads the player on the next episode (fresh page, fresh pass) after our
        // own 8 s countdown. Java counts episodes finished with no remote press/tap; at
        // the limit the next episode is reloaded HELD (paused) behind the
        // Are-you-still-watching prompt — no timeout, it stays until Continue / Stop / Back.
        "var hold=false,nx=false,holdChecked=false;" +
        "function pad2(x){return (x<10?'0':'')+x;}" +
        "function box(id){var d=document.createElement('div');d.id=id;return d;}" +
        "function btn(id,label,bg){var x=document.createElement('button');x.id=id;x.textContent=label;" +
        "x.style.cssText='font-size:20px;padding:12px 28px;border:0;border-radius:8px;color:#fff;cursor:pointer;background:'+bg;return x;}" +
        "function goNext(s,e,h){try{RushFlixProgress.next(s,e,h);}catch(x){}}" +
        "function upNext(s,e){var d=box('rf-next'),t=8;" +
        "d.style.cssText='position:absolute;right:4%;bottom:14%;z-index:2147483647;background:#141414;border-radius:12px;padding:20px 24px;color:#fff;font-family:sans-serif;min-width:300px';" +
        "var h=document.createElement('div');h.style.cssText='font-size:16px;opacity:.75;margin-bottom:4px';h.textContent='Up next';" +
        "var n=document.createElement('div');n.style.cssText='font-size:24px;font-weight:700;margin-bottom:16px';n.textContent='S'+pad2(s)+' E'+pad2(e);" +
        "var a=document.createElement('div');a.style.cssText='display:flex;gap:12px';" +
        "var go=btn('rf-go','Play now ('+t+')','#e50914'),no=btn('rf-no','Cancel','#333');a.appendChild(go);a.appendChild(no);" +
        "d.appendChild(h);d.appendChild(n);d.appendChild(a);(document.getElementById('player')||document.body).appendChild(d);" +
        "var iv=setInterval(function(){t--;go.textContent='Play now ('+t+')';if(t<=0){clearInterval(iv);goNext(s,e,false);}},1000);" +
        "go.onclick=function(){clearInterval(iv);goNext(s,e,false);};" +
        "no.onclick=function(){clearInterval(iv);d.remove();setCtl(false);wake();};" +
        "css();setCtl(true);sel=0;mark(items());}" +
        "function still(label){if(document.getElementById('rf-still'))return;hold=true;" +
        "if(v&&!v.paused)v.pause();var nt=label||'';" +
        "var d=document.createElement('div');d.id='rf-still';" +
        "d.style.cssText='position:absolute;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.72);font-family:sans-serif';" +
        "var b=document.createElement('div');b.style.cssText='background:#141414;border-radius:12px;padding:32px 40px;text-align:center;color:#fff;max-width:80%';" +
        "var h=document.createElement('div');h.textContent='Are you still watching?';h.style.cssText='font-size:28px;font-weight:700;margin-bottom:8px';" +
        "var s=document.createElement('div');s.textContent=nt;s.style.cssText='font-size:18px;opacity:.75;margin-bottom:24px';" +
        "var a=document.createElement('div');a.style.cssText='display:flex;gap:16px;justify-content:center';" +
        "[['rf-cont','Continue watching','#e50914'],['rf-stop','Stop','#333']].forEach(function(o){var x=document.createElement('button');" +
        "x.id=o[0];x.textContent=o[1];x.style.cssText='font-size:20px;padding:12px 28px;border:0;border-radius:8px;color:#fff;cursor:pointer;background:'+o[2];a.appendChild(x);});" +
        "b.appendChild(h);b.appendChild(s);b.appendChild(a);d.appendChild(b);" +
        "(document.getElementById('player')||document.body).appendChild(d);" +
        "d.querySelector('#rf-cont').onclick=stillContinue;d.querySelector('#rf-stop').onclick=stillStop;" +
        "css();setCtl(true);sel=0;mark(items());}" +
        "function stillContinue(){var d=document.getElementById('rf-still');if(d)d.remove();hold=false;setCtl(false);" +
        "if(v)v.play().catch(function(){});wake();}" +
        "function stillStop(){try{RushFlixProgress.stop();}catch(e){}}" +
        "function apply(a,x){" +
        "if(!v)return;" +
        "if(hold&&(a==='toggle'||a==='play')){stillContinue();return;}" +
        "var rg=document.getElementById('rf-go');if(rg&&(a==='toggle'||a==='play')){rg.click();return;}" +
        "if(a==='toggle'){setPlaying(v.paused);wake();}" +
        "else if(a==='play'){setPlaying(true);wake();}" +
        "else if(a==='pause'){setPlaying(false);wake();}" +
        "else if(a==='seek_rel'){v.currentTime=Math.max(0,Math.min(v.currentTime+x,v.duration||Infinity));wake();}" +
        // Phone double tap: same seek; if the double tap's first tap paused the video
        // (players pause on a tap), it keeps playing.
        "else if(a==='seek_tap'){var was=!v.paused||Date.now()-(v.__rfPauseAt||0)<900;" +
        "v.currentTime=Math.max(0,Math.min(v.currentTime+x,v.duration||Infinity));if(was&&v.paused)setPlaying(true);wake();}" +
        "else if(a==='seek_abs'){" +
        "if(v.readyState>=1)v.currentTime=x;" +
        "else v.addEventListener('loadedmetadata',function(){v.currentTime=x;},{once:true});}" +
        "else if(a==='ctl_enter'){ctlEnter();}" +
        "else if(a==='ctl_move'){if(ctl)ctlMove(x);}" +
        "else if(a==='ctl_ok'){if(ctl)ctlOk();}" +
        "else if(a==='ctl_back'){if(ctl)ctlBack();}" +
        "}" +
        "function relay(a,x,id){" +
        "var f=document.querySelectorAll('iframe');" +
        "for(var i=0;i<f.length;i++){" +
        "try{f[i].contentWindow.postMessage({__rf:1,action:a,value:x,id:id},'*');}catch(e){}}" +
        "}" +
        "var lastId=null;" +
        "window.__rfCmd=function(a,x,id){" +
        "id=id||(Date.now()+'-'+Math.random());" +
        "if(id===lastId)return;lastId=id;" +
        "apply(a,x);relay(a,x,id);};" +
        "window.addEventListener('message',function(e){" +
        "var d=e.data;if(d&&d.__rf===1)window.__rfCmd(d.action,d.value,d.id);" +
        // The player posts TV_STATE to its parent frame whenever its episode changes
        // (auto-next, its own episode menu) → the app saves progress under the right one.
        "else if(d&&d.type==='TV_STATE'&&d.season!=null&&d.episode!=null)" +
        "{try{RushFlixProgress.episode(Number(d.season),Number(d.episode));}catch(x){}}});" +
        "function setup(n){" +
        "if(v===n)return;v=n;window._rushflixVideo=n;" +
        // Keep the TV screen on only while this video is actually playing.
        "n.addEventListener('playing',function(){try{RushFlixProgress.playState(true);}catch(e){}});" +
        // The player hides its bar from ONE 2.8 s timer armed by pointer events, and skips
        // the hide if the video is paused when it fires (it never re-arms). Autoplay after
        // loadedmetadata / buffering often takes longer than that → bar stuck for good.
        // So: re-arm on every 'playing', plus a watchdog for any other stuck case.
        "n.addEventListener('playing',wake);" +
        "setInterval(function(){if(v===n&&!n.paused&&!document.querySelector('.jw-menu.is-open')&&" +
        "root().classList.contains('show-ui')&&Date.now()-lastAct>4000)wake();},1500);" +
        "['pause','ended','emptied','error'].forEach(function(t){" +
        "n.addEventListener(t,function(){try{RushFlixProgress.playState(false);}catch(e){}});});" +
        // Autoplay only once the player is ready. Our script sees the <video> before the
        // player's own script has attached its 'play' listener; playing that early left the
        // player thinking it was paused — on phones it then never showed its pause button.
        "if(n.readyState>=1){if(!hold)n.play().catch(function(){});}" +
        "else n.addEventListener('loadedmetadata',function(){if(!hold)n.play().catch(function(){});},{once:true});" +
        // Autoplay next: TV shows only (player frame of a series). The page sets CONFIG
        // after the <video> appears, so switch auto-next on from the 1 s check, not here.
        "n.addEventListener('ended',function(){try{RushFlixProgress.ended();}catch(e){}});" +
        "n.addEventListener('play',function(){if(hold)n.pause();});" +
        "n.addEventListener('pause',function(){n.__rfPauseAt=Date.now();});" +
        // This page was opened as the held episode (limit reached) → prompt over it.
        "function checkHold(){if(holdChecked||!document.getElementById('controls'))return;holdChecked=true;" +
        "var lab='';try{lab=RushFlixProgress.takeHold();}catch(e){}if(lab)still(lab);}" +
        "checkHold();" +
        "setInterval(function(){checkHold();" +
        "try{var C=window.CONFIG;if(C&&C.mediaType==='tv'&&C.streamBase&&!C.autoNext)C.autoNext=true;}catch(e){}" +
        "var un=document.getElementById('upnext');" +
        "if(v!==n||nx||hold||!un||getComputedStyle(un).display==='none')return;" +
        "var m=((document.getElementById('upnextTitle')||{}).textContent||'').match(/S\\s*0*(\\d+)\\s*E\\s*0*(\\d+)/i);" +
        "if(!m)return;nx=true;var cb=document.getElementById('upnextCancel');if(cb)cb.click();" +
        "var s=+m[1],e=+m[2],ok=true;try{ok=RushFlixProgress.autoNextAllowed();}catch(x){}" +
        "if(ok)upNext(s,e);else goNext(s,e,true);},1000);" +
        // Leave controls mode when the player hides its bar (no menu / prompt open).
        "try{var ro=root();new MutationObserver(function(){" +
        "if(ctl&&cb()&&!ro.classList.contains('show-ui')&&!document.querySelector('.jw-menu.is-open,#rf-still,#rf-next'))setCtl(false);" +
        "}).observe(ro,{attributes:true,attributeFilter:['class']});}catch(e){}" +
        "try{RushFlixProgress.videoReady();}catch(e){}" +
        "setInterval(function(){" +
        "if(v===n&&!n.paused&&n.duration>0){" +
        "try{RushFlixProgress.report(n.currentTime,n.duration);}catch(e){}}" +
        "},5000);" +
        "}" +
        "function find(){var n=document.querySelector('video');if(n)setup(n);}" +
        "new MutationObserver(find).observe(document,{childList:true,subtree:true});" +
        "find();" +
        "})()";

    // Exposed to the Rush Flix React app (main WebView).
    // JS calls: window.RushFlixBridge.openPlayer(url, seekTo)
    private class RushFlixBridge {
        // Backup servers: JSON [{id,name,url}, …] — first is tried first.
        @JavascriptInterface
        public void openPlayerServers(String json, double seekTo) {
            try {
                JSONArray a = new JSONArray(json);
                int n = a.length();
                if (n == 0) return;
                String[] urls = new String[n], names = new String[n], ids = new String[n];
                for (int i = 0; i < n; i++) {
                    JSONObject o = a.getJSONObject(i);
                    urls[i] = o.getString("url");
                    names[i] = o.optString("name", "Server " + (i + 1));
                    ids[i] = o.optString("id", "");
                }
                Log.d(TAG, "RushFlixBridge.openPlayerServers: " + n + " servers, first " + urls[0]);
                runOnUiThread(() -> {
                    serverUrls = urls; serverNames = names; serverIds = ids; serverIndex = 0;
                    showPlayerOverlay(urls[0], seekTo);
                });
            } catch (Exception e) {
                Log.e(TAG, "openPlayerServers: bad list", e);
            }
        }

        @JavascriptInterface
        public void openPlayer(String url, double seekTo) {
            Log.d(TAG, "RushFlixBridge.openPlayer called: " + url);
            runOnUiThread(() -> {
                serverUrls = new String[] { url };
                serverNames = new String[] { "Player" };
                serverIds = new String[] { "" };
                serverIndex = 0;
                showPlayerOverlay(url, seekTo);
            });
        }

        @JavascriptInterface
        public void closePlayer() {
            runOnUiThread(() -> hidePlayerOverlay());
        }

        @JavascriptInterface
        public void seekRelative(double delta) {
            if (!overlayVisible || overlayWebView == null) return;
            sendPlayerCommand("seek_rel", delta);
        }

        // Back pressed on the Home screen (App.jsx rushflix:backButton handler).
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finish());
        }

        // Live TV / direct-video players (src/utils/platform.js keepAwake).
        @JavascriptInterface
        public void setKeepAwake(String reason, boolean on) {
            updateKeepAwake(reason, on);
        }

        // Phone-QR token setup (src/utils/relay.js): the server runs only while the QR
        // tab is open. startRelay → {"port":N,"code":"…"} ({"port":0} = couldn't start).
        @JavascriptInterface
        public String startRelay() {
            return startTokenRelay();
        }

        @JavascriptInterface
        public void stopRelay() {
            stopTokenRelay();
        }

        // Movie / series page Audio picker (src/utils/audioLang.js, AudioProbe.java).
        // probeAudio answers via window.__rfAudioDone[id]("en,hi") — "" when nothing found.
        @JavascriptInterface
        public void probeAudio(String url, String id) {
            runOnUiThread(() -> {
                if (overlayVisible) return; // never alongside the real player
                if (audioProbe == null) audioProbe = new AudioProbe(MainActivity.this, adBlocker);
                audioProbe.start(url, csv -> {
                    WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                    if (wv == null) return;
                    String js = "(function(){var f=window.__rfAudioDone&&window.__rfAudioDone[" + JSONObject.quote(id)
                        + "];if(f)f(" + JSONObject.quote(csv) + ");})();";
                    wv.evaluateJavascript(js, null);
                });
            });
        }

        @JavascriptInterface
        public void cancelAudioProbe() {
            runOnUiThread(() -> { if (audioProbe != null) audioProbe.stop(); });
        }

        @JavascriptInterface
        public void setAudioLang(String code) {
            audioLang = code != null && code.matches("[a-z]{2}") ? code : "";
        }

        // Short message over the player (e.g. "Hindi isn't available for this title…").
        @JavascriptInterface
        public void notice(String text) {
            if (text == null || text.trim().isEmpty()) return;
            String t = text.length() > 140 ? text.substring(0, 140) : text;
            runOnUiThread(() -> Toast.makeText(MainActivity.this, t, Toast.LENGTH_LONG).show());
        }

        // Settings → Data backups (src/utils/dataTransfer.js, DataFiles.java).
        @JavascriptInterface
        public boolean isTv() {
            return DataFiles.isTv(MainActivity.this);
        }

        @JavascriptInterface
        public String saveDownload(String name, String text) {
            return DataFiles.saveDownload(MainActivity.this, name, text);
        }

        // Async: answers via window.__rfFetchDone[id](ok, body).
        @JavascriptInterface
        public void fetchText(String url, String id) {
            new Thread(() -> {
                boolean ok;
                String body;
                try {
                    body = DataFiles.fetchText(url);
                    ok = true;
                } catch (Exception e) {
                    ok = false;
                    body = e.getMessage() != null ? e.getMessage() : "Could not load that address.";
                }
                String js = "(function(){var f=window.__rfFetchDone&&window.__rfFetchDone[" + JSONObject.quote(id)
                    + "];if(f)f(" + ok + "," + JSONObject.quote(body) + ");})();";
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null) wv.post(() -> wv.evaluateJavascript(js, null));
            }, "rf-fetch").start();
        }
    }

    // Exposed to every frame of the overlay WebView.
    // PLAYER_SCRIPT calls: RushFlixProgress.videoReady() / report(currentTime, duration)
    private class RushFlixProgress {
        private final WebView main;
        RushFlixProgress(WebView wv) { main = wv; }

        @JavascriptInterface
        public void report(double currentTime, double duration) {
            lastPlayTime = currentTime;
            main.post(() -> main.evaluateJavascript(
                "window.postMessage({type:'rushflix_progress',currentTime:" +
                currentTime + ",duration:" + duration + "},'*')", null));
        }

        @JavascriptInterface
        public void playState(boolean playing) {
            updateKeepAwake("overlay", playing);
            // Playing = past any puzzle check: the pointer's job is done.
            if (playing) {
                everPlayed = true;
                puzzleUp = false;
                runOnUiThread(MainActivity.this::exitPointerMode);
                // This server works: tell the app (it starts here next time this session).
                if (!serverOkSent) {
                    serverOkSent = true;
                    runOnUiThread(() -> {
                        String id = serverIndex < serverIds.length ? serverIds[serverIndex] : "";
                        if (id.isEmpty()) return;
                        main.post(() -> main.evaluateJavascript(
                            "window.postMessage({type:'rushflix_server_ok',id:" + JSONObject.quote(id) + "},'*')", null));
                    });
                }
            }
        }

        // PLAYER_SCRIPT: the page is an error ("not found", "no sources") — next server now.
        @JavascriptInterface
        public void notFound(String text) {
            if (everPlayed || notFoundSeen) return;
            notFoundSeen = true;
            Log.w(TAG, "Server says not found: " + text + (manualServer ? " (picked, staying)" : ""));
            runOnUiThread(() -> {
                if (manualServer) showServerChip(serverName(serverIndex) + " doesn't have this · pick another server", 8000);
                else nextServerAuto();
            });
        }

        @JavascriptInterface
        public void controlsMode(boolean on) {
            controlsMode = on;
        }

        // The player switched episode in place (auto-next or its own episode menu).
        @JavascriptInterface
        public void episode(int season, int episode) {
            String key = season + "x" + episode;
            if (key.equals(lastEpisode)) return;
            lastEpisode = key;
            main.post(() -> main.evaluateJavascript(
                "window.postMessage({type:'rushflix_episode',season:" + season +
                ",episode:" + episode + "},'*')", null));
        }

        @JavascriptInterface
        public void ended() {
            autoStreak++;
            Log.d(TAG, "Episode ended, autoplay streak " + autoStreak);
        }

        @JavascriptInterface
        public boolean autoNextAllowed() {
            return autoStreak < AUTOPLAY_LIMIT;
        }
        // Autoplay: open the next episode in a fresh player page. Cineby's in-place
        // switch can't be used — its single-use stream pass expires about a minute
        // after the page loads. holdIt = limit reached: open it paused behind the prompt.
        @JavascriptInterface
        public void next(int season, int episode, boolean holdIt) {
            episode(season, episode);
            runOnUiThread(() -> loadNextEpisode(season, episode, holdIt));
        }

        // Read once by the new page's player frame: non-empty = show the prompt, held.
        @JavascriptInterface
        public String takeHold() {
            String h = pendingHold;
            pendingHold = "";
            return h;
        }

        // "Are you still watching?" → Stop: leave the player.
        @JavascriptInterface
        public void stop() {
            runOnUiThread(MainActivity.this::hidePlayerOverlay);
        }

        // PLAYER_SCRIPT found a puzzle / human check. Saved for Feedback (last 5) and,
        // on a TV, the pointer comes up so the remote can drag the slider.
        @JavascriptInterface
        public void puzzle(String host, String path, String thirdParty, String text) {
            Log.w(TAG, "Puzzle check on " + host + path + " 3p=[" + thirdParty + "]");
            try {
                JSONObject e = new JSONObject();
                e.put("time", System.currentTimeMillis());
                e.put("host", host);
                e.put("path", path);
                e.put("thirdParty", thirdParty);
                e.put("text", text);
                e.put("player", playerHost == null ? "" : playerHost);
                String js = "(function(e){try{var k='rushflix_player_diag';" +
                    "var a=JSON.parse(localStorage.getItem(k)||'[]');a.push(e);" +
                    "localStorage.setItem(k,JSON.stringify(a.slice(-5)));}catch(x){}})(" + e + ")";
                main.post(() -> main.evaluateJavascript(js, null));
            } catch (Exception ignored) {}
            puzzleUp = true;
            if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
                runOnUiThread(MainActivity.this::enterPointerMode);
            }
        }

        @JavascriptInterface
        public void videoReady() {
            videoAttached = true;
            // The puzzle can sit over an existing <video>: keep the pointer until it plays.
            if (!puzzleUp) runOnUiThread(MainActivity.this::exitPointerMode);
            // Resume position: applied once, as soon as the first video appears.
            if (pendingSeekTo > 0) {
                double seekTo = pendingSeekTo;
                pendingSeekTo = 0;
                sendPlayerCommand("seek_abs", seekTo);
            }
        }
    }

    // Keeps the screen on (no TV screensaver) while any player reports it's playing.
    // Paused / closed players release it, so a long pause still lets the TV sleep.
    private void updateKeepAwake(String reason, boolean on) {
        runOnUiThread(() -> {
            boolean changed = on ? keepAwakeReasons.add(reason) : keepAwakeReasons.remove(reason);
            if (!changed) return;
            if (keepAwakeReasons.isEmpty()) {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            Log.d(TAG, "Keep screen on: " + !keepAwakeReasons.isEmpty() + " " + keepAwakeReasons);
        });
    }

    // Runs a PLAYER_SCRIPT command in the top frame; __rfCmd relays it to all child frames.
    private void sendPlayerCommand(String action, double value) {
        if (overlayWebView == null) return;
        overlayWebView.post(() -> {
            if (overlayWebView == null) return;
            overlayWebView.evaluateJavascript(
                "window.__rfCmd&&window.__rfCmd('" + action + "'," + value + ")", null);
        });
    }

    // Real touch at the centre of the player — passes through nested iframes like a
    // finger tap, so it hits the embed player's own Play button.
    private void tapPlayerCentre() {
        float x = overlayWebView.getWidth() / 2f;
        float y = overlayWebView.getHeight() / 2f;
        long t = SystemClock.uptimeMillis();
        MotionEvent down = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, x, y, 0);
        MotionEvent up = MotionEvent.obtain(t, t + 50, MotionEvent.ACTION_UP, x, y, 0);
        down.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        up.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        syntheticTouch = true;
        overlayWebView.dispatchTouchEvent(down);
        overlayWebView.dispatchTouchEvent(up);
        syntheticTouch = false;
        down.recycle();
        up.recycle();
    }

    // Autoplay next: reload the player on …/tv/{id}/{season}/{episode} and press the
    // landing page's Play for the viewer (it needs a tap before the video exists).
    private void loadNextEpisode(int season, int episode, boolean holdIt) {
        if (!overlayVisible || overlayWebView == null || playerUrl == null) return;
        String url = playerUrl.replaceFirst("/tv/(\\d+)/\\d+/\\d+", "/tv/$1/" + season + "/" + episode);
        if (url.equals(playerUrl)) return; // not a series URL
        Log.d(TAG, "Autoplay next → " + url + (holdIt ? " (held)" : ""));
        playerUrl = url;
        // Every backup server's URL moves to the new episode too (same /tv/id/s/e shape).
        for (int i = 0; i < serverUrls.length; i++) {
            serverUrls[i] = serverUrls[i].replaceFirst("/tv/(\\d+)/\\d+/\\d+", "/tv/$1/" + season + "/" + episode);
        }
        pendingHold = holdIt ? String.format(Locale.US, "S%02d E%02d", season, episode) : "";
        pendingSeekTo = 0;
        startSeekTo = 0;
        lastPlayTime = 0;
        exitPointerMode();
        closeServerPanel();
        puzzleUp = false;
        everPlayed = false;
        videoAttached = false;
        controlsMode = false;
        notFoundSeen = false;
        serverOkSent = false;
        overlayWebView.loadUrl(url);
        autoTap(0);
        scheduleServerWatch();
    }

    // ── Backup servers ──────────────────────────────────────────────────────────

    private void scheduleServerWatch() {
        if (overlayWebView == null) return;
        overlayWebView.removeCallbacks(serverWatch);
        if (serverUrls.length > 1) overlayWebView.postDelayed(serverWatch, SERVER_WAIT_MS);
    }

    // Nothing played in time → next server. Not while the viewer is busy with a
    // puzzle check, the pointer or the server menu (check again later).
    private void serverWatchdog() {
        if (!overlayVisible || everPlayed || manualServer) return;
        if (puzzleUp || pointerMode || serverPanelOpen) { scheduleServerWatch(); return; }
        Log.w(TAG, "No playback on " + serverName(serverIndex) + " after " + SERVER_WAIT_MS + " ms");
        nextServerAuto();
    }

    private void nextServerAuto() {
        if (!overlayVisible) return;
        if (serverIndex + 1 < serverUrls.length) switchServer(serverIndex + 1, true);
        else if (serverUrls.length > 1) showServerChip("No server could play this right now · Back to leave", 8000);
    }

    private String serverName(int i) {
        return i >= 0 && i < serverNames.length ? serverNames[i] : "Server " + (i + 1);
    }

    // Load server i at the current position (or the resume point if nothing played yet).
    private void switchServer(int i, boolean auto) {
        if (!overlayVisible || overlayWebView == null || i < 0 || i >= serverUrls.length) return;
        double seek = lastPlayTime > 30 ? lastPlayTime : startSeekTo;
        serverIndex = i;
        String url = serverUrls[i];
        Log.d(TAG, (auto ? "Auto-switch" : "Switch") + " to server " + (i + 1) + ": " + url + " seek=" + seek);
        manualServer = !auto;
        exitPointerMode();
        closeServerPanel();
        puzzleUp = false;
        everPlayed = false;
        videoAttached = false;
        controlsMode = false;
        notFoundSeen = false;
        serverOkSent = false;
        pendingSeekTo = seek;
        pendingHold = "";
        playerUrl = url;
        playerHost = Uri.parse(url).getHost();
        overlayWebView.loadUrl(url);
        autoTap(0);
        scheduleServerWatch();
        showServerChip((auto ? "Trying server " : "Server ") + (i + 1) + " of " + serverUrls.length
            + " · " + serverName(i), 5000);
    }

    private GradientDrawable roundedBg(int color, float radiusDp) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(radiusDp));
        return bg;
    }

    // Small label, top-right: which server is on. Tap it (phone) for the server menu.
    private void showServerChip(String text, long ms) {
        if (!overlayVisible || serverUrls.length < 2) return;
        ViewGroup decor = (ViewGroup) getWindow().getDecorView();
        if (serverChip == null) {
            serverChip = new TextView(this);
            serverChip.setTextColor(0xFFFFFFFF);
            serverChip.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            serverChip.setPadding(dp(14), dp(8), dp(14), dp(8));
            serverChip.setBackground(roundedBg(0xCC000000, 8));
            serverChip.setOnClickListener(v -> openServerPanel());
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END);
            lp.topMargin = dp(20);
            lp.rightMargin = dp(20);
            decor.addView(serverChip, lp);
        }
        // Upright screen: the embed player's own title runs across the top (and wraps on
        // phones), so the label sits lower, in the empty band above the video.
        // Sideways / TV: top-right corner as before.
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) serverChip.getLayoutParams();
        int top = decor.getHeight() > decor.getWidth() ? Math.round(decor.getHeight() * 0.15f) : dp(20);
        if (lp.topMargin != top) { lp.topMargin = top; serverChip.setLayoutParams(lp); }
        serverChip.setText(text);
        serverChip.setVisibility(View.VISIBLE);
        serverChip.bringToFront();
        serverChip.removeCallbacks(hideServerChip);
        serverChip.postDelayed(hideServerChip, ms);
    }

    private final Runnable hideSeekBubble = () -> { if (seekBubble != null) seekBubble.setVisibility(View.GONE); };

    // "⏪ 10 s" / "20 s ⏩" on the tapped side for a moment (double-tap seeking).
    private void showSeekBubble(int side, int seconds) {
        if (!overlayVisible) return;
        ViewGroup decor = (ViewGroup) getWindow().getDecorView();
        if (seekBubble == null) {
            seekBubble = new TextView(this);
            seekBubble.setTextColor(0xFFFFFFFF);
            seekBubble.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            seekBubble.setPadding(dp(18), dp(10), dp(18), dp(10));
            seekBubble.setBackground(roundedBg(0x99000000, 24));
            seekBubble.setClickable(false);
            seekBubble.setFocusable(false);
            decor.addView(seekBubble, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_VERTICAL | Gravity.START));
        }
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) seekBubble.getLayoutParams();
        lp.gravity = Gravity.CENTER_VERTICAL | (side < 0 ? Gravity.START : Gravity.END);
        lp.leftMargin = lp.rightMargin = dp(56);
        seekBubble.setLayoutParams(lp);
        seekBubble.setText(side < 0 ? "⏪  " + seconds + " s" : seconds + " s  ⏩");
        seekBubble.setVisibility(View.VISIBLE);
        seekBubble.bringToFront();
        seekBubble.removeCallbacks(hideSeekBubble);
        seekBubble.postDelayed(hideSeekBubble, 700);
    }

    private String serverHintText() {
        String how = getPackageManager().hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            ? (everPlayed ? "hold ▼ to change" : "Back to change") : "tap to change";
        return "Server " + (serverIndex + 1) + " of " + serverUrls.length + " · " + serverName(serverIndex) + " · " + how;
    }

    private void openServerPanel() {
        if (!overlayVisible || serverUrls.length < 2 || serverPanelOpen) return;
        exitPointerMode();
        ViewGroup decor = (ViewGroup) getWindow().getDecorView();
        if (serverPanel == null) {
            serverPanel = new LinearLayout(this);
            serverPanel.setOrientation(LinearLayout.VERTICAL);
            serverPanel.setPadding(dp(10), dp(10), dp(10), dp(10));
            serverPanel.setBackground(roundedBg(0xF0141414, 12));
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                dp(300), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.END);
            lp.topMargin = dp(20);
            lp.rightMargin = dp(20);
            decor.addView(serverPanel, lp);
        }
        serverPanel.removeAllViews();
        TextView title = new TextView(this);
        title.setText("Choose a server");
        title.setTextColor(0xB3FFFFFF);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        title.setPadding(dp(10), dp(4), dp(10), dp(8));
        serverPanel.addView(title);
        for (int i = 0; i < serverUrls.length; i++) {
            final int idx = i;
            TextView row = new TextView(this);
            row.setTextColor(0xFFFFFFFF);
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
            row.setPadding(dp(12), dp(10), dp(12), dp(10));
            row.setOnClickListener(v -> { if (idx == serverIndex) closeServerPanel(); else switchServer(idx, false); });
            serverPanel.addView(row);
        }
        TextView leave = new TextView(this);
        leave.setText("Leave player");
        leave.setTextColor(0xFFFFFFFF);
        leave.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        leave.setPadding(dp(12), dp(10), dp(12), dp(10));
        leave.setOnClickListener(v -> hidePlayerOverlay());
        serverPanel.addView(leave);
        serverPanelSel = serverIndex;
        serverPanelOpen = true;
        if (serverChip != null) serverChip.setVisibility(View.GONE);
        paintServerPanel();
        serverPanel.setVisibility(View.VISIBLE);
        serverPanel.bringToFront();
    }

    // Rows: 0 = title, 1..n = servers, n+1 = Leave player. serverPanelSel 0..n (n = Leave).
    private void paintServerPanel() {
        if (serverPanel == null) return;
        int n = serverUrls.length;
        for (int i = 0; i <= n; i++) {
            TextView row = (TextView) serverPanel.getChildAt(i + 1);
            if (row == null) continue;
            if (i < n) row.setText((i == serverIndex ? "▶  " : "     ") + serverName(i));
            row.setBackground(i == serverPanelSel ? roundedBg(0xFFE50914, 8) : null);
        }
    }

    private void closeServerPanel() {
        serverPanelOpen = false;
        if (serverPanel != null) serverPanel.setVisibility(View.GONE);
    }

    // Remote keys while the server menu is open. Returns true (consumed).
    private boolean serverPanelKey(int keyCode) {
        int n = serverUrls.length;
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                serverPanelSel = Math.max(0, serverPanelSel - 1); paintServerPanel(); return true;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                serverPanelSel = Math.min(n, serverPanelSel + 1); paintServerPanel(); return true;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
                if (serverPanelSel == n) hidePlayerOverlay();
                else if (serverPanelSel == serverIndex) closeServerPanel();
                else switchServer(serverPanelSel, false);
                return true;
            case KeyEvent.KEYCODE_BACK:
                // Nothing playing (stuck / loading): Back again leaves; otherwise just close.
                if (!everPlayed) hidePlayerOverlay(); else closeServerPanel();
                return true;
            default:
                return true;
        }
    }

    private void autoTap(int attempt) {
        overlayWebView.postDelayed(() -> {
            if (!overlayVisible || videoAttached || pointerMode || attempt >= 6) return;
            tapPlayerCentre();
            autoTap(attempt + 1);
        }, 2500);
    }

    private String appVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void enterPointerMode() {
        if (pointerMode || !overlayVisible || overlayWebView == null) return;
        ViewGroup decor = (ViewGroup) getWindow().getDecorView();
        if (pointerView == null) {
            int size = dp(30);
            pointerView = new View(this);
            pointerView.setLayoutParams(new FrameLayout.LayoutParams(size, size));
            decor.addView(pointerView);
            pointerHint = new TextView(this);
            pointerHint.setText("Arrows move  ·  OK press / let go  ·  Back hides pointer  ·  v" + appVersion());
            pointerHint.setTextColor(0xFFFFFFFF);
            pointerHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            pointerHint.setPadding(dp(16), dp(8), dp(16), dp(8));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(0xCC000000);
            bg.setCornerRadius(dp(8));
            pointerHint.setBackground(bg);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            lp.bottomMargin = dp(28);
            decor.addView(pointerHint, lp);
        }
        pointerMode = true;
        pointerDown = false;
        pointerX = overlayWebView.getWidth() / 2f;
        pointerY = overlayWebView.getHeight() / 2f;
        paintPointer();
        pointerView.setVisibility(View.VISIBLE);
        pointerHint.setVisibility(View.VISIBLE);
        pointerView.bringToFront();
        pointerHint.bringToFront();
    }

    private void exitPointerMode() {
        if (!pointerMode) return;
        if (pointerDown) {
            sendPointerTouch(MotionEvent.ACTION_UP);
            pointerDown = false;
        }
        pointerMode = false;
        if (pointerView != null) pointerView.setVisibility(View.GONE);
        if (pointerHint != null) pointerHint.setVisibility(View.GONE);
    }

    // Ring = hovering, filled = finger down (dragging).
    private void paintPointer() {
        GradientDrawable g = new GradientDrawable();
        g.setShape(GradientDrawable.OVAL);
        g.setStroke(dp(3), 0xFFE50914);
        g.setColor(pointerDown ? 0xCCE50914 : 0x33FFFFFF);
        pointerView.setBackground(g);
        int half = pointerView.getLayoutParams().width / 2;
        pointerView.setTranslationX(pointerX - half);
        pointerView.setTranslationY(pointerY - half);
    }

    // Held arrow keys speed up gently. Dragging is fine-grained so a puzzle piece can be
    // lined up exactly: one press = 2 dp (v2.10.2 moved 12 px and up to 48 px when held).
    private void movePointer(int dx, int dy, int repeat) {
        float step = pointerDown
            ? Math.min(dp(2) * (1 + repeat / 6f), dp(8))
            : Math.min(dp(16) * (1 + repeat / 4f), dp(64));
        float tx = Math.max(0, Math.min(overlayWebView.getWidth() - 1, pointerX + dx * step));
        float ty = Math.max(0, Math.min(overlayWebView.getHeight() - 1, pointerY + dy * step));
        // Several small moves, like a finger, rather than one jump.
        float sx = pointerX, sy = pointerY;
        for (int i = 1; i <= 4; i++) {
            pointerX = sx + (tx - sx) * i / 4f;
            pointerY = sy + (ty - sy) * i / 4f;
            if (pointerDown) sendPointerTouch(MotionEvent.ACTION_MOVE);
        }
        paintPointer();
    }

    private void pointerOk() {
        if (!pointerDown) {
            pointerDownTime = SystemClock.uptimeMillis();
            sendPointerTouch(MotionEvent.ACTION_DOWN);
            pointerDown = true;
        } else {
            sendPointerTouch(MotionEvent.ACTION_UP);
            pointerDown = false;
        }
        paintPointer();
    }

    private void sendPointerTouch(int action) {
        if (overlayWebView == null) return;
        MotionEvent ev = MotionEvent.obtain(pointerDownTime, SystemClock.uptimeMillis(),
            action, pointerX, pointerY, 0);
        ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
        syntheticTouch = true;
        overlayWebView.dispatchTouchEvent(ev);
        syntheticTouch = false;
        ev.recycle();
    }

    private void setupOverlayWebView(WebView mainWebView) {
        overlayWebView = new WebView(this);
        WebSettings s = overlayWebView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setDomStorageEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        // Popups: with multiple windows supported, window.open goes to onCreateWindow
        // (which refuses it) instead of replacing the player page.
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(false);

        // Embed players run in third-party iframes and need cookies (Cloudflare
        // challenge, player session). WebView blocks third-party cookies by default.
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(overlayWebView, true);

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(
                overlayWebView, AudioProbe.AUDIO_HOOK + PLAYER_SCRIPT, Collections.singleton("*"));
            scriptInAllFrames = true;
        }

        overlayWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog,
                                          boolean isUserGesture, Message resultMsg) {
                Log.d(TAG, "Blocked popup window from player");
                return false;
            }
        });
        overlayWebView.setWebViewClient(new WebViewClient() {
            // Every request from every frame of the player (scripts, frames, trackers)
            // is checked against the blocklist; ads get an empty response.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String host = request.getUrl().getHost();
                if (adBlocker.isBlocked(host, playerHost)) {
                    Log.d(TAG, "Blocked ad request: " + host);
                    return adBlocker.emptyResponse();
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || request.isRedirect()) return false;
                Uri uri = request.getUrl();
                if ("about".equals(uri.getScheme())) return false;
                String host = uri.getHost();
                if (host != null && host.equals(playerHost)) return false;
                // Ad scripts navigate the whole player page away — keep the player.
                Log.d(TAG, "Blocked player redirect to " + uri);
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // Fallback for old WebViews: top frame only.
                if (!scriptInAllFrames) view.evaluateJavascript(PLAYER_SCRIPT, null);
            }
        });
        overlayWebView.addJavascriptInterface(
            new RushFlixProgress(mainWebView), "RushFlixProgress");
        // AudioProbe.AUDIO_HOOK: makes the picked audio language the stream's default,
        // and reports the stream's languages to the page (TVPlayer: remembered for the
        // Audio list + a note if the picked one isn't there). "none" = one track only.
        overlayWebView.addJavascriptInterface(new Object() {
            @JavascriptInterface public String wanted() { return audioLang; }
            @JavascriptInterface public void found(String csv) {
                String c = csv == null || csv.isEmpty() ? "none" : csv;
                if (!c.matches("none|[a-z]{2}(,[a-z]{2})*")) return;
                runOnUiThread(() -> {
                    WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                    if (wv == null || !overlayVisible) return;
                    wv.evaluateJavascript("(function(){var f=window.__rfAudioPlayerFound;if(f)f("
                        + JSONObject.quote(c) + ");})();", null);
                });
            }
        }, "RushFlixAudio");

        // Phone: a tap on the player also counts as "someone's watching".
        overlayWebView.setOnTouchListener((view, ev) -> {
            if (syntheticTouch) return false;
            int act = ev.getActionMasked();
            if (act == MotionEvent.ACTION_DOWN) {
                autoStreak = 0;
                // Double tap left / right: only once the video has played (not on the
                // landing page or a puzzle), never with the server menu or pointer up.
                int side = 0;
                if (everPlayed && !serverPanelOpen && !pointerMode && view.getWidth() > 0) {
                    float fx = ev.getX() / view.getWidth();
                    side = fx < SIDE_ZONE ? -1 : fx > 1f - SIDE_ZONE ? 1 : 0;
                }
                long now = ev.getEventTime();
                boolean again = side != 0 && side == tapSide && now - tapAt < DOUBLE_TAP_MS;
                if (!again) tapTotal = 0;
                tapAt = now;
                tapSide = side;
                if (again) {
                    tapSwallow = true;
                    tapTotal += TAP_SEEK_S;
                    sendPlayerCommand("seek_tap", side * TAP_SEEK_S);
                    showSeekBubble(side, tapTotal);
                    return true;
                }
                tapSwallow = false;
                // Phone: a tap shows the server label for a few seconds (tap it to change).
                if (!serverPanelOpen) showServerChip(serverHintText(), 4000);
                return false;
            }
            // The rest of a swallowed tap stays ours too.
            if (tapSwallow) {
                if (act == MotionEvent.ACTION_UP || act == MotionEvent.ACTION_CANCEL) tapSwallow = false;
                return true;
            }
            return false;
        });

        overlayWebView.setVisibility(View.GONE);
        // Add to decor view root — guaranteed full-screen, always above Capacitor's layout
        ViewGroup decorView = (ViewGroup) getWindow().getDecorView();
        decorView.addView(overlayWebView,
            new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void showPlayerOverlay(String url, double seekTo) {
        if (overlayWebView == null) return;
        Log.d(TAG, "showPlayerOverlay: " + url + " seekTo=" + seekTo);
        if (audioProbe != null) audioProbe.stop(); // the hidden language check never runs alongside
        exitPointerMode();
        closeServerPanel();
        puzzleUp = false;
        everPlayed = false;
        pendingSeekTo = seekTo;
        startSeekTo = seekTo;
        lastPlayTime = 0;
        manualServer = false;
        notFoundSeen = false;
        serverOkSent = false;
        videoAttached = false;
        controlsMode = false;
        autoStreak = 0;
        lastEpisode = null;
        playerUrl = url;
        pendingHold = "";
        playerHost = Uri.parse(url).getHost();
        overlayWebView.setVisibility(View.VISIBLE);
        overlayWebView.bringToFront();
        overlayWebView.loadUrl(url);
        overlayWebView.requestFocus();
        overlayVisible = true;
        updatePip(); // phones: Home / swipe now shrinks the player into a floating window
        scheduleServerWatch();
        showServerChip(serverHintText(), 5000);
    }

    private void hidePlayerOverlay() {
        if (overlayWebView == null) return;
        exitPointerMode();
        closeServerPanel();
        overlayWebView.removeCallbacks(serverWatch);
        if (serverChip != null) serverChip.setVisibility(View.GONE);
        if (seekBubble != null) seekBubble.setVisibility(View.GONE);
        tapSide = 0;
        tapSwallow = false;
        puzzleUp = false;
        overlayWebView.loadUrl("about:blank");
        overlayWebView.setVisibility(View.GONE);
        overlayVisible = false;
        updatePip();
        videoAttached = false;
        controlsMode = false;
        playerHost = null;
        updateKeepAwake("overlay", false);
        getBridge().getWebView().requestFocus();
        // Tell React the player was closed (e.g. via Back button)
        getBridge().getWebView().post(() ->
            getBridge().getWebView().evaluateJavascript(
                "window.postMessage({type:'rushflix_player_closed'},'*')", null));
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Phones turn with the screen (manifest fullUser; upright = the phone layout,
        // src/styles/phone.css). TVs always landscape — some cheap boxes report portrait.
        if (DataFiles.isTv(this)) {
            setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }

        WebView webView = getBridge().getWebView();
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.requestFocus();
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);

        // Register bridge so React JS can call openPlayer / closePlayer / seekRelative
        webView.addJavascriptInterface(new RushFlixBridge(), "RushFlixBridge");
        // Register APK updater — JS calls window.RushFlixUpdater.downloadAndInstall(url)
        webView.addJavascriptInterface(new ApkUpdaterPlugin(this, webView), "RushFlixUpdater");
        // YouTube (SmartTube's engine, shared rush-youtube-core) — src/youtube-core/youtube.js
        try {
            webView.addJavascriptInterface(new com.rush.youtube.YouTubeBridge(this, webView), "RushYouTube");
        } catch (Throwable e) {
            Log.e(TAG, "YouTube engine unavailable", e);
        }

        adBlocker.loadAsync(this);
        setupOverlayWebView(webView);
        // The phone-QR token server is NOT started here: only while the setup screen's
        // QR tab is open (RushFlixBridge.startRelay / stopRelay).
    }

    // ── Picture-in-picture for movies / episodes (phones and tablets only) ────
    // Home / switching apps while the player is open shrinks it into a floating window
    // (like the YouTube player). No background play for movies: when the window is
    // closed, the phone locks or the app goes away without the window, the video
    // pauses (onStop). TVs never get PiP.
    private Boolean pipAllowed = null;

    private boolean pipAllowed() {
        if (pipAllowed == null) {
            pipAllowed = android.os.Build.VERSION.SDK_INT >= 26 && !DataFiles.isTv(this)
                && getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        }
        return pipAllowed;
    }

    private android.app.PictureInPictureParams pipParams(boolean autoEnter) {
        android.app.PictureInPictureParams.Builder b = new android.app.PictureInPictureParams.Builder()
            .setAspectRatio(new android.util.Rational(16, 9));
        if (android.os.Build.VERSION.SDK_INT >= 31) b.setAutoEnterEnabled(autoEnter).setSeamlessResizeEnabled(true);
        return b.build();
    }

    // Android 12+: swiping home enters PiP by itself while the player is open.
    private void updatePip() {
        if (!pipAllowed()) return;
        try { setPictureInPictureParams(pipParams(overlayVisible)); } catch (Exception e) { Log.w(TAG, "pip params", e); }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Older Android (no auto-enter): Home / Recents while the player is open.
        if (pipAllowed() && overlayVisible && android.os.Build.VERSION.SDK_INT < 31 && !isInPictureInPictureMode()) {
            try { enterPictureInPictureMode(pipParams(false)); } catch (Exception e) { Log.w(TAG, "enter pip", e); }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean inPip, android.content.res.Configuration cfg) {
        super.onPictureInPictureModeChanged(inPip, cfg);
        // The small window shows only the video: no server label, skip bubble or pointer.
        if (inPip) {
            if (serverChip != null) serverChip.setVisibility(View.GONE);
            if (seekBubble != null) seekBubble.setVisibility(View.GONE);
            closeServerPanel();
            exitPointerMode();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // Window closed, phone locked or app left without PiP: movies don't play on.
        if (overlayVisible && pipAllowed()) sendPlayerCommand("pause", 0);
    }

    // ── Phone QR token setup (TokenRelayServer) ──────────────────────────────
    private static final long RELAY_MAX_MS = 10 * 60 * 1000;
    private final android.os.Handler mainHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable relayTimeout = this::stopTokenRelay;

    // New server + new one-time code each time the QR screen opens. "{port,code}".
    private synchronized String startTokenRelay() {
        stopTokenRelay();
        String code = TokenRelayServer.newCode();
        TokenRelayServer s = TokenRelayServer.startOnFreePort(this, code);
        if (s == null) {
            Log.e(TAG, "Failed to start token relay server");
            return "{\"port\":0}";
        }
        tokenRelayServer = s;
        mainHandler.removeCallbacks(relayTimeout);
        mainHandler.postDelayed(relayTimeout, RELAY_MAX_MS);
        try {
            return new JSONObject().put("port", s.getListeningPort()).put("code", code).toString();
        } catch (Exception e) {
            return "{\"port\":0}";
        }
    }

    private synchronized void stopTokenRelay() {
        mainHandler.removeCallbacks(relayTimeout);
        TokenRelayServer s = tokenRelayServer;
        tokenRelayServer = null;
        if (s != null) {
            try { s.stop(); } catch (Exception e) { Log.w(TAG, "relay stop", e); }
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int kc = event.getKeyCode();
        // Volume and mute always go to the system (TV volume over HDMI-CEC): the player
        // overlay below consumes every key it doesn't use, which used to swallow them.
        if (kc == KeyEvent.KEYCODE_VOLUME_UP || kc == KeyEvent.KEYCODE_VOLUME_DOWN
                || kc == KeyEvent.KEYCODE_VOLUME_MUTE || kc == KeyEvent.KEYCODE_MUTE) {
            return super.dispatchKeyEvent(event);
        }
        // Hold OK, timed from press to release: works on remotes that send no key repeats.
        boolean isOk = kc == KeyEvent.KEYCODE_DPAD_CENTER || kc == KeyEvent.KEYCODE_ENTER
            || kc == KeyEvent.KEYCODE_NUMPAD_ENTER;
        if (isOk && event.getAction() == KeyEvent.ACTION_UP && overlayVisible && !pointerMode
                && !serverPanelOpen && event.getEventTime() - event.getDownTime() >= 600) {
            enterPointerMode();
            return true;
        }
        // Hold Down while a video plays → server menu (remotes that send no key repeats).
        if (kc == KeyEvent.KEYCODE_DPAD_DOWN && event.getAction() == KeyEvent.ACTION_UP && overlayVisible
                && !pointerMode && !serverPanelOpen && everPlayed
                && event.getEventTime() - event.getDownTime() >= 600) {
            openServerPanel();
            return true;
        }
        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            // ── Overlay visible: control the embed player directly ──────────
            if (overlayVisible && overlayWebView != null) {
                autoStreak = 0; // someone's watching: any press restarts the autoplay count
                // Server menu open: arrows pick a server, OK loads it, Back closes / leaves.
                if (serverPanelOpen) return serverPanelKey(event.getKeyCode());
                // Hold Down while playing → server menu (remotes that repeat held keys).
                if (event.getKeyCode() == KeyEvent.KEYCODE_DPAD_DOWN && event.getRepeatCount() > 0 && !pointerMode) {
                    if (event.getRepeatCount() == 1 && everPlayed) openServerPanel();
                    return true;
                }
                // Pointer mode: arrows move the pointer, OK presses / lets go, Back hides it.
                if (pointerMode) {
                    int rep = event.getRepeatCount();
                    switch (event.getKeyCode()) {
                        case KeyEvent.KEYCODE_DPAD_LEFT:  movePointer(-1, 0, rep); return true;
                        case KeyEvent.KEYCODE_DPAD_RIGHT: movePointer(1, 0, rep); return true;
                        case KeyEvent.KEYCODE_DPAD_UP:    movePointer(0, -1, rep); return true;
                        case KeyEvent.KEYCODE_DPAD_DOWN:  movePointer(0, 1, rep); return true;
                        case KeyEvent.KEYCODE_DPAD_CENTER:
                        case KeyEvent.KEYCODE_ENTER:
                        case KeyEvent.KEYCODE_NUMPAD_ENTER:
                            if (rep == 0) pointerOk();
                            return true;
                        case KeyEvent.KEYCODE_BACK:
                            exitPointerMode();
                            return true;
                        default:
                            return true;
                    }
                }
                // No video yet (landing page, puzzle check): any arrow brings up the pointer.
                // Hold OK (about half a second): pointer comes up anywhere, for a check the
                // script didn't recognise. The first press still toggled play/pause.
                int okKey = event.getKeyCode();
                if ((okKey == KeyEvent.KEYCODE_DPAD_CENTER || okKey == KeyEvent.KEYCODE_ENTER
                        || okKey == KeyEvent.KEYCODE_NUMPAD_ENTER) && event.getRepeatCount() > 0) {
                    if (event.getRepeatCount() == 1) enterPointerMode();
                    return true;
                }
                if (!videoAttached || puzzleUp || !everPlayed) {
                    switch (event.getKeyCode()) {
                        case KeyEvent.KEYCODE_DPAD_LEFT:
                        case KeyEvent.KEYCODE_DPAD_RIGHT:
                        case KeyEvent.KEYCODE_DPAD_UP:
                        case KeyEvent.KEYCODE_DPAD_DOWN:
                            enterPointerMode();
                            return true;
                        default:
                            break;
                    }
                }
                // Controls mode (Up/Down): the arrows move a highlight over the player's
                // own buttons and menus (CC, quality…); OK presses, Back closes/leaves.
                switch (event.getKeyCode()) {
                    case KeyEvent.KEYCODE_BACK:
                        if (controlsMode) sendPlayerCommand("ctl_back", 0);
                        // Nothing has played yet (loading / stuck): Back offers other servers
                        // first; Back again in the menu leaves the player.
                        else if (!everPlayed && serverUrls.length > 1) openServerPanel();
                        else hidePlayerOverlay();
                        return true;
                    case KeyEvent.KEYCODE_DPAD_UP:
                        if (controlsMode) sendPlayerCommand("ctl_move", 3);
                        else if (videoAttached) sendPlayerCommand("ctl_enter", 0);
                        return true;
                    case KeyEvent.KEYCODE_DPAD_DOWN:
                        if (controlsMode) sendPlayerCommand("ctl_move", 4);
                        else if (videoAttached) sendPlayerCommand("ctl_enter", 0);
                        return true;
                    case KeyEvent.KEYCODE_DPAD_LEFT:
                        if (controlsMode) sendPlayerCommand("ctl_move", 1);
                        else sendPlayerCommand("seek_rel", -10);
                        return true;
                    case KeyEvent.KEYCODE_DPAD_RIGHT:
                        if (controlsMode) sendPlayerCommand("ctl_move", 2);
                        else sendPlayerCommand("seek_rel", 10);
                        return true;
                    case KeyEvent.KEYCODE_DPAD_CENTER:
                    case KeyEvent.KEYCODE_ENTER:
                    case KeyEvent.KEYCODE_NUMPAD_ENTER:
                        if (controlsMode) {
                            sendPlayerCommand("ctl_ok", 0);
                            return true;
                        }
                        // fall through: OK without controls mode = play/pause
                    case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                        // Video found: toggle play/pause in whichever frame holds it.
                        // Not yet: tap the centre, where the embed player's play button sits.
                        if (videoAttached) sendPlayerCommand("toggle", 0);
                        else tapPlayerCentre();
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_PLAY:
                        if (videoAttached) sendPlayerCommand("play", 0);
                        else tapPlayerCentre();
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_PAUSE:
                        sendPlayerCommand("pause", 0);
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                        sendPlayerCommand("seek_rel", 30);
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_REWIND:
                        sendPlayerCommand("seek_rel", -30);
                        return true;
                    default:
                        return true; // consume all other keys while overlay is up
                }
            }

            // ── Main WebView: inject synthetic keyboard events into React ───
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                switch (event.getKeyCode()) {
                    case KeyEvent.KEYCODE_DPAD_UP:
                        injectKey(webView, "ArrowUp");
                        return true;
                    case KeyEvent.KEYCODE_DPAD_DOWN:
                        injectKey(webView, "ArrowDown");
                        return true;
                    case KeyEvent.KEYCODE_DPAD_LEFT:
                        injectKey(webView, "ArrowLeft");
                        return true;
                    case KeyEvent.KEYCODE_DPAD_RIGHT:
                        injectKey(webView, "ArrowRight");
                        return true;
                    case KeyEvent.KEYCODE_DPAD_CENTER:
                    case KeyEvent.KEYCODE_NUMPAD_ENTER:
                        webView.evaluateJavascript(
                            "(function(){var el=document.activeElement;" +
                            "if(el&&el!==document.body){el.click();" +
                            "el.dispatchEvent(new KeyboardEvent('keydown'," +
                            "{key:'Enter',bubbles:true,cancelable:true}));}})()", null);
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                        injectKey(webView, "MediaPlayPause");
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                        injectKey(webView, "MediaFastForward");
                        return true;
                    case KeyEvent.KEYCODE_MEDIA_REWIND:
                        injectKey(webView, "MediaRewind");
                        return true;
                    default:
                        break;
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void injectKey(WebView webView, String key) {
        webView.evaluateJavascript(
            "(function(){var el=document.activeElement||document.body;" +
            "el.dispatchEvent(new KeyboardEvent('keydown'," +
            "{key:'" + key + "',bubbles:true,cancelable:true}));})()", null);
    }

    @Override
    public void onBackPressed() {
        if (overlayVisible) {
            if (serverPanelOpen) closeServerPanel(); // phone back gesture: close the menu first
            else hidePlayerOverlay();
            return;
        }
        // Calling super.onBackPressed() in Capacitor 8 calls finish() directly.
        // Instead, fire a custom JS event — App.jsx handles all navigation cases.
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('rushflix:backButton'))", null));
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (audioProbe != null) audioProbe.stop();
        if (overlayWebView != null) {
            overlayWebView.destroy();
            overlayWebView = null;
        }
        stopTokenRelay();
    }
}
