package app.dlpromo.android;

import static org.junit.Assert.*;
import static app.dlpromo.android.LocalApi.json;

import android.app.usage.UsageEvents;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.view.ContextThemeWrapper;
import android.view.LayoutInflater;
import android.view.View;
import android.widget.FrameLayout;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.util.Arrays;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;

@RunWith(AndroidJUnit4.class)
public class FocusTest {
    private final Context context = ApplicationProvider.getApplicationContext();
    private static final int OPEN = UsageEvents.Event.MOVE_TO_FOREGROUND;
    private static final int LEAVE = UsageEvents.Event.MOVE_TO_BACKGROUND;

    @Test public void homeSettingsPhoneAndDLPromoAreNotCovered() {
        FocusApps apps = new FocusApps(context);
        apps.loadExceptions();
        long time = 1;
        assertFalse(apps.shouldCover());
        for (String name : new String[]{context.getPackageName(), "com.android.settings", "com.android.phone",
                "com.android.systemui", "com.android.permissioncontroller", "com.android.emergency"}) {
            apps.event(time++, OPEN, "example.other");
            assertTrue(apps.shouldCover());
            apps.event(time++, OPEN, name);
            assertFalse(apps.shouldCover());
        }
        Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
        for (ResolveInfo entry : context.getPackageManager().queryIntentActivities(home, PackageManager.MATCH_DEFAULT_ONLY)) {
            apps.event(time++, OPEN, entry.activityInfo.packageName);
            assertFalse(apps.shouldCover());
        }
    }

    @Test public void staleEventsAndBackgroundServicesCannotReopenTheOverlay() {
        FocusApps apps = new FocusApps(context);
        apps.loadExceptions();
        apps.event(10, OPEN, "example.first");
        apps.event(15, OPEN, "example.second");
        apps.event(16, LEAVE, "example.first");
        assertTrue(apps.shouldCover());
        apps.event(17, LEAVE, "example.second");
        assertFalse(apps.shouldCover());
        apps.event(20, OPEN, context.getPackageName());
        apps.event(15, OPEN, "example.second");
        apps.event(21, UsageEvents.Event.USER_INTERACTION, "example.third");
        assertFalse(apps.shouldCover());
    }

    @Test public void visibleClockMatchesWorkPhaseAndStopsForRest() throws Exception {
        JSONObject data = json("id","timer1", "mode","interval", "running",true, "sound",false,
                "start",1000, "end",16000, "work",3, "rest",1, "rounds",4, "reminder",0);
        TimerPlan plan = new TimerPlan(data);
        assertEquals("00:03", FocusOverlay.time(plan, 1000));
        assertEquals("00:01", FocusOverlay.time(plan, 3999));
        assertFalse(plan.blockApps(4000));
        assertEquals("00:03", FocusOverlay.time(plan, 5000));
        assertFalse(plan.blockApps(16000));
        TimerPlan up = new TimerPlan(data.put("mode","countup").put("end",0));
        assertEquals("1:01:01", FocusOverlay.time(up, 3662000));
    }

    @Test public void overlayHasAnExplicitReturnAndEscape() {
        Intent intent = FocusOverlay.returnIntent(context);
        assertEquals(MainActivity.class.getName(), intent.getComponent().getClassName());
        assertEquals(context.getPackageName(), intent.getComponent().getPackageName());
        assertNotEquals(0, intent.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK);
        assertNotEquals(0, intent.getFlags() & Intent.FLAG_ACTIVITY_SINGLE_TOP);
        assertEquals(0, intent.getFlags() & Intent.FLAG_ACTIVITY_CLEAR_TASK);
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> {
            Context themed = new ContextThemeWrapper(context, R.style.Theme_DLPromo);
            View shield = LayoutInflater.from(themed).inflate(R.layout.focus_overlay, new FrameLayout(themed), false);
            assertTrue(shield.isClickable());
            assertTrue(shield.findViewById(R.id.focus_return).isClickable());
            assertTrue(shield.findViewById(R.id.focus_dismiss).isClickable());
        });
    }

    @Test public void oldJournalOnlySupportsRecovery() {
        Set<String> names = new TreeSet<>(Arrays.asList("example.a","example.b"));
        String command = LegacyFocusRecovery.restoreCommand(10, names, true);
        assertTrue(command.contains("cmd package unsuspend --user 10 example.a example.b"));
        assertFalse(command.contains("package suspend"));
        assertTrue(LegacyFocusRecovery.restoreCommand(0, names, false).contains("unsuspend --user 0"));
        for (String invalid : new String[]{"--user", "com.a b", "a.b\n", "a.b;echo", "a.b$X", "a.'b", "a..b", ""}) {
            try {
                LegacyFocusRecovery.restoreCommand(0, Collections.singleton(invalid), true);
                fail("Bad argument accepted");
            } catch (IllegalArgumentException expected) { }
        }
    }
}
