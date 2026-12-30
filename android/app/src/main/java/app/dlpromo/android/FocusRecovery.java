package app.dlpromo.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** A reboot or upgrade can interrupt a release. Never start a focus session here. */
public final class FocusRecovery extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
        PendingResult pending = goAsync();
        FocusGuard.get(context).recover(pending::finish);
    }
}
