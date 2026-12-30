package app.dlpromo.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Explicit, non-exported alarm delivery also works after process eviction. */
public final class TimerReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        new TimerAlerts(context).refresh();
    }
}
