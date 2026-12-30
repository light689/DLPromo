package app.dlpromo.android;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONException;
import org.json.JSONObject;

/** Only one future boundary is armed. UI updates and alarm broadcasts run on the main thread. */
final class TimerAlerts {
    static final String CONTROL = "app.dlpromo.android.TIMER_CONTROL";
    private static final String PROGRESS = "progress", ALERT = "alerts", SILENT = "silent";
    private static final int CLOCK = 1, EVENT = 2;
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
    static boolean foreground;

    private final Context context;
    private final SharedPreferences prefs;
    private final NotificationManager notices;
    private final AlarmManager alarms;
    private final PendingIntent boundary;

    TimerAlerts(Context context) {
        this.context = context.getApplicationContext();
        prefs = context.getSharedPreferences("alerts", Context.MODE_PRIVATE);
        notices = context.getSystemService(NotificationManager.class);
        alarms = context.getSystemService(AlarmManager.class);
        boundary = PendingIntent.getBroadcast(context, 0, new Intent(context, TimerReceiver.class), FLAGS);
        channel(PROGRESS, R.string.channel_timer, NotificationManager.IMPORTANCE_LOW);
        channel(SILENT, R.string.channel_silent, NotificationManager.IMPORTANCE_LOW);
        channel(ALERT, R.string.channel_alerts, NotificationManager.IMPORTANCE_HIGH);
    }

    private void channel(String id, int title, int level) {
        NotificationChannel channel = new NotificationChannel(id, context.getString(title), level);
        if (level == NotificationManager.IMPORTANCE_LOW) channel.setSound(null, null);
        channel.setShowBadge(false);
        notices.createNotificationChannel(channel);
    }

    boolean enabled() { return notices.areNotificationsEnabled(); }
    boolean exact() { return Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms(); }

    private PendingIntent open(TimerPlan control) {
        Intent intent = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (control != null) {
            intent.setAction(CONTROL).putExtra("id", control.id).putExtra("pause", control.running);
        }
        return PendingIntent.getActivity(context, control == null ? 0 : 1, intent, FLAGS);
    }

    private Notification.Builder builder(String channel, String title) {
        return new Notification.Builder(context, channel).setSmallIcon(R.drawable.ic_timer)
                .setColor(0xffb04732).setContentTitle(title).setContentIntent(open(null))
                .setCategory(Notification.CATEGORY_ALARM).setVisibility(Notification.VISIBILITY_PRIVATE);
    }

    private void progress(TimerPlan timer, long now) {
        Notification.Builder b = builder(PROGRESS, "DLPromo · " + timer.label(now))
                .setOnlyAlertOnce(true).setOngoing(timer.running)
                .setContentText(timer.running ? "计时中" : "已暂停 · " + timer.pausedText);
        if (timer.running) {
            b.setWhen(timer.up() ? timer.start : timer.next(now))
                    .setUsesChronometer(true).setChronometerCountDown(!timer.up());
        } else b.setShowWhen(false);
        b.addAction(new Notification.Action.Builder(null, context.getString(
                timer.running ? R.string.pause : R.string.resume), open(timer)).build());
        post(CLOCK, b.build());
    }

    void event(String title, String text, boolean sound) {
        if (!enabled()) return;
        // The foreground Web Audio signal already matches the original client.
        post(EVENT, builder(sound && !foreground ? ALERT : SILENT, title).setContentText(text)
                .setAutoCancel(true).build());
    }

    private void post(int id, Notification notification) {
        try { notices.notify(id, notification); }
        catch (SecurityException ignored) { /* User revoked permission during the update. */ }
    }

    void refresh() { update(prefs.getString("timer", null)); }

    private TimerPlan parse(String raw) {
        if (raw == null) return null;
        try { return new TimerPlan(new JSONObject(raw)); }
        catch (JSONException ignored) { return null; }
    }

    void update(String raw) {
        long now = System.currentTimeMillis();
        long due = prefs.getLong("due", 0);
        TimerPlan old = parse(prefs.getString("timer", null));
        // An on-screen tick can win the race with AlarmManager. Consume the
        // previous boundary once, even when the web client has already reset.
        if (old != null && due > 0 && due <= now && enabled()) {
            String[] message = old.event(now);
            event(message[0], message[1], old.sound);
        }
        TimerPlan timer = enabled() ? parse(raw) : null;
        alarms.cancel(boundary);
        if (timer == null || timer.finished(now)) {
            prefs.edit().remove("timer").remove("due").apply();
            notices.cancel(CLOCK);
            return;
        }
        long next = timer.next(now);
        prefs.edit().putString("timer", raw).putLong("due", next).apply();
        progress(timer, now);
        if (next == 0) return;
        if (exact()) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, boundary);
                return;
            } catch (SecurityException ignored) { /* Special access changed. */ }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, boundary);
    }

    void clear() {
        update(null);
        notices.cancel(EVENT);
    }
}
