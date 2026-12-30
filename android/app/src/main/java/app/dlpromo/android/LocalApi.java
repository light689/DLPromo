package app.dlpromo.android;

import android.content.ContentValues;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.Writer;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * The app's local /api contract. All calls run on one background executor.
 * Keep SQL on this side of the bridge, bind all user text and support the
 * system SQLite on Android 8 (no RETURNING or modern UPSERT required).
 */
final class LocalApi {
    static final String TOTALS = "count(*) count, " +
            "coalesce(sum(CASE WHEN kind!='abandon' THEN planned_minutes ELSE 0 END),0) minutes," +
            "coalesce(sum(actual_minutes),0) actual_minutes,coalesce(sum(kind='abandon'),0) abandons";
    private static final DateTimeFormatter STAMP = DateTimeFormatter
            .ofPattern("uuuu-MM-dd HH:mm:ss", Locale.ROOT).withResolverStyle(ResolverStyle.STRICT);
    private static final String[] COLUMNS =
            "id kind task planned_minutes actual_minutes reason start_at end_at created_at".split(" ");
    private static final Pattern CSV_FORMULA = Pattern.compile("^[\\s\\p{Z}\\uFEFF]*[=+@＝＋＠－-]");
    private static final Pattern INVALID = Pattern.compile("[\\x00\\p{Cs}]");
    final SQLiteDatabase db;

    LocalApi(SQLiteDatabase db) { this.db = db; }

    static JSONObject json(Object... fields) throws JSONException {
        JSONObject result = new JSONObject();
        for (int i = 0; i < fields.length; i += 2) {
            result.put((String)fields[i], fields[i + 1]);
        }
        return result;
    }

    static JSONObject ok(Object data) throws JSONException {
        return json("ok", true, "data", data);
    }

    private static final class Invalid extends RuntimeException {
        final int status;
        Invalid(int status, String message) { super(message); this.status = status; }
    }

    private static void check(boolean pass, String message) {
        if (!pass) throw new Invalid(400, message);
    }

    private static JSONObject requireRow(JSONObject row) {
        if (row == null) throw new Invalid(404, "记录不存在");
        return row;
    }

    private static JSONObject readRow(Cursor c) throws JSONException {
        JSONObject row = new JSONObject();
        for (int i = 0; i < c.getColumnCount(); i++) {
            String name = c.getColumnName(i);
            switch (c.getType(i)) {
                case Cursor.FIELD_TYPE_NULL -> row.put(name, JSONObject.NULL);
                case Cursor.FIELD_TYPE_INTEGER -> row.put(name, c.getLong(i));
                case Cursor.FIELD_TYPE_FLOAT -> row.put(name, c.getDouble(i));
                case Cursor.FIELD_TYPE_STRING -> row.put(name, c.getString(i));
                case Cursor.FIELD_TYPE_BLOB -> throw new JSONException("Unexpected binary column");
            }
        }
        return row;
    }

    JSONObject first(String sql, String... params) throws JSONException {
        try (Cursor c = db.rawQuery(sql, params)) {
            return c.moveToFirst() ? readRow(c) : null;
        }
    }

    JSONArray rows(String sql, String... params) throws JSONException {
        JSONArray result = new JSONArray();
        try (Cursor c = db.rawQuery(sql, params)) {
            while (c.moveToNext()) result.put(readRow(c));
        }
        return result;
    }

    private static String text(JSONObject body, String key, int max) {
        if (!body.has(key)) return "";
        Object value = body.opt(key);
        check(value instanceof String && !INVALID.matcher((String)value).find(), "文本格式无效");
        String s = ((String)value).trim();
        return s.codePointCount(0, s.length()) > max ? s.substring(0, s.offsetByCodePoints(0, max)) : s;
    }

    private static String token(JSONObject body, String key) {
        Object value = body.opt(key);
        check(value instanceof String && ((String)value).matches("[a-zA-Z0-9_-]{1,128}"), "编号无效");
        return (String)value;
    }

    private static int number(Object value, int min, int max) {
        try {
            int n = Integer.parseInt(String.valueOf(value));
            if (min <= n && n <= max) return n;
        } catch (NumberFormatException ignored) { }
        throw new Invalid(400, "数值超出范围");
    }

    static int queryInt(Uri uri, String key, int fallback, int min, int max) {
        try {
            return Math.max(min, Math.min(max, Integer.parseInt(uri.getQueryParameter(key))));
        } catch (NumberFormatException ignored) { return fallback; }
    }

