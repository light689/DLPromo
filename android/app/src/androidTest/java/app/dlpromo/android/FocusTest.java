package app.dlpromo.android;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.TimeUnit;

@RunWith(AndroidJUnit4.class)
public class FocusTest {
    private final Context context = ApplicationProvider.getApplicationContext();

    @Test public void homeSettingsPhoneAndThisAppAreNeverTargets() {
        Set<String> targets = new FocusApps(context).targets();
        assertFalse(targets.contains(context.getPackageName()));
        assertFalse(targets.contains("com.android.settings"));
        assertFalse(targets.contains("com.android.phone"));
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo entry : context.getPackageManager().queryIntentActivities(home, PackageManager.MATCH_DEFAULT_ONLY))
            assertFalse(targets.contains(entry.activityInfo.packageName));
    }

    @Test public void ignorePriorSuspensionsAndOtherProfiles() {
        ApplicationInfo app = new ApplicationInfo();
        app.packageName = "example.app";
        app.uid = FocusApps.userId() * 100000 + 19876;
        app.enabled = true;
        Set<String> keep = Collections.emptySet();
        assertTrue(FocusApps.eligible(app, keep));
        assertFalse(FocusApps.eligible(app, Collections.singleton(app.packageName)));
        app.flags = ApplicationInfo.FLAG_SUSPENDED;
        assertFalse(FocusApps.eligible(app, keep));
        app.flags = ApplicationInfo.FLAG_PERSISTENT;
        assertFalse(FocusApps.eligible(app, keep));
        app.flags = 0;
        app.uid += 100000;
        assertFalse(FocusApps.eligible(app, keep));
        app.uid = 1000;
        assertFalse(FocusApps.eligible(app, keep));
    }

    @Test public void shellRejectsAnythingExceptPackageNames() {
        for (String invalid : new String[]{"--user", "com.a b", "a.b\n", "a.b;echo", "a.b$X", "a.'b", "a..b", ""}) {
            try {
                FocusShell.script(0, Collections.singleton(invalid), true, false);
                fail("Bad argument accepted");
            } catch (IllegalArgumentException expected) { }
        }
    }

    // Run the real Android shell protocol with an unprivileged recorder. No su or package changes.
    private Process record(File log, boolean batch) throws Exception {
        Set<String> targets = new TreeSet<>(Arrays.asList("example.a", "example.b"));
        String script = FocusShell.script(10, targets, batch, false)
                .replace("/system/bin/id -u", "echo 0")
                .replace("/system/bin/cmd", "record")
                .replace("-t 45", "-t 2");
        ProcessBuilder builder = new ProcessBuilder("/system/bin/sh", "-c",
                "record() { echo \"$@\" >> \"$LOG_FILE\"; }\n" + script);
        builder.environment().put("LOG_FILE", log.getAbsolutePath());
        return builder.start();
    }

    @Test public void releaseOnCloseLostPipeOrMissingHeartbeat() throws Exception {
        for (String stop : new String[]{"close", "eof", "timeout", "cancel"}) {
            File log = File.createTempFile("guard", ".txt", context.getCacheDir());
            boolean batch = !stop.equals("eof");
            Process process = record(log, batch);
            try (FocusShell shell = new FocusShell(process)) {
                if (stop.equals("cancel")) {
                    assertFalse(shell.start(() -> false));
                } else {
                    assertTrue(shell.start(() -> true));
                    assertTrue(shell.renew());
                    if (stop.equals("eof")) process.getOutputStream().close();
                    if (!stop.equals("close")) assertTrue(process.waitFor(8, TimeUnit.SECONDS));
                }
            }
            String expected = batch ? "package suspend --user 10 example.a example.b\n"
                    : "package suspend --user 10 example.a\npackage suspend --user 10 example.b\n";
            assertEquals(stop, stop.equals("cancel") ? "" : expected + expected.replace("suspend", "unsuspend"),
                    new String(Files.readAllBytes(log.toPath()), java.nio.charset.StandardCharsets.UTF_8));
            assertTrue(log.delete());
        }
    }
}
