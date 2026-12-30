package app.dlpromo.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

/** Runs only during a user-initiated timer, independently of optional timer reminders. */
public final class FocusService extends Service {
    private static final String CHANNEL = "focus_guard";
    private static final String RELEASE = "app.dlpromo.android.RELEASE_FOCUS";

    private Notification notice() {
        NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.focus_channel),
                NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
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

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        FocusGuard guard = FocusGuard.get(this);
        if (intent != null && RELEASE.equals(intent.getAction())) {
            guard.disable();
            stopSelf(startId);
        } else {
            try {
                startForeground(3, notice());
                guard.serviceStarted();
            } catch (RuntimeException unavailable) {
                guard.serviceFailed();
                stopSelf(startId);
            }
        }
        return START_NOT_STICKY;
    }

    @Override public void onTaskRemoved(Intent rootIntent) {
        FocusGuard.get(this).timer(null);
    }

    @Override public void onDestroy() {
        FocusGuard.get(this).serviceStopped();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
