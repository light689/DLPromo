package app.dlpromo.android;

import android.app.Application;

/** The activity and foreground service share one timer and one overlay controller. */
public final class DLPromoApp extends Application {
    private FocusGuard guard;

    synchronized FocusGuard focusGuard() {
        if (guard == null) guard = new FocusGuard(this);
        return guard;
    }
}