    private static String dateTime(String s) {
        check(s.length() == 19 && !s.startsWith("0000-"), "时间无效");
        try { LocalDateTime.parse(s, STAMP); }
        catch (java.time.DateTimeException e) { throw new Invalid(400, "时间无效"); }
        return s;
    }

    JSONObject request(String method, String path, JSONObject body) throws JSONException {
        try {
            boolean write = !method.equals("GET");
            if (write) db.beginTransaction();
            try {
                JSONObject result = route(method, Uri.parse(path), body);
                if (write) db.setTransactionSuccessful();
                return result;
            } finally {
                if (write) db.endTransaction();
            }
        } catch (Invalid error) {
            return json("ok", false, "error", error.getMessage(), "status", error.status);
        }
    }

    private JSONObject route(String method, Uri uri, JSONObject body) throws JSONException {
        check(!uri.isAbsolute() && uri.getAuthority() == null, "路径无效");
        List<String> parts = uri.getPathSegments();
        check(parts.size() >= 2 && parts.size() <= 3 && "api".equals(parts.get(0)), "路径无效");
        String name = parts.get(1);
        String id = parts.size() == 3 ? parts.get(2) : null;
        if ("exams".equals(name)) return exams(method, id, body);
        if (id != null) {
            check(id.matches("[0-9]{1,18}"), "记录编号无效");
            if ("records".equals(name) || "quit_logs".equals(name)) {
                if ("DELETE".equals(method)) return delete(name, id, body);
                if ("PATCH".equals(method)) return "records".equals(name)
                        ? record(id, body) : interruption(id, body);
            }
            throw new Invalid(404, "接口不存在");
        }
        return switch (method + " " + name) {
            case "GET health" -> json("ok", true, "db", true);
            case "GET records" -> list(uri, true);
            case "GET quit_logs" -> list(uri, false);
            case "POST records" -> record(null, body);
            case "POST quit" -> interruption(null, body);
            case "PUT tasks", "DELETE tasks" -> goal(method, body);
            case "GET stats", "GET insights", "GET session_meta", "GET tasks", "GET focus_summary" ->
                    new Reports(this, uri, name).read(name);
            default -> throw new Invalid(404, "接口不存在");
        };
    }

    private static final class Filter {
        final List<String> values = new ArrayList<>();
        String where = "";

        void add(String condition, String... args) {
            where += (where.isEmpty() ? " WHERE " : " AND ") + condition;
            Collections.addAll(values, args);
        }

        String[] args() { return values.toArray(new String[0]); }
    }

    private static Filter filter(Uri uri, boolean records) {
        Filter f = new Filter();
        if (!records) {
            String day = uri.getQueryParameter("date");
            if (day != null && !day.isEmpty()) {
                f.add("quit_at BETWEEN ? AND ?", dateTime(day + " 00:00:00"), day + " 23:59:59");
            }
            return f;
        }
        String kind = uri.getQueryParameter("kind");
        if (kind != null && kind.matches("done|skip|abandon")) f.add("kind=?", kind);
        String task = uri.getQueryParameter("task");
        if (task != null) f.add("task=?", task);
        String hour = uri.getQueryParameter("hour");
        if (hour != null) {
            f.add("substr(start_at,12,2)=?", String.format(Locale.ROOT, "%02d", number(hour, 0, 23)));
        }
        String q = uri.getQueryParameter("q");
        if (q != null && !q.trim().isEmpty()) {
            q = q.trim();
            check(q.codePointCount(0, q.length()) <= 500, "关键词过长");
            f.add("(instr(lower(task),lower(?))>0 OR instr(lower(reason),lower(?))>0)", q, q);
        }
        String start = uri.getQueryParameter("from"), end = uri.getQueryParameter("to");
        if (start != null && !start.isEmpty()) {
            if (start.length() == 10) start += " 00:00:00";
            f.add("end_at>=?", dateTime(start));
        }
        if (end != null && !end.isEmpty()) {
            if (end.length() == 10) end += " 23:59:59";
            check(start == null || start.compareTo(end) <= 0, "结束日期不能早于开始日期");
            f.add("end_at<=?", dateTime(end));
        }
        return f;
    }

