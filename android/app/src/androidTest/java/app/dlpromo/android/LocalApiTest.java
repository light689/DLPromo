package app.dlpromo.android;

import static org.junit.Assert.*;
import static app.dlpromo.android.LocalApi.json;

import android.net.Uri;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.StringWriter;
import java.time.LocalDate;
import java.time.ZoneOffset;

/** Uses the APK migrations but never opens the app's real database. */
@RunWith(AndroidJUnit4.class)
public class LocalApiTest {
    private LocalDatabase memory;
    private LocalApi api;
    private final LocalDate today = LocalDate.now(ZoneOffset.UTC);

    @Before public void open() {
        memory = new LocalDatabase(ApplicationProvider.getApplicationContext(), null);
        api = new LocalApi(memory.getWritableDatabase());
    }

    @After public void close() { memory.close(); }

    private JSONObject get(String path) throws Exception {
        return api.request("GET", "/api/" + path, new JSONObject());
    }

    private JSONObject record(String id, String kind, int minutes, String task) throws Exception {
        return json("session_id", id, "kind", kind, "task", task, "reason", "复盘\n\"%_\"",
                "planned_minutes", 25, "actual_minutes", minutes,
                "start_at", today.minusDays(1) + " 23:58:00", "end_at", today + " 00:01:00");
    }

    private JSONObject add(JSONObject body) throws Exception {
        return api.request("POST", "/api/records", body).getJSONObject("data");
    }

    @Test public void replayEditDeleteAndTaskTotals() throws Exception {
        assertTrue(get("health").getBoolean("db"));
        JSONObject row = add(record("abc", "skip", 3, "阅读 🍅"));
        assertEquals("阅读 🍅", add(record("abc", "skip", 3, "重复")).getString("task"));
        assertEquals(1, get("records").getInt("total"));
        api.request("PUT", "/api/tasks", json("name", "阅读 🍅", "target_pomos", 4));
        JSONObject task = get("tasks").getJSONArray("data").getJSONObject(0);
        assertEquals(4, task.getInt("target_pomos"));
        assertEquals(1, task.getInt("today_pomos"));
        assertEquals(25, task.getInt("credited_minutes"));
        String url = "/api/records/" + row.getLong("id");
        assertFalse(api.request("PATCH", url, json("kind","abandon","reason","")).getBoolean("ok"));
        assertTrue(api.request("PATCH", url, json("kind","abandon","reason","来电")).getBoolean("ok"));
        task = get("tasks").getJSONArray("data").getJSONObject(0);
        assertEquals(0, task.getInt("completed_pomos"));
        assertEquals(3, task.getInt("actual_minutes"));
        assertEquals(1, task.getInt("abandons"));
        assertTrue(api.request("DELETE", url, json()).getBoolean("ok"));
        assertEquals(404, api.request("DELETE", url, json()).getInt("status"));
        api.request("DELETE", "/api/tasks", json("name", "阅读 🍅"));
        assertEquals(0, get("tasks").getJSONArray("data").length());
    }

    @Test public void filteredExportsKeepAllRowsAndProtectSpreadsheetCells() throws Exception {
        add(record("one", "done", 25, "=A1"));
        add(record("two", "done", 25, "=A1"));
        add(record("three", "done", 25, ""));
        String filter = "?from=" + today + "&to=" + today + "&q=%25_&hour=23&task=%3DA1&limit=1";
        JSONObject result = get("records" + filter);
        assertEquals(2, result.getInt("total"));
        assertEquals(1, result.getJSONArray("data").length());
        assertEquals(50, result.getJSONObject("summary").getInt("minutes"));
        assertEquals(1, get("records?task=").getInt("total"));
        assertEquals(0, get("records?task=%27%20OR%201%3D1--").getInt("total"));
        StringWriter csv = new StringWriter(), raw = new StringWriter();
        api.export(Uri.parse("/api/export" + filter + "&format=csv"), csv);
        api.export(Uri.parse("/api/export" + filter + "&format=json"), raw);
        assertTrue(csv.toString().startsWith("\uFEFFid,kind,task"));
        assertTrue(csv.toString().contains("\"'=A1\""));
        assertTrue(csv.toString().contains("\"\"%_\"\""));
        assertEquals(2, new JSONArray(raw.toString()).length());
        assertFalse(get("records?hour=24").getBoolean("ok"));
        assertFalse(get("records?from=2025-02-29").getBoolean("ok"));
        assertFalse(get("records?from=2026-02-02&to=2026-01-01").getBoolean("ok"));
    }

