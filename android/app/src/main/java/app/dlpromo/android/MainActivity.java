package app.dlpromo.android;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** One WebView, one trusted document origin and one active timer per task. */
public final class MainActivity extends ComponentActivity {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private SharedPreferences profiles;
    private AppSite site;
    private WebView web;
    private FrameLayout container;
    private WindowInsetsControllerCompat bars;
    private boolean fullscreen;
    private boolean ready;
    private LocalDatabase local;
    private TimerAlerts alerts;
    private FocusGuard guard;
    private DeviceChrome chrome;
    private ActivityResultLauncher<String> permission;
    private ActivityResultLauncher<Intent> focusPermission;
    private boolean requestingOverlay;
    private Consumer<Object> permissionReply;
    private String controlId;
    private boolean pauseRequested;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        profiles = getSharedPreferences("profiles", MODE_PRIVATE);
        String origin = profiles.getString("active", AppSite.LOCAL);
        site = new AppSite(getAssets(), origin, this::rendererGone);
        if (site.local) local = new LocalDatabase(getApplicationContext(), "dlpromo.db");
        alerts = new TimerAlerts(this);
        guard = FocusGuard.get(this);
        guard.listen(this::guardStatus);
        guard.recover(false);
        focusPermission = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
            if (!ready || isFinishing()) return;
            if (FocusApps.ready(this)) guard.enable();
            else if (requestingOverlay && Settings.canDrawOverlays(this)) offerGuard();
            else guard.fail("授权未完成，专注遮罩已关闭。可在偏好设置中重新开启。");
        });
        permission = registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
            if (permissionReply != null) permissionReply.accept(granted);
            permissionReply = null;
        });
        chrome = new DeviceChrome(this, io, local);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        container = new FrameLayout(this);
        container.setBackgroundColor(getColor(R.color.paper));
        setContentView(container);
        bars = WindowCompat.getInsetsController(getWindow(), container);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        ViewCompat.setOnApplyWindowInsetsListener(container, (view, insets) -> {
            int types = WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime();
            if (!fullscreen) types |= WindowInsetsCompat.Type.systemBars();
            androidx.core.graphics.Insets pad = insets.getInsets(types);
            view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { back(); }
        });
        takeControl(getIntent());
        load();
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void load() {
        if (WebView.getCurrentWebViewPackage() == null) {
            problem(R.string.need_webview);
            return;
        }
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.paper));
        web.setSaveEnabled(false);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);
        web.setWebViewClient(site);
        web.setWebChromeClient(chrome);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "DLPromoHost", Collections.singleton(site.origin),
                    (view, message, origin, main, proxy) -> {
                        if (main && view == web && site.sameOrigin(origin)) receive(message.getData(), proxy);
                    });
        } else {
            problem(R.string.need_webview);
            return;
        }
        container.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(site.origin + (site.local || profiles.getBoolean("connected", false) ? "/" : "/login"));
    }

    private void problem(int message) {
        if (isDestroyed() || isFinishing()) return;
        new AlertDialog.Builder(this).setTitle(R.string.app_name).setMessage(message)
                .setPositiveButton(R.string.retry, (dialog, which) -> recreate())
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish()).show();
    }

    private void rendererGone() {
        guard.timer(null);
        disposeWeb();
        problem(R.string.page_failed);
    }

    private void disposeWeb() {
        if (web == null) return;
        ready = false;
        container.removeView(web);
        web.destroy();
        web = null;
    }

    private Consumer<Object> replyTo(JavaScriptReplyProxy proxy, int id) {
        return value -> runOnUiThread(() -> {
            if (id == 0 || isFinishing() || isDestroyed() || web == null) return;
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                try { proxy.postMessage(LocalApi.json("id", id, "value", value).toString()); }
                catch (JSONException | IllegalStateException ignored) { /* Page closed. */ }
            }
        });
    }

    private void receive(String raw, JavaScriptReplyProxy proxy) {
        if (raw == null || raw.length() > 300000) return;
        Consumer<Object> reply = null;
        try {
            JSONObject request = new JSONObject(raw);
            reply = replyTo(proxy, request.optInt("id"));
            String action = request.getString("action");
            if (action.equals("profile")) {
                changeProfile(request.optString("origin"));
                return;
            }
            if (action.equals("connected") && !site.local) {
                profiles.edit().putBoolean("connected", true).putString("last", site.origin).apply();
                CookieManager.getInstance().flush();
                reply.accept(true);
                return;
            }
            if (web.getUrl() == null || !"/".equals(Uri.parse(web.getUrl()).getPath())) return;
            switch (action) {
                case "ready" -> {
                    ready = true;
                    web.clearHistory();
                    reply.accept(profiles.getString("last", ""));
                    sendControl();
                }
                case "api" -> query(request, reply);
                case "state" -> update(request);
                case "permissions" -> reply.accept(LocalApi.json("notify", alerts.enabled(),
                        "exact", alerts.exact(), "guard", guard.status()));
                case "guard" -> changeGuard(request.getBoolean("enabled"));
                case "recover" -> recoverLegacy();
                case "clearGuard" -> guard.timer(null);
                case "request" -> requestNotifications(reply);
                case "settings" -> openSettings(request.optBoolean("exact"));
                case "event" -> alerts.event(request.getString("title"), request.getString("body"),
                        request.optBoolean("sound"));
                case "create" -> chrome.create(request.getString("name"),
                        request.has("query") ? request.getString("query") : null, reply);
                case "chunk" -> chrome.write(request.getString("data"), request.optBoolean("last"), reply);
                case "abort" -> io.execute(chrome::closeStream);
                case "incompatible" -> problem(R.string.need_webview);
                default -> reply.accept(false);
            }
        } catch (JSONException | IllegalArgumentException e) {
            if (reply != null) reply.accept(false);
        }
    }

    private void query(JSONObject request, Consumer<Object> reply) throws JSONException {
        if (local == null) { reply.accept(false); return; }
        String path = request.getString("path"), method = request.getString("method");
        JSONObject body = request.optJSONObject("body");
        io.execute(() -> {
            try {
                reply.accept(new LocalApi(local.getWritableDatabase())
                        .request(method, path, body == null ? new JSONObject() : body));
            } catch (Exception e) {
                // Keep the existing offline queue intact on disk/write errors.
                try { reply.accept(LocalApi.json("ok", false, "retryable", true, "error", "无法读写本机数据库")); }
                catch (JSONException ignored) { reply.accept(false); }
            }
        });
    }

    private void update(JSONObject state) throws JSONException {
        int color = Color.parseColor(state.getString("color"));
        boolean light = Color.luminance(color) > 0.35f;
        container.setBackgroundColor(color);
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
        if (fullscreen != state.optBoolean("fullscreen")) {
            fullscreen = !fullscreen;
            if (fullscreen) bars.hide(WindowInsetsCompat.Type.systemBars());
            else bars.show(WindowInsetsCompat.Type.systemBars());
            ViewCompat.requestApplyInsets(container);
        }
        web.setKeepScreenOn(state.optBoolean("awake"));
        guard.timer(state.optJSONObject("focus"));
        JSONObject timer = state.optJSONObject("timer");
        alerts.update(timer == null ? null : timer.toString());
    }

    private void guardStatus(JSONObject status) {
        if (ready && web != null && !isDestroyed() && !isFinishing()) {
            web.evaluateJavascript("window.dlAndroid?.guardStatus?.(" + status + ")", null);
        }
    }

    private void changeGuard(boolean enabled) {
        if (!enabled) {
            guard.disable();
        } else if (ready && hasWindowFocus() && !isFinishing()) {
            offerGuard();
        } else {
            guardStatus(guard.status());
        }
    }

    private void offerGuard() {
        boolean overlay = !Settings.canDrawOverlays(this);
        boolean missing = overlay || !FocusApps.usageAllowed(this);
        int label = overlay ? R.string.focus_overlay_allow : missing ? R.string.focus_usage_allow : R.string.focus_allow;
        String text = getString(R.string.focus_explain);
        if (missing) text += "\n\n" + getString(overlay ? R.string.focus_overlay_step : R.string.focus_usage_step);
        new AlertDialog.Builder(this).setTitle(R.string.focus_confirm).setMessage(text)
                .setPositiveButton(label, (dialog, which) -> {
                    if (missing) requestFocusPermission(overlay);
                    else guard.enable();
                })
                .setNegativeButton(android.R.string.cancel, null)
                .setOnDismissListener(dialog -> guardStatus(guard.status())).show();
    }

    private void requestFocusPermission(boolean overlay) {
        requestingOverlay = overlay;
        String action = overlay ? Settings.ACTION_MANAGE_OVERLAY_PERMISSION : Settings.ACTION_USAGE_ACCESS_SETTINGS;
        Intent intent = new Intent(action);
        if (overlay || Build.VERSION.SDK_INT >= 29) intent.setData(Uri.parse("package:" + getPackageName()));
        try { focusPermission.launch(intent); }
        catch (ActivityNotFoundException | SecurityException unavailable) {
            try { focusPermission.launch(new Intent(action)); }
            catch (ActivityNotFoundException | SecurityException unsupported) {
                guard.fail("无法打开权限设置，请在系统的特殊应用权限中授权后重试。");
            }
        }
    }

    private void recoverLegacy() {
        if (ready && hasWindowFocus() && !isFinishing() && guard.status().optBoolean("retry")) {
            new AlertDialog.Builder(this).setTitle(R.string.focus_legacy_title).setMessage(R.string.focus_legacy_body)
                    .setPositiveButton(R.string.focus_legacy_restore, (dialog, which) -> guard.recover(true))
                    .setNegativeButton(android.R.string.cancel, null)
                    .setOnDismissListener(dialog -> guardStatus(guard.status())).show();
        } else guardStatus(guard.status());
    }

    private void requestNotifications(Consumer<Object> reply) {
        if (alerts.enabled() || Build.VERSION.SDK_INT < 33 || permissionReply != null) {
            reply.accept(alerts.enabled());
        } else {
            permissionReply = reply;
            permission.launch(Manifest.permission.POST_NOTIFICATIONS);
        }
    }

    private void openSettings(boolean exact) {
        Uri pkg = Uri.parse("package:" + getPackageName());
        Intent intent = exact && Build.VERSION.SDK_INT >= 31
                ? new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg)
                : new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
        try { startActivity(intent); }
        catch (ActivityNotFoundException e) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg));
        }
    }

    private void changeProfile(String value) {
        // A server cannot tell the app to connect to another server.
        String origin = site.local ? AppSite.validateOrigin(value) : AppSite.LOCAL;
        if (!site.local) CookieManager.getInstance().flush();
        guard.timer(null);
        alerts.clear();
        profiles.edit().putString("active", origin).putBoolean("connected", false).apply();
        recreate();
    }

    private void back() {
        if (web == null) { finish(); return; }
        web.evaluateJavascript("window.dlAndroid?.back?.() || 'leave'", handled -> {
            if (web == null || "\"handled\"".equals(handled)) return;
            if ("\"finish\"".equals(handled)) finishAndRemoveTask();
            else if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeControl(intent);
        sendControl();
    }

    private void takeControl(Intent intent) {
        if (TimerAlerts.CONTROL.equals(intent.getAction())) {
            controlId = intent.getStringExtra("id");
            pauseRequested = intent.getBooleanExtra("pause", true);
            intent.setAction(null);
        }
    }

    private void sendControl() {
        if (!ready || web == null || controlId == null) return;
        if (controlId.matches("[a-zA-Z0-9_-]{1,128}")) {
            web.evaluateJavascript("window.dlAndroid.control(" + JSONObject.quote(controlId) + "," +
                    pauseRequested + ")", null);
        }
        controlId = null;
    }

    @Override protected void onStart() {
        super.onStart();
        TimerAlerts.foreground = true;
    }

    @Override protected void onResume() {
        super.onResume();
        guard.foreground(true);
        if (web != null) {
            web.onResume();
            if (ready) web.evaluateJavascript("window.dlAndroid?.resume?.()", null);
        }
    }

    @Override protected void onPause() {
        guard.foreground(false);
        super.onPause();
    }

    @Override protected void onStop() {
        TimerAlerts.foreground = false;
        if (web != null) {
            if (ready) web.evaluateJavascript("window.dlAndroid?.hide?.()", null);
            web.onPause();
        }
        super.onStop();
    }

    @Override protected void onDestroy() {
        guard.listen(null);
        guard.timer(null);
        chrome.destroy();
        disposeWeb();
        if (local != null) io.execute(local::close);
        io.shutdown();
        super.onDestroy();
    }
}
