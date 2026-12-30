package app.dlpromo.android;

import static app.dlpromo.android.LocalApi.TOTALS;
import static app.dlpromo.android.LocalApi.json;
import static app.dlpromo.android.LocalApi.ok;
import static app.dlpromo.android.LocalApi.queryInt;

import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Map;

/** Calendar boundaries are client-local. A session belongs to its end day and start hour. */
final class Reports {
    private final LocalApi api;
    private final int days;
    private final LocalDate today;
    private final LocalDate start;
    private final String until;

    Reports(LocalApi api, Uri uri, String name) {
        this.api = api;
        int defaultDays = switch (name) {
            case "stats", "session_meta" -> 365;
            case "insights" -> 30;
            case "focus_summary" -> 7;
            default -> 1;
        };
        days = queryInt(uri, "days", defaultDays, name.equals("stats") ? 7 : 1, 730);
        int offset = queryInt(uri, "tz_offset", 0, -1440, 1440);
        today = LocalDateTime.now(ZoneOffset.UTC).plusMinutes(offset).toLocalDate();
        start = today.minusDays(days - 1);
        until = today.plusDays(1).toString();
    }

    JSONObject read(String name) throws JSONException {
        return switch (name) {
            case "stats" -> stats();
            case "tasks" -> ok(api.rows(TASKS, today.toString(), until)).put("date", today.toString());
            case "focus_summary" -> ok(json("days", days, "since", start.toString(), "until", until,
                    "rows", api.rows("SELECT task,cast(substr(start_at,12,2) as integer) hour," + TOTALS +
                            " FROM records WHERE end_at>=? AND end_at<? GROUP BY task,hour ORDER BY task,hour",
                            start.toString(), until)));
            case "insights" -> insights();
            case "session_meta" -> interruptions();
            default -> throw new IllegalArgumentException();
        };
    }

    private JSONObject stats() throws JSONException {
        JSONArray totals = api.rows("SELECT substr(end_at,1,10) date," + TOTALS +
                ",sum(kind='done') done,sum(kind='skip') skip FROM records WHERE end_at<? GROUP BY 1 ORDER BY 1", until);
        LocalDate monday = today.minusDays(today.getDayOfWeek().getValue() - 1);
        Map<LocalDate, JSONObject> calendar = new HashMap<>();
        int done = 0, skip = 0, abandon = 0, longest = 0, run = 0;
        LocalDate previous = null;
        long[] all = new long[2], week = new long[2], month = new long[2], window = new long[2];
        for (int i = 0; i < totals.length(); i++) {
            JSONObject row = totals.getJSONObject(i);
            LocalDate day = LocalDate.parse(row.getString("date"));
            if (row.getLong("minutes") > 0) {
                run = day.minusDays(1).equals(previous) ? run + 1 : 1;
                longest = Math.max(longest, run);
                previous = day;
            }
            if (!day.isBefore(start)) {
                calendar.put(day, row);
                done += row.getInt("done");
                skip += row.getInt("skip");
                abandon += row.getInt("abandons");
            }
            for (int k = 0; k < 2; k++) {
                long value = row.getLong(k == 0 ? "minutes" : "actual_minutes");
                all[k] += value;
                if (!day.isBefore(monday)) week[k] += value;
                if (!day.isBefore(today.minusDays(29))) month[k] += value;
                if (!day.isBefore(start)) window[k] += value;
            }
        }
        JSONArray daily = new JSONArray();
        for (int i = 0; i < days; i++) {
            LocalDate day = start.plusDays(i);
            JSONObject row = calendar.get(day);
            daily.put(row != null ? row :
                    json("date", day.toString(), "minutes", 0, "actual_minutes", 0, "count", 0, "abandons", 0));
        }
        JSONObject last = daily.getJSONObject(days - 1);
        int current = previous == null || previous.isBefore(today.minusDays(1)) ? 0 : run;
        return ok(json("daily", daily, "days", days, "counts", json("done", done, "skip", skip, "abandon", abandon),
                "current_streak", current, "streak", longest, "longest_streak", longest,
                "today_minutes", last.getLong("minutes"), "today_actual_minutes", last.getLong("actual_minutes"),
                "week_minutes", week[0], "week_actual_minutes", week[1],
                "alltime_minutes", all[0], "alltime_actual_minutes", all[1],
                "total_minutes", window[0], "actual_minutes", window[1],
                "avg30", Math.round(month[0] / 3.0) / 10.0, "avg30_actual", Math.round(month[1] / 3.0) / 10.0));
    }

    private static final String QUITS = " FROM quit_logs WHERE quit_at>=? AND quit_at<?";

    private JSONObject interruptions() throws JSONException {
        JSONArray rows = api.rows("SELECT substr(quit_at,1,10) day,count(*) n" + QUITS + " GROUP BY day",
                start.toString(), until);
        Map<String, Integer> byDay = new HashMap<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            byDay.put(row.getString("day"), row.getInt("n"));
        }
        JSONArray series = new JSONArray();
        for (int i = 0; i < days; i++) {
            String date = start.plusDays(i).toString();
            series.put(json("date", date, "quit_count", byDay.getOrDefault(date, 0)));
        }
        return ok(json("days", days, "items", series));
    }

    private JSONObject insights() throws JSONException {
        String since = start.toString();
        JSONObject data = api.first("SELECT count(*) total,coalesce(sum(reason=''),0) unlabelled," +
                "count(distinct substr(quit_at,1,10)) active_days" + QUITS, since, until);
        JSONArray top = api.rows("SELECT reason,count(*) count" + QUITS +
                " AND reason!='' GROUP BY reason ORDER BY count DESC,reason LIMIT 5", since, until);
        JSONArray counts = api.rows("SELECT substr(quit_at,12,2) hour,count(*) count" + QUITS +
                " GROUP BY hour", since, until);
        int[] hours = new int[24];
        for (int i = 0; i < counts.length(); i++) {
            JSONObject row = counts.getJSONObject(i);
            hours[row.getInt("hour")] = row.getInt("count");
        }
        int peak = 0;
        JSONArray series = new JSONArray();
        for (int i = 0; i < hours.length; i++) {
            if (hours[i] > hours[peak]) peak = i;
            series.put(json("hour", i, "count", hours[i]));
        }
        int total = data.getInt("total");
        return ok(data.put("days", days).put("reasons", top).put("hours", series)
                .put("peak_hour", total > 0 ? peak : JSONObject.NULL)
                .put("average_per_day", Math.round(total * 10.0 / days) / 10.0));
    }

    private static final String TASKS = """
            WITH totals AS (
                SELECT task name, sum(kind!='abandon' AND end_at>=?) today_pomos,
                       max(end_at) last_at, sum(kind!='abandon') completed_pomos,
                       sum(CASE WHEN kind!='abandon' THEN planned_minutes ELSE 0 END) credited_minutes,
                       sum(actual_minutes) actual_minutes, sum(kind='abandon') abandons
                FROM records WHERE task!='' AND end_at<? GROUP BY task
            ), names AS (SELECT name FROM task_goals UNION SELECT name FROM totals)
            SELECT names.name, goals.target_pomos, coalesce(t.today_pomos,0) today_pomos, t.last_at,
                   coalesce(t.completed_pomos,0) completed_pomos, coalesce(t.credited_minutes,0) credited_minutes,
                   coalesce(t.actual_minutes,0) actual_minutes, coalesce(t.abandons,0) abandons
            FROM names LEFT JOIN task_goals goals ON goals.name=names.name
                       LEFT JOIN totals t ON t.name=names.name
            ORDER BY goals.target_pomos IS NULL, names.name
            """;
}