    private JSONObject list(Uri uri, boolean records) throws JSONException {
        Filter f = filter(uri, records);
        String from = (records ? " FROM records" : " FROM quit_logs") + f.where;
        JSONObject summary = first("SELECT " + (records ? TOTALS : "count(*) count") + from, f.args());
        int limit = queryInt(uri, "limit", records ? 100 : 50, 1, records ? 1000 : 500);
        int offset = queryInt(uri, "offset", 0, 0, Integer.MAX_VALUE);
        String order = records ? "end_at" : "quit_at";
        JSONArray data = rows("SELECT *" + from + " ORDER BY " + order +
                " DESC,id DESC LIMIT " + limit + " OFFSET " + offset, f.args());
        return ok(data).put("total", summary.getLong("count")).put("summary", records ? summary : null);
    }

    // Stream the complete filter result straight into the user-selected document.
    void export(Uri uri, Writer out) throws IOException, JSONException {
        Filter f = filter(uri, true);
        boolean csv = "csv".equals(uri.getQueryParameter("format"));
        String query = "SELECT * FROM records" + f.where + " ORDER BY end_at DESC,id DESC";
        try (Cursor c = db.rawQuery(query, f.args())) {
            out.write(csv ? "\uFEFF" + String.join(",", COLUMNS) : "[");
            while (c.moveToNext()) {
                if (!csv) {
                    if (!c.isFirst()) out.write(",");
                    out.write(readRow(c).toString());
                    continue;
                }
                out.write("\r\n");
                for (int i = 0; i < COLUMNS.length; i++) {
                    if (i > 0) out.write(",");
                    String value = c.getString(c.getColumnIndexOrThrow(COLUMNS[i]));
                    if (CSV_FORMULA.matcher(value).find()) value = "'" + value;
                    out.write("\"" + value.replace("\"", "\"\"") + "\"");
                }
            }
            if (!csv) out.write("]");
        }
    }

    private JSONObject record(String id, JSONObject body) throws JSONException {
        JSONObject row = id == null ? new JSONObject() :
                requireRow(first("SELECT * FROM records WHERE id=?", id));
        for (java.util.Iterator<String> it = body.keys(); it.hasNext();) {
            String key = it.next();
            row.put(key, body.get(key));
        }
        String kind = row.optString("kind");
        check(kind.matches("done|skip|abandon"), "记录类型无效");
        int planned = number(row.opt("planned_minutes"), 1, 600);
        int actual = row.has("actual_minutes") && !"".equals(row.opt("actual_minutes"))
                ? number(row.opt("actual_minutes"), 0, 600) : "abandon".equals(kind) ? 0 : planned;
        String start = dateTime(row.optString("start_at")), end = dateTime(row.optString("end_at"));
        check(end.compareTo(start) >= 0, "时间无效");
        String reason = text(row, "reason", 500);
        check(!"abandon".equals(kind) || !reason.isEmpty(), "放弃记录必须填写原因");
        ContentValues values = new ContentValues();
        values.put("kind", kind);
        values.put("task", text(row, "task", 200));
        values.put("planned_minutes", planned);
        values.put("actual_minutes", actual);
        values.put("reason", reason);
        values.put("start_at", start);
        values.put("end_at", end);
        if (id == null && !body.isNull("session_id")) {
            String key = token(body, "session_id");
            JSONObject old = first("SELECT * FROM records WHERE session_id=?", key);
            if (old != null) return ok(old);
            values.put("session_id", key);
        }
        return save("records", id, values);
    }

    private JSONObject save(String table, String id, ContentValues values) throws JSONException {
        if (id == null) id = Long.toString(db.insertOrThrow(table, null, values));
        else db.update(table, values, "id=?", new String[]{id});
        return ok(requireRow(first("SELECT * FROM " + table + " WHERE id=?", id)));
    }

    private JSONObject interruption(String id, JSONObject body) throws JSONException {
        String reason = text(body, "reason", 500);
        ContentValues values = new ContentValues();
        String at = body.optString("quit_at");
        if (!at.isEmpty()) values.put("quit_at", dateTime(at));
        if (id != null) {
            check(!at.isEmpty() || body.has("reason"), "请填写时间或理由");
            if (body.has("reason")) values.put("reason", reason);
        } else {
            if (!body.isNull("event_id")) {
                String event = token(body, "event_id");
                JSONObject old = first("SELECT * FROM quit_logs WHERE event_id=?", event);
                if (old != null) {
                    if (reason.isEmpty()) return ok(old);
                    values.clear();
                    values.put("reason", reason);
                    return save("quit_logs", old.getString("id"), values);
                }
                values.put("event_id", event);
            }
            if (at.isEmpty()) values.put("quit_at", LocalDateTime.now().format(STAMP));
            values.put("reason", reason);
        }
        return save("quit_logs", id, values);
    }

