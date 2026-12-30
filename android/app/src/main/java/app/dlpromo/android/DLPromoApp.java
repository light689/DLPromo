package app.dlpromo.android;

import android.app.Application;

/** The activity, foreground service and recovery receiver share one serialized controller. */
public final class DLPromoApp extends Application {
    private FocusGuard guard;

    synchronized FocusGuard focusGuard() {
        if (guard == null) guard = new FocusGuard(this);
        return guard;
    }
}
