// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import com.google.android.exoplayer2.C;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.PoTokenError;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.SabrBackoffError;
import com.google.android.exoplayer2.source.sabr.parser.exceptions.SabrReloadPlayerError;
import java.io.IOException;

// How the player retries a failed YouTube stream request — SmartTube's own rules
// (its SabrDefaultLoadErrorHandlingPolicy / DashDefaultLoadErrorHandlingPolicy, MIT).
// Retries back off (1 s, 2 s … 5 s) instead of hammering YouTube (which answers
// that with HTTP 429). When the SABR server asks for a fresh player answer, backs
// off or rejects the token, retrying is pointless: the error goes to the player
// screen, which fixes it in the engine and reloads the video (YouTubePlayerActivity.recover).
class SabrErrorPolicy extends DashErrorPolicy {
    @Override
    public long getRetryDelayMsFor(int dataType, long loadDurationMs, IOException exception, int errorCount) {
        if (exception.getMessage() != null && exception.getMessage().contains("Wait 5 sec")) return 5_000;
        Throwable cause = exception.getCause();
        if (cause instanceof SabrReloadPlayerError || cause instanceof SabrBackoffError || cause instanceof PoTokenError) {
            return C.TIME_UNSET; // fatal: reload the video
        }
        return super.getRetryDelayMsFor(dataType, loadDurationMs, exception, errorCount);
    }
}
