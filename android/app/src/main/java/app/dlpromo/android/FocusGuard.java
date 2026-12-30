package app.dlpromo.android;

import android.app.Application;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** Device-only consent and recovery state. One serialized worker owns all package changes. */
final class FocusGuard {
    private static final String PENDING = "suspended";
    private static final boolean BATCH = Build.VERSION.SDK_INT >= 31;
    static FocusGuard get(Context context) {
        return ((DLPromoApp) context.getApplicationContext()).focusGuard();
    }

    private final Application context;
    private final FocusApps apps;
    private final SharedPreferences prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor();
    private volatile TimerPlan plan;
    private volatile boolean enabled, attached;
    private boolean starting, checking, retry;
    private String message = "";
    private Consumer<JSONObject> listener;

    // Worker thread only.
    private ScheduledFuture<?> next;
    private FocusShell session;
    private String sessionId;

    FocusGuard(Application context) {
        this.context = context;
        apps = new FocusApps(context);
        prefs = context.getSharedPreferences("focus_guard", Context.MODE_PRIVATE);
        enabled = prefs.getBoolean("enabled", false);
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

    // Called only after an explicit, native confirmation, never by restoring a web backup.
    void authorize() {
        if (enabled || checking || retry) return;
        checking = true;
        show("正在请求 ROOT 权限…");
        worker.execute(() -> {
            boolean granted = FocusShell.available();
            main.post(() -> {
                if (!checking) return;
                checking = false;
                enabled = granted;
                prefs.edit().putBoolean("enabled", granted).apply();
                show(granted ? "已获授权，开始专注时自动屏蔽。" : "未获得 ROOT 权限，普通计时仍可使用。");
            });
        });
    }

    void disable() {
        checking = enabled = false;
        prefs.edit().putBoolean("enabled", false).apply();
        timer(null);
        show(retry ? message : "");
    }

    void timer(JSONObject data) {
        TimerPlan requested = null;
        if (enabled && data != null) {
            try {
                TimerPlan candidate = new TimerPlan(data);
                if (candidate.focusSession(System.currentTimeMillis())) requested = candidate;
            } catch (JSONException invalid) { /* Invalid input must release, never extend a block. */ }
        }
        if (requested == null && plan == null && !attached && !starting) return;
        plan = requested;
        if (requested != null && !attached && !starting) {
            starting = true;
            try {
                context.startForegroundService(new Intent(context, FocusService.class));
            } catch (RuntimeException unavailable) {
                serviceFailed();
                return;
            }
        }
        worker.execute(this::reconcile);
    }

    void serviceStarted() {
        starting = false;
        attached = true;
        worker.execute(this::reconcile);
    }

    void serviceStopped() {
        if (!attached) return;
        attached = false;
        plan = null;
        worker.execute(this::reconcile);
    }

    void serviceFailed() {
        starting = false;
        disable();
        show("无法启动专注屏蔽服务，请在应用前台重试。");
    }

    private TimerPlan current() {
        TimerPlan p = plan;
        return enabled && attached && p != null && p.focusSession(System.currentTimeMillis()) ? p : null;
    }

    private boolean needed(String id) {
        TimerPlan p = current();
        return p != null && p.id.equals(id) && p.blockApps(System.currentTimeMillis());
    }

    private void reconcile() {
        if (next != null) next.cancel(false);
        try {
            if (session != null) {
                if (!needed(sessionId)) {
                    if (!release()) { fail(); return; }
                } else if (!session.renew()) {
                    fail();
                    return;
                }
            }
            TimerPlan p = current();
            if (p == null) {
                main.post(this::stopIfIdle);
                return;
            }
            if (p.blockApps(System.currentTimeMillis())) {
                if (session == null) acquire(p.id);
            } else if (session == null) {
                main.post(() -> {
                    if (!retry && enabled && !message.equals("间歇休息中，其他应用可用。"))
                        show("间歇休息中，其他应用可用。");
                });
            }
            // Timers in a background WebView can be throttled. Check the original
            // deadline and each interval boundary here, independent of timer alerts.
            long now = System.currentTimeMillis();
            long delay = p.up() ? 10000 : Math.max(1, Math.min(10000, p.next(now) - now));
            next = worker.schedule(this::reconcile, delay, TimeUnit.MILLISECONDS);
        } catch (IOException | InterruptedException | RuntimeException problem) {
            fail();
        }
    }

    private void acquire(String id) throws IOException, InterruptedException {
        if (prefs.contains(PENDING) && !release()) throw new IOException();
        Set<String> targets = apps.targets();
        if (!needed(id)) return;
        if (targets.isEmpty()) {
            main.post(() -> {
                if (needed(id) && !message.equals("没有需要屏蔽的应用。")) show("没有需要屏蔽的应用。");
            });
            return;
        }
        // Commit before invoking ROOT. Never suspend anything we cannot recover.
        if (!prefs.edit().putStringSet(PENDING, targets).commit()) throw new IOException();
        sessionId = id;
        session = new FocusShell(FocusApps.userId(), targets, BATCH);
        boolean started = session.start(() -> needed(id));
        if (!needed(id)) {
            if (!release()) throw new IOException();
            return;
        }
        Set<String> blocked = apps.suspended(targets);
        if (!started || blocked.isEmpty()) throw new IOException();
        // The full recovery set is already durable. Narrow it after verification.
        prefs.edit().putStringSet(PENDING, blocked).apply();
        String note = "已屏蔽 " + blocked.size() + " 个应用。" +
                (blocked.size() < targets.size() ? "部分应用受系统保护或未能暂停。" : "");
        main.post(() -> { if (needed(id)) show(note); });
    }

    private boolean release() {
        if (session != null) {
            session.close();
            session = null;
            sessionId = null;
        }
        if (!prefs.contains(PENDING)) return true;
        try {
            Set<String> left = apps.suspended(prefs.getStringSet(PENDING, Collections.emptySet()));
            if (!left.isEmpty()) {
                FocusShell.restore(FocusApps.userId(), left, BATCH);
                left = apps.suspended(left);
            }
            if (left.isEmpty()) return prefs.edit().remove(PENDING).commit();
            prefs.edit().putStringSet(PENDING, left).apply();
        } catch (RuntimeException unavailable) { /* Keep the on-disk recovery list. */ }
        return false;
    }

    private void fail() {
        enabled = false;
        prefs.edit().putBoolean("enabled", false).apply();
        boolean clean = release();
        main.post(() -> {
            plan = null;
            stopIfIdle();
            retry = !clean;
            show(clean ? "屏蔽未生效，已关闭。请检查 ROOT 授权和系统支持。"
                    : "仍有应用待恢复，请允许 ROOT 后重试。");
        });
    }

    private void stopIfIdle() {
        if (current() != null || !attached) return;
        attached = false;
        context.stopService(new Intent(context, FocusService.class));
        if (enabled && !retry && !checking) show("");
    }

    /** Startup, boot, upgrade or an explicit retry: only undo our own outstanding operation. */
    void recover(Runnable complete) {
        if (!prefs.contains(PENDING)) { complete.run(); return; }
        worker.execute(() -> {
            if (session == null) {
                boolean clean = release();
                main.post(() -> {
                    retry = !clean;
                    if (!clean) disable();
                    show(clean ? "已恢复上次专注暂停的应用。" : "仍有应用待恢复，请允许 ROOT 后重试。");
                });
            }
            main.post(complete);
        });
    }
}
