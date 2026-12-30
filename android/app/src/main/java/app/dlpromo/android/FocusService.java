package app.dlpromo.android;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;

import androidx.core.content.ContextCompat;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Only the active, user-started timer owns an overlay. Nothing restarts on boot. */
public final class FocusService extends Service {
    private static final String CHANNEL = "focus_overlay";
    private static final String RELEASE = "app.dlpromo.android.RELEASE_FOCUS";
    private static final long POLL_MS = 300;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private FocusGuard guard;
    private FocusApps apps;
    private FocusOverlay overlay;
    private boolean running, querying;
    private int generation;
    private long lastAnswer;
    private final Runnable update = this::tick;
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { refresh(); }
    };

    private Notification notice() {
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.focus_channel),
                NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        PendingIntent open = PendingIntent.getActivity(this, 0, FocusOverlay.returnIntent(this),
                PendingIntent.FLAG_IMMUTABLE);
        PendingIntent release = PendingIntent.getService(this, 0,
                new Intent(this, FocusService.class).setAction(RELEASE), PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_timer)
                .setContentTitle(getString(R.string.focus_channel)).setContentIntent(open)
                .setContentText(getString(R.string.focus_notice)).setShowWhen(false)
                .setOngoing(true).setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_SERVICE)
                .addAction(new Notification.Action.Builder(null, getString(R.string.focus_release), release).build());
        if (Build.VERSION.SDK_INT >= 31)
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return builder.build();
    }

    @Override public void onCreate() {
        super.onCreate();
        guard = FocusGuard.get(this);
        apps = new FocusApps(this);
        overlay = new FocusOverlay(this, guard::disable);
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        filter.addAction(Intent.ACTION_USER_PRESENT);
        filter.addAction(Intent.ACTION_TIME_CHANGED);
        ContextCompat.registerReceiver(this, screen, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && RELEASE.equals(intent.getAction())) {
            guard.disable();
            stopSelf(startId);
        } else {
            try {
                startForeground(3, notice());
                running = true;
                guard.attach(this);
            } catch (RuntimeException unavailable) {
                guard.serviceFailed();
                stopSelf(startId);
            }
        }
        return START_NOT_STICKY;
    }

    private boolean watching(TimerPlan plan, long now) {
        return running && plan != null && plan.blockApps(now) && guard.awaySince() != 0
                && getSystemService(PowerManager.class).isInteractive()
                && !getSystemService(KeyguardManager.class).isKeyguardLocked();
    }

    void refresh() {
        generation++;
        main.removeCallbacks(update);
        if (running) tick();
    }

    private void tick() {
        long now = System.currentTimeMillis();
        TimerPlan plan = guard.current(now);
        if (plan == null) {
            running = false;
            overlay.hide();
            guard.detach(this);
            stopSelf();
            return;
        }
        long delay = 15000;
        if (watching(plan, now)) {
            delay = POLL_MS;
            if (SystemClock.elapsedRealtime() - lastAnswer > 2000) overlay.hide();
            if (!querying) query(guard.awaySince(), generation);
        } else {
            overlay.hide();
        }
        // Remove the window on a deadline even if a usage query hangs or the WebView sleeps.
        if (!plan.up()) delay = Math.max(1, Math.min(delay, plan.next(now) - now));
        main.postDelayed(update, delay);
    }

    private void query(long leftAt, int ticket) {
        querying = true;
        worker.execute(() -> {
            try {
                boolean cover = apps.check(leftAt);
                main.post(() -> apply(ticket, cover, true));
            } catch (RuntimeException unavailable) {
                main.post(() -> apply(ticket, false, false));
            }
        });
    }

    private void apply(int ticket, boolean cover, boolean valid) {
        querying = false;
        if (!running || ticket != generation) return;
        long now = System.currentTimeMillis();
        TimerPlan plan = guard.current(now);
        lastAnswer = SystemClock.elapsedRealtime();
        if (!valid) {
            guard.fail("无法识别前台应用，已关闭屏蔽。请检查使用情况和悬浮窗权限。");
        } else if (!cover || !watching(plan, now)) {
            overlay.hide();
        } else {
            try { overlay.show(plan, now); }
            catch (RuntimeException unavailable) {
                overlay.hide();
                guard.fail("悬浮窗无法显示，已关闭屏蔽。请检查系统授权。");
            }
        }
    }

    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        overlay.hide();
        refresh();
    }

    @Override public void onTaskRemoved(Intent rootIntent) { guard.timer(null); }

    @Override public void onDestroy() {
        running = false;
        main.removeCallbacksAndMessages(null);
        unregisterReceiver(screen);
        worker.shutdownNow();
        overlay.hide();
        guard.detach(this);
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
