package app.dlpromo.android;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.function.Consumer;

/** Main-thread owner of device consent and the current timer. No app state is changed. */
final class FocusGuard {
    private static final String ENABLED = "overlay_enabled";

    static FocusGuard get(Context context) {
        return ((DLPromoApp) context.getApplicationContext()).focusGuard();
    }

    private final Application context;
    private final SharedPreferences prefs;
    private final LegacyFocusRecovery legacy;
    private final Handler main = new Handler(Looper.getMainLooper());
    private TimerPlan plan;
    private FocusService service;
    private boolean enabled, starting, checking, retry;
    private long awaySince, resumedAt;
    private String message = "";
    private Consumer<JSONObject> listener;

    FocusGuard(Application context) {
        this.context = context;
        prefs = context.getSharedPreferences("focus_guard", Context.MODE_PRIVATE);
        legacy = new LegacyFocusRecovery(context);
        // 1.1.0 consent was for a different mechanism. Do not carry it over.
        if (prefs.contains("enabled")) prefs.edit().remove("enabled").apply();
        enabled = prefs.getBoolean(ENABLED, false);
    }

    void listen(Consumer<JSONObject> changed) { listener = changed; }

    JSONObject status() {
        try {
            return LocalApi.json("enabled", enabled, "checking", checking, "retry", retry, "message", message);
        } catch (JSONException impossible) { throw new AssertionError(impossible); }
    }

    private void show(String text) {
        message = text;
        if (listener != null) listener.accept(status());
    }

    void recover(boolean confirmed) {
        if (checking || !legacy.pending()) return;
        checking = true;
        if (confirmed) show("正在解除旧版留下的限制…");
        new Thread(() -> {
            boolean clean = legacy.clean(confirmed);
            main.post(() -> {
                checking = false;
                retry = !clean;
                show(clean ? (confirmed ? "旧版限制已解除。" : "")
                        : "检测到旧版留下的限制，可单独恢复受限应用。");
            });
        }, "DLPromo-upgrade").start();
    }

    void enable() {
        if (!FocusApps.ready(context)) {
            fail("请先允许悬浮窗和使用情况访问权限。普通计时仍可使用。");
            return;
        }
        enabled = true;
        prefs.edit().putBoolean(ENABLED, true).apply();
        show("");
    }

    void disable() { fail(""); }

    void fail(String reason) {
        enabled = false;
        prefs.edit().putBoolean(ENABLED, false).apply();
        timer(null);
        show(reason);
    }

    void foreground(boolean visible) {
        long now = System.currentTimeMillis();
        if (visible) {
            resumedAt = now;
            awaySince = 0;
            if (enabled && !FocusApps.ready(context)) {
                fail("专注遮罩所需的权限已关闭，已停止屏蔽。");
                return;
            }
        } else if (awaySince == 0) {
            // Android can record the next activity just before delivering onPause.
            awaySince = Math.max(Math.min(resumedAt, now), now - 1000);
        }
        if (service != null) service.refresh();
    }

    void timer(JSONObject data) {
        TimerPlan requested = null;
        if (enabled && data != null) {
            try {
                TimerPlan candidate = new TimerPlan(data);
                if (candidate.focusSession(System.currentTimeMillis())) requested = candidate;
            } catch (JSONException invalid) { /* Invalid snapshots always remove the overlay. */ }
        }
        plan = requested;
        if (service != null) {
            service.refresh();
        } else if (requested != null && !starting) {
            starting = true;
            try {
                context.startForegroundService(new Intent(context, FocusService.class));
            } catch (RuntimeException unavailable) {
                serviceFailed();
            }
        }
    }

    TimerPlan current(long now) {
        return enabled && plan != null && plan.focusSession(now) ? plan : null;
    }

    long awaySince() { return awaySince; }

    void attach(FocusService owner) {
        starting = false;
        service = owner;
        service.refresh();
    }

    void detach(FocusService owner) {
        if (service != owner) return;
        service = null;
        plan = null;
    }

    void serviceFailed() {
        starting = false;
        fail("无法启动专注遮罩，请检查权限后在应用前台重试。");
    }
}
