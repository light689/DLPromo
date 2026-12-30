package app.dlpromo.android;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Locale;

/**
 * One immutable snapshot per start, pause, extension or settings change.
 * Deadlines use the same wall clock as the web timer. No per-second wakeups.
 */
final class TimerPlan {
    final String id, mode, pausedText;
    final boolean running, sound;
    final long start, end, work, rest, reminder;
    final int rounds;

    TimerPlan(JSONObject state) throws JSONException {
        id = state.getString("id");
        mode = state.getString("mode");
        pausedText = state.optString("paused");
        running = state.getBoolean("running");
        sound = state.getBoolean("sound");
        start = state.getLong("start");
        end = state.getLong("end");
        work = state.getLong("work") * 1000;
        rest = state.getLong("rest") * 1000;
        reminder = state.getLong("reminder") * 60000;
        rounds = state.getInt("rounds");
        if (!id.matches("[a-zA-Z0-9_-]{1,128}") || !mode.matches("focus|short|long|interval|countup|countdown")
                || rounds < 2 || rounds > 20 || work < 1000 || work > 36000000
                || rest < 1000 || rest > 3600000 || reminder < 0 || reminder > 36000000
                || (running && (start <= 0 || (up() ? end != 0 : end <= start)))) {
            throw new JSONException("Invalid timer");
        }
    }

    boolean up() { return mode.equals("countup"); }
    boolean finished(long now) { return running && !up() && end <= now; }

    private long elapsed(long now) { return Math.max(0, now - start); }
    private int round(long now) { return (int)Math.min(rounds, 1 + elapsed(now) / (work + rest)); }
    private boolean resting(long now) { return round(now) < rounds && elapsed(now) % (work + rest) >= work; }

    boolean focusSession(long now) {
        long limit = 36000000L + (mode.equals("interval") ? (rounds - 1L) * rest : 0);
        return running && start <= now && !mode.equals("short") && !mode.equals("long")
                && !finished(now) && (up() || end - start <= limit);
    }

    boolean blockApps(long now) {
        return focusSession(now) && !(mode.equals("interval") && resting(now));
    }

    long next(long now) {
        if (!running || finished(now)) return 0;
        if (up()) return reminder == 0 ? 0 : start + (elapsed(now) / reminder + 1) * reminder;
        if (!mode.equals("interval")) return end;
        long base = start + (round(now) - 1) * (work + rest);
        return Math.min(end, base + work + (resting(now) ? rest : 0));
    }

    String label(long now) {
        return switch (mode) {
            case "countup" -> "正计时";
            case "countdown" -> "倒计时";
            case "short" -> "短休";
            case "long" -> "长休";
            case "interval" -> running ? (resting(now) ? "休息" : "专注") + " · " + round(now) + " / " + rounds : "间歇";
            default -> "专注";
        };
    }

    String[] event(long now) {
        if (up()) return new String[]{"正计时提醒", "已计时 " + (elapsed(now) / reminder * reminder / 60000) + " 分钟"};
        if (mode.equals("interval")) {
            if (finished(now)) return new String[]{"间歇结束", rounds + " 轮专注已完成"};
            long seconds = (next(now) - now + 999) / 1000;
            String remaining = String.format(Locale.ROOT, "%02d:%02d", seconds / 60, seconds % 60);
            return new String[]{"间歇提醒", resting(now)
                    ? "第 " + round(now) + " 轮结束，休息 " + remaining
                    : "开始第 " + round(now) + " / " + rounds + " 轮专注"};
        }
        if (mode.equals("focus")) return new String[]{"番茄结束", "本轮 " + (end - start) / 60000 + " 分钟已完成"};
        if (mode.equals("countdown")) return new String[]{"倒计时结束", "时间到了"};
        return new String[]{"休息结束", "准备开始下一轮专注"};
    }
}
