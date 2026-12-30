package app.dlpromo.android;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Build;
import android.os.Process;
import android.os.UserHandle;
import android.provider.Settings;
import android.telecom.TelecomManager;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.TreeSet;

/** Discover launchable apps for this Android user only. Never accept a package from WebView. */
final class FocusApps {
    private final Context context;
    private final PackageManager pm;

    FocusApps(Context context) {
        this.context = context;
        pm = context.getPackageManager();
    }

    // Android UIDs are allocated in blocks of PER_USER_RANGE. Refuse a mismatched profile.
    static int userId() {
        int user = Process.myUid() / 100000;
        if (!UserHandle.getUserHandleForUid(user * 100000).equals(Process.myUserHandle()))
            throw new IllegalStateException("Unknown Android user");
        return user;
    }

    private void protectComponent(Set<String> keep, String setting) {
        String value = Settings.Secure.getString(context.getContentResolver(), setting);
        if (value == null) return;
        for (String entry : value.split(":")) {
            ComponentName component = ComponentName.unflattenFromString(entry);
            if (component != null) keep.add(component.getPackageName());
        }
    }

    Set<String> targets() {
        Set<String> keep = new HashSet<>(Arrays.asList(context.getPackageName(), "android",
                "com.android.systemui", "com.android.settings", "com.android.phone",
                "com.android.dialer", "com.google.android.dialer",
                "com.android.emergency", "com.android.permissioncontroller", "com.google.android.permissioncontroller",
                "com.topjohnwu.magisk", "me.weishu.kernelsu", "me.bmax.apatch", "com.rifsxd.ksunext",
                "com.sukisu.ultra"));
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo item : pm.queryIntentActivities(home, PackageManager.MATCH_DEFAULT_ONLY))
            keep.add(item.activityInfo.packageName);
        // The resolver itself can be returned if no default launcher has been chosen.
        ResolveInfo desktop = pm.resolveActivity(home, PackageManager.MATCH_DEFAULT_ONLY);
        if (desktop == null || desktop.activityInfo == null) throw new IllegalStateException("No home");
        keep.add(desktop.activityInfo.packageName);
        ResolveInfo settings = pm.resolveActivity(new Intent(Settings.ACTION_SETTINGS), PackageManager.MATCH_DEFAULT_ONLY);
        if (settings != null && settings.activityInfo != null) keep.add(settings.activityInfo.packageName);
        TelecomManager phone = context.getSystemService(TelecomManager.class);
        if (phone != null) {
            keep.add(phone.getDefaultDialerPackage());
            if (Build.VERSION.SDK_INT >= 29) keep.add(phone.getSystemDialerPackage());
        }
        protectComponent(keep, Settings.Secure.DEFAULT_INPUT_METHOD);
        protectComponent(keep, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);

        Set<String> result = new TreeSet<>();
        Intent launch = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        for (ResolveInfo item : pm.queryIntentActivities(launch, 0)) {
            ApplicationInfo app = item.activityInfo.applicationInfo;
            if (eligible(app, keep)) result.add(app.packageName);
        }
        return result;
    }

    static boolean eligible(ApplicationInfo app, Set<String> keep) {
        return app.enabled && app.uid != Process.myUid() && Process.isApplicationUid(app.uid)
                && UserHandle.getUserHandleForUid(app.uid).equals(Process.myUserHandle())
                && (app.flags & (ApplicationInfo.FLAG_PERSISTENT | ApplicationInfo.FLAG_SUSPENDED)) == 0
                && !keep.contains(app.packageName) && FocusShell.validPackage(app.packageName);
    }

    Set<String> suspended(Set<String> names) {
        Set<String> result = new TreeSet<>();
        for (String name : names) {
            try {
                if ((pm.getApplicationInfo(name, PackageManager.MATCH_DISABLED_COMPONENTS).flags
                        & ApplicationInfo.FLAG_SUSPENDED) != 0) result.add(name);
            } catch (PackageManager.NameNotFoundException ignored) { /* Uninstalled during focus. */ }
        }
        return result;
    }
}
