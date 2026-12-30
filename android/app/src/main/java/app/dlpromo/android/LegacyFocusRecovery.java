package app.dlpromo.android;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Process;
import android.os.UserHandle;

import java.io.IOException;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** One-way cleanup for a 1.1.0 upgrade. Never called by the timer or overlay. */
final class LegacyFocusRecovery {
    private static final String OLD_LIST = "suspended";
    private static final Pattern PACKAGE = Pattern.compile("[a-zA-Z][a-zA-Z0-9_]*(?:\\.[a-zA-Z][a-zA-Z0-9_]*)+");
    private final PackageManager pm;
    private final SharedPreferences prefs;

    LegacyFocusRecovery(Context context) {
        pm = context.getPackageManager();
        prefs = context.getSharedPreferences("focus_guard", Context.MODE_PRIVATE);
    }

    boolean pending() { return prefs.contains(OLD_LIST); }

    static String restoreCommand(int user, Set<String> names, boolean batch) {
        if (user < 0 || names.isEmpty()) throw new IllegalArgumentException();
        for (String name : names)
            if (name == null || name.length() > 255 || !PACKAGE.matcher(name).matches())
                throw new IllegalArgumentException();
        String cmd = "/system/bin/cmd package unsuspend --user " + user + " ";
        String packages = String.join(" ", names);
        return "[ \"$(/system/bin/id -u)\" = 0 ] || exit 1\n" + (batch ? cmd + packages + " >/dev/null 2>&1"
                : "for pkg in " + packages + "; do " + cmd + "\"$pkg\" >/dev/null 2>&1; done");
    }

    private Set<String> remaining(Set<String> old) {
        Set<String> result = new TreeSet<>();
        for (String name : old) {
            try {
                ApplicationInfo info = pm.getApplicationInfo(name, PackageManager.MATCH_DISABLED_COMPONENTS);
                if ((info.flags & ApplicationInfo.FLAG_SUSPENDED) != 0
                        && UserHandle.getUserHandleForUid(info.uid).equals(Process.myUserHandle())) result.add(name);
            } catch (PackageManager.NameNotFoundException ignored) { /* Uninstalled since 1.1.0. */ }
        }
        return result;
    }

    // Inspection on startup is read-only. Only an explicit native confirmation can request ROOT.
    boolean clean(boolean confirmed) {
        if (!pending()) return true;
        try {
            Set<String> left = remaining(prefs.getStringSet(OLD_LIST, Collections.emptySet()));
            if (confirmed && !left.isEmpty()) {
                int user = Process.myUid() / 100000;
                if (!UserHandle.getUserHandleForUid(user * 100000).equals(Process.myUserHandle())) return false;
                String command = restoreCommand(user, left, Build.VERSION.SDK_INT >= 31);
                java.lang.Process task = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
                try { task.waitFor(35, TimeUnit.SECONDS); }
                finally { if (task.isAlive()) task.destroy(); }
                left = remaining(left);
            }
            if (left.isEmpty()) return prefs.edit().remove(OLD_LIST).commit();
            prefs.edit().putStringSet(OLD_LIST, left).apply();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException | RuntimeException unavailable) { /* Retain the journal for a manual retry. */ }
        return false;
    }
}
