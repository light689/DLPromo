package app.dlpromo.android;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Only APK assets run in the WebView, including the sign-in form. Each
 * configured HTTPS origin has its own cookies, offline queues and settings.
 * The local origin has no network pass-through at all.
 */
final class AppSite extends WebViewClient {
    static final String LOCAL = "https://appassets.androidplatform.net";
    private static final Pattern RESOURCE = Pattern.compile("/(?:static|android)/[a-zA-Z0-9_-]+\\.[a-z0-9]+");
    private static final Pattern API = Pattern.compile(
            "/api/(?:health|tasks|focus_summary|stats|insights|session_meta|quit|export|" +
                    "(?:records|quit_logs)(?:/[0-9]+)?|exams(?:/[A-Za-z0-9_-]{1,128})?)");
    private static final String POLICY = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
            "img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; " +
            "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'";

    final String origin;
    final boolean local;
    private final AssetManager assets;
    private final Runnable crashed;

    AppSite(AssetManager assets, String origin, Runnable crashed) {
        this.assets = assets;
        this.origin = origin;
        this.local = origin.equals(LOCAL);
        this.crashed = crashed;
    }

    static String validateOrigin(String value) {
        URI uri = URI.create(value);
        if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getRawUserInfo() != null ||
                uri.getRawQuery() != null || uri.getRawFragment() != null ||
                !(uri.getRawPath().isEmpty() || "/".equals(uri.getRawPath())) ||
                uri.getPort() == 0 || uri.getPort() > 65535) {
            throw new IllegalArgumentException();
        }
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        if (host.endsWith(".") || host.equals("androidplatform.net") || host.endsWith(".androidplatform.net"))
            throw new IllegalArgumentException();
        return "https://" + host + (uri.getPort() < 0 || uri.getPort() == 443 ? "" : ":" + uri.getPort());
    }

    boolean sameOrigin(Uri uri) {
        return uri != null && origin.equals(uri.getScheme() + "://" + uri.getEncodedAuthority());
    }

    private boolean document(String path) {
        return "/".equals(path) || (!local && ("/login".equals(path) || "/setup".equals(path)));
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        return !request.isForMainFrame() || !sameOrigin(url) || !document(url.getEncodedPath()) ||
                !"GET".equals(request.getMethod());
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!sameOrigin(uri)) return missing();
        String path = uri.getEncodedPath();
        String method = request.getMethod();
        if (path == null) return missing();
        try {
            if (request.isForMainFrame()) {
                if (!method.equals("GET") || !document(path)) return missing();
                return response("text/html", path.equals("/") ? assets.open("index.html") : login(path.equals("/setup")));
            }
            if (method.equals("GET") && RESOURCE.matcher(path).matches()) {
                String mime = switch (path.substring(path.lastIndexOf('.') + 1)) {
                    case "js" -> "application/javascript";
                    case "css" -> "text/css";
                    case "woff2" -> "font/woff2";
                    case "png" -> "image/png";
                    case "svg" -> "image/svg+xml";
                    case "webmanifest" -> "application/manifest+json";
                    default -> null;
                };
                if (mime != null) return response(mime, assets.open(path.substring(1)));
            }
            // Let Chromium handle HTTPS, credential cookies, Origin validation
            // and redirects. Never load remote documents, frames, or scripts.
            if (!local && isDataRequest(request)) {
                if (API.matcher(path).matches() && method.matches("GET|POST|PUT|PATCH|DELETE")) return null;
                if (method.equals("POST") && path.matches("/(login|logout|setup)")) return null;
            }
        } catch (IOException ignored) { }
        return missing();
    }

    private static boolean isDataRequest(WebResourceRequest request) {
        for (Map.Entry<String, String> h : request.getRequestHeaders().entrySet())
            if (h.getKey().equalsIgnoreCase("Sec-Fetch-Dest")) return h.getValue().equals("empty");
        return true;
    }

    private InputStream login(boolean setup) throws IOException {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                assets.open("internal/login.html"), StandardCharsets.UTF_8))) {
            String html = reader.lines().collect(Collectors.joining("\n"))
                    .replace("TITLE", setup ? "设置用户名和密码" : "登录")
                    .replace("MESSAGE", "")
                    .replace("MODE", setup ? "new" : "current")
                    .replace("EXTRA", setup ? "<label>一次性激活码<input required name=\"code\" autocomplete=\"off\"></label>" : "")
                    .replace("LINK", setup ? "<a href=\"/login\">返回登录</a>" : "<a href=\"/setup\">首次使用，设置用户名和密码</a>")
                    .replace("data:image/png;base64,DAY_ART", "/static/valley.png")
                    .replace("data:image/png;base64,NIGHT_ART", "/static/valley-night.png")
                    .replace("data:image/svg+xml;base64,BRAND_MARK", "/static/mark.svg")
                    .replace("</h1>", "</h1><small id=\"instance\" dir=\"ltr\" style=\"overflow-wrap:anywhere\"></small>")
                    .replace("</form>", "<a href=\"#local\" id=\"local\">返回本机工作台</a></form>")
                    .replace("</body>", "<script src=\"/android/host.js\"></script><script src=\"/android/login.js\"></script></body>");
            return new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8));
        }
    }

    private static WebResourceResponse response(String mime, InputStream stream) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", POLICY);
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "same-origin");
        return new WebResourceResponse(mime, mime.startsWith("font/") || mime.equals("image/png")
                ? null : "UTF-8", 200, "OK", headers, stream);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                null, new ByteArrayInputStream(new byte[0]));
    }

    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        crashed.run();
        return true;
    }
}
