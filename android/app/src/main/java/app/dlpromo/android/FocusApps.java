package app.dlpromo.android;

import android.app.AppOpsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Process;
import android.provider.Settings;
import android.telecom.TelecomManager;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/** Read-only foreground detection. Only the current package is kept, in memory. */
final class FocusApps {
    private final Context context;
    private final UsageStatsManager usage;
    private final Set<String> allowed = new HashSet<>();
    private long away, lastQuery, lastEvent;
    private String top;

    FocusApps(Context context) {
        this.context = context;
        usage = context.getSystemService(UsageStatsManager.class);
    }

    static boolean usageAllowed(Context context) {
        AppOpsManager ops = context.getSystemService(AppOpsManager.class);
        try {
            return ops != null && ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), context.getPackageName()) == AppOpsManager.MODE_ALLOWED;
        } catch (SecurityException denied) { return false; }
    }

    static boolean ready(Context context) {
        return Settings.canDrawOverlays(context) && usageAllowed(context);
    }

    void loadExceptions() {
        PackageManager pm = context.getPackageManager();
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        ResolveInfo desktop = pm.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
        if (desktop == null || desktop.activityInfo == null) throw new IllegalStateException("No home activity");
        allowed.clear();
        allowed.addAll(Arrays.asList(context.getPackageName(), desktop.activityInfo.packageName,
                "android", "com.android.systemui", "com.android.settings", "com.android.phone",
                "com.android.dialer", "com.google.android.dialer", "com.android.emergency",
                "com.android.permissioncontroller", "com.google.android.permissioncontroller",
                "com.android.packageinstaller", "com.google.android.packageinstaller",
                "com.android.documentsui", "com.google.android.documentsui"));
        for (ResolveInfo item : pm.queryIntentActivities(home, PackageManager.MATCH_DEFAULT_ONLY))
            allowed.add(item.activityInfo.packageName);
        ResolveInfo settings = pm.resolveActivity(new Intent(Settings.ACTION_SETTINGS), PackageManager.MATCH_DEFAULT_ONLY);
        if (settings != null && settings.activityInfo != null) allowed.add(settings.activityInfo.packageName);
        Intent files = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        ResolveInfo picker = pm.resolveActivity(files, PackageManager.MATCH_DEFAULT_ONLY);
        if (picker != null && picker.activityInfo != null) allowed.add(picker.activityInfo.packageName);
        TelecomManager phone = context.getSystemService(TelecomManager.class);
        if (phone != null) {
            allowed.add(phone.getDefaultDialerPackage());
            if (Build.VERSION.SDK_INT >= 29) allowed.add(phone.getSystemDialerPackage());
        }
    }

    // These event codes are also named ACTIVITY_RESUMED / ACTIVITY_PAUSED from API 29.
    void event(long time, int type, String name) {
        if (time < lastEvent || name == null || name.isEmpty()) return;
        if (type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
            top = name;
        } else if (type == UsageEvents.Event.MOVE_TO_BACKGROUND && name.equals(top)) {
            top = null;
        } else return;
        lastEvent = time;
    }

    boolean shouldCover() { return top != null && !allowed.contains(top); }

    // Called serially, only while there is an active focus phase outside DLPromo.
    boolean check(long leftAt) {
        if (!ready(context) || usage == null) throw new SecurityException("Focus permissions unavailable");
        long now = System.currentTimeMillis();
        if (away != leftAt || now < lastQuery) {
            loadExceptions();
            away = leftAt;
            lastEvent = lastQuery = Math.min(now, leftAt);
            top = null;
        }
        // Overlap pulls to catch events delivered just after a query. Never read before departure.
        long from = Math.max(Math.min(away, now), lastQuery - 2000);
        UsageEvents events = usage.queryEvents(from, now + 1);
        if (events == null) throw new IllegalStateException("No usage events");
        UsageEvents.Event e = new UsageEvents.Event();
        while (events.hasNextEvent() && events.getNextEvent(e))
            event(e.getTimeStamp(), e.getEventType(), e.getPackageName());
        lastQuery = now;
        return shouldCover();
    }
}