    @Test public void streaksAndMetricsUseEndDateButGroupByStartHour() throws Exception {
        add(record("one", "skip", 3, "数学"));
        add(record("two", "abandon", 2, "数学"));
        add(record("past", "done", 25, "").put("end_at", today.minusDays(1) + " 23:59:00"));
        add(record("future", "done", 25, "").put("end_at", today.plusDays(1) + " 12:01:00"));
        JSONObject stats = get("stats?days=7").getJSONObject("data");
        assertEquals(7, stats.getJSONArray("daily").length());
        assertEquals(25, stats.getInt("today_minutes"));
        assertEquals(5, stats.getInt("today_actual_minutes"));
        assertEquals(50, stats.getInt("alltime_minutes"));
        assertEquals(30, stats.getInt("alltime_actual_minutes"));
        assertEquals(2, stats.getInt("current_streak"));
        assertEquals(1, stats.getJSONObject("counts").getInt("abandon"));
        JSONObject group = get("focus_summary?days=1").getJSONObject("data").getJSONArray("rows").getJSONObject(0);
        assertEquals(23, group.getInt("hour"));
        assertEquals(2, group.getInt("count"));
        assertEquals(5, group.getInt("actual_minutes"));
        assertEquals(25, group.getInt("minutes"));
    }

    @Test public void interruptionsDeduplicateAndEnforceDailyDeleteLimit() throws Exception {
        for (int i = 0; i < 4; i++) {
            JSONObject body = json("event_id","event-" + i, "quit_at", today + " 09:00:00");
            api.request("POST", "/api/quit", body);
            api.request("POST", "/api/quit", body.put("reason", "消息"));
            api.request("POST", "/api/quit", body.put("reason", ""));
        }
        assertEquals(4, get("quit_logs?date=" + today).getInt("total"));
        assertEquals(4, get("session_meta?days=1").getJSONObject("data").getJSONArray("items")
                .getJSONObject(0).getInt("quit_count"));
        JSONObject insights = get("insights").getJSONObject("data");
        assertEquals(9, insights.getInt("peak_hour"));
        assertEquals(4, insights.getJSONArray("reasons").getJSONObject(0).getInt("count"));
        assertTrue(api.request("PATCH", "/api/quit_logs/4", json("reason","休息")).getBoolean("ok"));
        for (int i = 1; i <= 4; i++) {
            JSONObject res = api.request("DELETE","/api/quit_logs/" + i, json("reason","重复"));
            if (i < 4) assertTrue(res.getBoolean("ok"));
            else assertEquals(429, res.getInt("status"));
        }
        assertEquals(1, get("quit_logs").getInt("total"));
    }

    @Test public void examRetryResetAndTombstone() throws Exception {
        JSONObject exam = json("name","模拟","revision",0,"operation","a","generation","first",
                "duration",7200000,"used",1500,"alerts",new JSONArray("[10,30,10]"));
        String path = "/api/exams/mock";
        assertTrue(api.request("PUT",path,exam).getBoolean("ok"));
        assertEquals(1, api.request("PUT",path,exam).getJSONObject("data").getInt("revision"));
        assertEquals("[30,10]", get("exams").getJSONArray("data").getJSONObject(0).getJSONArray("alerts").toString());
        exam.put("revision",1).put("operation","b").put("used",0);
        assertTrue(api.request("PUT",path,exam).getBoolean("conflict"));
        assertTrue(api.request("PUT",path,exam.put("generation","reset")).getBoolean("ok"));
        JSONObject remove = json("revision",2,"operation","c");
        assertTrue(api.request("DELETE",path,remove).getJSONObject("data").getBoolean("deleted"));
        assertTrue(api.request("DELETE",path,remove).getBoolean("ok"));
        assertEquals(409, api.request("PUT",path,exam).getInt("status"));
        assertFalse(get("exams").getJSONArray("data").getJSONObject(0).has("name"));
    }
}
