package app.dlpromo.android;

import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.view.ContextThemeWrapper;
import android.view.Display;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.Locale;

/** A real, touch-opaque application overlay. The covered task is left intact. */
final class FocusOverlay {
    private final Context context;
    private final Runnable release;
    private WindowManager windows;
    private View view;

    FocusOverlay(Context context, Runnable release) {
        this.context = context;
        this.release = release;
    }

    static Intent returnIntent(Context context) {
        return new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
                .addCategory(Intent.CATEGORY_LAUNCHER)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    private void back() {
        // Keep the window visible until the activity resumes. Android can require
        // a visible overlay when starting an activity from a background service.
        View shield = view;
        if (shield == null) return;
        try {
            context.startActivity(returnIntent(context));
            // Some OEMs silently refuse background launches. Keep an escape available.
            shield.postDelayed(() -> {
                if (view == shield) {
                    TextView hint = shield.findViewById(R.id.focus_explanation);
                    hint.setText(R.string.focus_return_failed);
                }
            }, 2500);
        }
        catch (RuntimeException denied) {
            Toast.makeText(context, R.string.focus_return_failed, Toast.LENGTH_LONG).show();
        }
    }

    private Context windowContext() {
        Context base = context;
        if (Build.VERSION.SDK_INT >= 30) {
            Display display = context.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
            base = context.createDisplayContext(display)
                    .createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
        }
        return new ContextThemeWrapper(base, R.style.Theme_DLPromo);
    }

    void show(TimerPlan plan, long now) {
        if (!plan.blockApps(now)) { hide(); return; }
        if (view == null) {
            Context themed = windowContext();
            windows = themed.getSystemService(WindowManager.class);
            View shield = LayoutInflater.from(themed).inflate(R.layout.focus_overlay, new FrameLayout(themed), false);
            shield.setBackgroundColor(themed.getColor(R.color.paper));
            shield.findViewById(R.id.focus_return).setOnClickListener(v -> back());
            shield.findViewById(R.id.focus_dismiss).setOnClickListener(v -> release.run());
            shield.setOnKeyListener((v, key, event) -> {
                if (key != KeyEvent.KEYCODE_BACK) return false;
                if (event.getAction() == KeyEvent.ACTION_UP) back();
                return true;
            });
            WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                    WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM, PixelFormat.OPAQUE);
            params.setTitle(context.getString(R.string.focus_channel));
            view = shield;
            windows.addView(shield, params);
            shield.requestFocus();
        }
        TextView clock = view.findViewById(R.id.focus_clock);
        String time = time(plan, now);
        if (!time.contentEquals(clock.getText())) {
            clock.setText(time);
            TextView caption = view.findViewById(R.id.focus_caption);
            caption.setText(plan.up() ? R.string.focus_elapsed : R.string.focus_remaining);
        }
    }

    static String time(TimerPlan plan, long now) {
        long seconds = plan.up() ? (now - plan.start) / 1000 : (plan.next(now) - now + 999) / 1000;
        return seconds >= 3600
                ? String.format(Locale.ROOT, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
                : String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60);
    }

    void hide() {
        if (view == null) return;
        View shield = view;
        view = null;
        try { windows.removeViewImmediate(shield); }
        catch (IllegalArgumentException removed) { /* System already removed the window. */ }
        windows = null;
    }
}
