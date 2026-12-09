// SYNCED FROM rush-youtube-core - edit it there, then run its scripts\sync-to-app.ps1.
package com.rush.youtube;

import com.google.android.exoplayer2.C;
import com.google.android.exoplayer2.ParserException;
import com.google.android.exoplayer2.upstream.DefaultLoadErrorHandlingPolicy;
import com.google.android.exoplayer2.upstream.HttpDataSource.InvalidResponseCodeException;
import com.google.android.exoplayer2.upstream.Loader.UnexpectedLoaderException;
import java.io.FileNotFoundException;
import java.io.IOException;

// Retry rules for DASH streams - SmartTube's DashDefaultLoadErrorHandlingPolicy (MIT):
// back off 1 s, 2 s ... 5 s between retries; only 404 / 410 drop a quality.
class DashErrorPolicy extends DefaultLoadErrorHandlingPolicy {
    @Override
    public long getBlacklistDurationMsFor(int dataType, long loadDurationMs, IOException exception, int errorCount) {
        if (exception instanceof InvalidResponseCodeException) {
            int code = ((InvalidResponseCodeException) exception).responseCode;
            return code == 404 || code == 410 ? DEFAULT_TRACK_BLACKLIST_MS : C.TIME_UNSET;
        }
        return C.TIME_UNSET;
    }

    @Override
    public long getRetryDelayMsFor(int dataType, long loadDurationMs, IOException exception, int errorCount) {
        return exception instanceof ParserException
            || exception instanceof FileNotFoundException
            || exception instanceof UnexpectedLoaderException
            ? C.TIME_UNSET
            : Math.min((errorCount - 1) * 1000, 5000);
    }
}
