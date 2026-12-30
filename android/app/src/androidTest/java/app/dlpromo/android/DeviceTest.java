package app.dlpromo.android;

import static org.junit.Assert.*;
import static app.dlpromo.android.LocalApi.json;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import androidx.test.core.app.ApplicationProvider;
import androidx.test.ext.junit.runners.AndroidJUnit4;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Map;
import java.util.stream.Collectors;

@RunWith(AndroidJUnit4.class)
public class DeviceTest {
    private WebResourceRequest request(String url, String method, String dest) {
        return new WebResourceRequest() {
            public Uri getUrl() { return Uri.parse(url); }
            public boolean isForMainFrame() { return "document".equals(dest); }
            public boolean isRedirect() { return false; }
            public boolean hasGesture() { return false; }
            public String getMethod() { return method; }
            public Map<String, String> getRequestHeaders() {
                return Collections.singletonMap("Sec-Fetch-Dest", dest);
            }
        };
    }

    @Test public void clientRunsOnlyPackagedDocuments() throws Exception {
        String origin = "https://example.org";
        AppSite cloud = new AppSite(ApplicationProvider.getApplicationContext().getAssets(), origin, () -> {});
        AppSite local = new AppSite(ApplicationProvider.getApplicationContext().getAssets(), AppSite.LOCAL, () -> {});
        assertNotNull(local.shouldInterceptRequest(null, request(AppSite.LOCAL + "/api/records", "GET", "empty")));
        assertNull(cloud.shouldInterceptRequest(null, request(origin + "/api/records", "POST", "empty")));
        assertNull(cloud.shouldInterceptRequest(null, request(origin + "/login", "POST", "empty")));
        for (String path : new String[]{"/api/records", "/internal/login.html", "/static/../internal/login.html", "/elsewhere"}) {
            assertEquals(404, cloud.shouldInterceptRequest(null, request(origin + path, "GET", "script")).getStatusCode());
            assertTrue(cloud.shouldOverrideUrlLoading(null, request(origin + path, "GET", "document")));
        }
        assertTrue(cloud.shouldOverrideUrlLoading(null, request("https://example.org.test/", "GET", "document")));
        assertTrue(cloud.shouldOverrideUrlLoading(null, request("file:///index.html", "GET", "document")));
        for (String path : new String[]{"/", "/login", "/setup"}) {
            WebResourceResponse res = cloud.shouldInterceptRequest(null, request(origin + path, "GET", "document"));
            assertEquals(200, res.getStatusCode());
            assertTrue(res.getResponseHeaders().get("Content-Security-Policy").contains("frame-ancestors 'none'"));
            try (BufferedReader in = new BufferedReader(new InputStreamReader(res.getData(), StandardCharsets.UTF_8))) {
                String html = in.lines().collect(Collectors.joining("\n"));
                assertTrue(html.contains("/android/host.js"));
                if (path.equals("/")) assertTrue(html.contains("/android/device.js"));
                else {
                    assertTrue(html.contains("/android/login.js"));
                    assertTrue(html.contains("/static/valley.png"));
                    assertEquals(path.equals("/setup"), html.contains("name=\"code\""));
                }
            }
        }
    }

    @Test public void cloudOriginIsExactAndHttpsOnly() {
        String origin = AppSite.validateOrigin("https://example.org:8443/");
        assertEquals("https://example.org:8443", origin);
        AppSite site = new AppSite(ApplicationProvider.getApplicationContext().getAssets(), origin, () -> {});
        assertTrue(site.sameOrigin(Uri.parse(origin + "/api/tasks")));
        assertFalse(site.sameOrigin(Uri.parse("https://example.org/")));
        assertFalse(site.sameOrigin(Uri.parse("https://example.org.test:8443/")));
        for (String invalid : new String[]{"http://example.org","https://user@example.org","https://example.org/path",
                AppSite.LOCAL, "file:///test", "https://example.org?a", "https://example.org#frag"}) {
            try { AppSite.validateOrigin(invalid); fail(invalid); }
            catch (IllegalArgumentException expected) { }
        }
    }

    private JSONObject plan(String mode) throws Exception {
        return json("id","session", "mode",mode, "running",true, "sound",true, "start",1000, "end",16000,
                "work",3, "rest",1, "rounds",4, "reminder",1);
    }

    @Test public void nextBoundarySkipsMissedIntervalsAndStopsAtFinalWork() throws Exception {
        TimerPlan p = new TimerPlan(plan("interval"));
        assertEquals(4000, p.next(1000));
        assertEquals(5000, p.next(4000));
        assertEquals("休息 · 1 / 4", p.label(4000));
        assertEquals(12000, p.next(11500));
        assertEquals("专注 · 4 / 4", p.label(13000));
        assertEquals(0, p.next(16000));
        assertEquals("间歇结束", p.event(18000)[0]);
        assertEquals(0, new TimerPlan(plan("interval").put("running",false)).next(12000));
    }

    @Test public void appBlockingStopsAtRestPauseOrDeadline() throws Exception {
        TimerPlan interval = new TimerPlan(plan("interval"));
        assertFalse(interval.blockApps(900));
        assertTrue(interval.blockApps(3999));
        assertTrue(interval.focusSession(4000));
        assertFalse(interval.blockApps(4000));
        assertTrue(interval.blockApps(5000));
        assertFalse(interval.blockApps(12000));
        assertTrue(interval.blockApps(15999));
        assertFalse(interval.focusSession(16000));
        for (String mode : new String[]{"focus", "countdown"}) {
            assertTrue(new TimerPlan(plan(mode)).blockApps(1000));
            assertFalse(new TimerPlan(plan(mode)).blockApps(16000));
            assertFalse(new TimerPlan(plan(mode).put("running", false)).blockApps(1000));
            assertFalse(new TimerPlan(plan(mode).put("end", Long.MAX_VALUE)).blockApps(1000));
        }
        assertTrue(new TimerPlan(plan("countup").put("end", 0)).blockApps(999999));
        assertFalse(new TimerPlan(plan("short")).blockApps(1000));
        assertFalse(new TimerPlan(plan("long")).blockApps(1000));
    }

    @Test public void countupAndCountdownUseAbsoluteTime() throws Exception {
        TimerPlan p = new TimerPlan(plan("countup").put("end",0));
        assertEquals(61000, p.next(1000));
        assertEquals(181000, p.next(121000));
        assertEquals("已计时 2 分钟", p.event(125000)[1]);
        assertEquals(0, new TimerPlan(plan("countup").put("end",0).put("reminder",0)).next(1000));
        TimerPlan down = new TimerPlan(plan("countdown"));
        assertEquals(16000, down.next(12003));
        assertTrue(down.finished(16000));
    }
}