    private JSONObject delete(String table, String id, JSONObject body) throws JSONException {
        JSONObject old = requireRow(first("SELECT id FROM " + table + " WHERE id=?", id));
        if ("quit_logs".equals(table)) {
            String reason = text(body, "reason", 500);
            check(!reason.isEmpty(), "请填写删除理由");
            String today = LocalDate.now().toString();
            if (first("SELECT count(*) n FROM quit_deletes WHERE date=?", today).getInt("n") >= 3)
                throw new Invalid(429, "今日删除次数已达上限（3次）");
            db.execSQL("INSERT INTO quit_deletes(quit_log_id,reason,date) VALUES(?,?,?)",
                    new Object[]{id, reason, today});
        }
        db.delete(table, "id=?", new String[]{id});
        return ok(old);
    }

    private JSONObject goal(String method, JSONObject body) throws JSONException {
        String name = text(body, "name", 201);
        check(!name.isEmpty() && name.codePointCount(0, name.length()) <= 200, "任务名称无效");
        if ("PUT".equals(method)) {
            db.execSQL("INSERT OR REPLACE INTO task_goals(name,target_pomos) VALUES(?,?)",
                    new Object[]{name, number(body.opt("target_pomos"), 1, 10000)});
        } else db.delete("task_goals", "name=?", new String[]{name});
        return ok(null);
    }

    private static JSONObject unpack(JSONObject row) throws JSONException {
        if (row.isNull("name")) return json("id", row.getString("id"), "revision", row.getInt("revision"),
                "operation", row.getString("operation"), "deleted", true);
        return row.put("alerts", new JSONArray(row.getString("alerts")));
    }

    private JSONObject exams(String method, String id, JSONObject body) throws JSONException {
        if (id == null && method.equals("GET")) {
            JSONArray exams = rows("SELECT * FROM exams ORDER BY rowid");
            for (int i = 0; i < exams.length(); i++) exams.put(i, unpack(exams.getJSONObject(i)));
            return ok(exams);
        }
        check(id != null && id.matches("[a-zA-Z0-9_-]{1,128}") && method.matches("PUT|DELETE"), "考试不存在");
        String operation = token(body, "operation");
        int revision = number(body.opt("revision"), 0, Integer.MAX_VALUE - 1);
        ContentValues fields = new ContentValues();
        fields.put("id", id);
        fields.put("revision", revision + 1);
        fields.put("operation", operation);
        if (method.equals("DELETE")) {
            for (String field : new String[]{"generation","name","duration","used","alerts"}) fields.putNull(field);
        } else {
            String name = text(body, "name", 101);
            String generation = token(body, "generation");
            check(!name.isEmpty() && name.length() <= 100 && !name.matches("(?s).*\\p{Cntrl}.*"), "考试名称无效");
            int duration = number(body.opt("duration"), 60000, 86400000);
            check(duration % 60000 == 0, "考试时长无效");
            int used = number(body.opt("used"), 0, duration);
            JSONArray alerts = body.optJSONArray("alerts");
            check(alerts != null && alerts.length() <= 8, "考试提醒无效");
            TreeSet<Integer> minutes = new TreeSet<>(Collections.reverseOrder());
            for (int i = 0; i < alerts.length(); i++)
                minutes.add(number(alerts.get(i), 1, duration / 60000 - 1));
            fields.put("name", name);
            fields.put("duration", duration);
            fields.put("used", used);
            fields.put("generation", generation);
            fields.put("alerts", new JSONArray(minutes).toString());
        }
        JSONObject old = first("SELECT * FROM exams WHERE id=?", id);
        if (old != null && old.getInt("revision") == revision + 1 && operation.equals(old.getString("operation")))
            return ok(unpack(old));
        // Check and update under the same SQLite transaction. Late checkpoints
        // cannot rewind a generation or resurrect a deleted exam.
        boolean canWrite = old == null ? revision == 0 :
                old.getInt("revision") == revision && !old.isNull("name") &&
                (!old.getString("generation").equals(fields.getAsString("generation")) ||
                    old.getInt("used") <= fields.getAsInteger("used"));
        if (!canWrite) return json("ok", false, "conflict", true, "status", 409,
                "error", "考试已在其他设备更新", "data", old == null ? JSONObject.NULL : unpack(old));
        if (old == null) db.insertOrThrow("exams", null, fields);
        else db.update("exams", fields, "id=?", new String[]{id});
        return ok(unpack(first("SELECT * FROM exams WHERE id=?", id)));
    }
}
