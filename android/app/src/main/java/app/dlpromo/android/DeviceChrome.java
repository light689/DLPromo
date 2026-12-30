package app.dlpromo.android;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

import androidx.activity.ComponentActivity;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;

import java.io.BufferedWriter;
import java.io.IOException;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.function.Consumer;

/** Native confirmations and document picker. No filesystem paths or storage permissions. */
final class DeviceChrome extends WebChromeClient {
    private final ComponentActivity owner;
    private final ActivityResultLauncher<Intent> picker;
    private final ExecutorService io;
    private final LocalDatabase local;
    private AlertDialog confirmation;
    private ValueCallback<Uri[]> upload;
    private Consumer<Object> save;
    private Uri export;
    private volatile OutputStream output;

    DeviceChrome(ComponentActivity owner, ExecutorService io, LocalDatabase local) {
        this.owner = owner;
        this.io = io;
        this.local = local;
        picker = owner.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), this::selected);
    }

    private boolean busy() { return upload != null || save != null || output != null; }

    @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
        if (owner.isFinishing() || owner.isDestroyed()) {
            result.cancel();
            return true;
        }
        confirmation = new AlertDialog.Builder(owner)
                .setTitle(R.string.app_name).setMessage(message)
                .setPositiveButton(android.R.string.ok, (dialog, which) -> result.confirm())
                .setNegativeButton(android.R.string.cancel, (dialog, which) -> result.cancel())
                .setOnCancelListener(dialog -> result.cancel())
                .setOnDismissListener(dialog -> confirmation = null)
                .show();
        return true;
    }

    @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                FileChooserParams params) {
        if (busy() || params.getMode() != FileChooserParams.MODE_OPEN) return false;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[]{"application/json", "text/json", "text/plain", "application/octet-stream"})
                .putExtra(Intent.EXTRA_TITLE, owner.getString(R.string.pick_json));
        upload = callback;
        launch(intent);
        return true;
    }

    void create(String name, String query, Consumer<Object> reply) {
        if (busy() || !name.matches("[^/\\\\\\p{Cntrl}]{1,150}\\.(json|csv|png)") ||
                (query != null && (local == null || !query.startsWith("/api/export?")))) {
            reply.accept("error");
            return;
        }
        String type = name.endsWith(".json") ? "application/json" :
                name.endsWith(".csv") ? "text/csv" : "image/png";
        export = query == null ? null : Uri.parse(query);
        save = reply;
        launch(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_TITLE, name));
    }

    private void launch(Intent intent) {
        try { picker.launch(intent); }
        catch (ActivityNotFoundException | SecurityException failure) {
            if (upload != null) upload.onReceiveValue(null);
            if (save != null) save.accept("error");
            upload = null;
            save = null;
        }
    }

    private void selected(ActivityResult result) {
        Uri uri = result.getData() == null ? null : result.getData().getData();
        boolean success = result.getResultCode() == Activity.RESULT_OK && uri != null &&
                "content".equals(uri.getScheme());
        if (upload != null) {
            upload.onReceiveValue(success ? new Uri[]{uri} : null);
            upload = null;
            return;
        }
        if (save == null) return;
        Consumer<Object> reply = save;
        Uri query = export;
        export = null;
        if (!success) {
            save = null;
            reply.accept("cancel");
            return;
        }
        io.execute(() -> {
            String status;
            try {
                output = owner.getContentResolver().openOutputStream(uri, "wt");
                if (output == null) throw new IOException();
                if (query == null) {
                    status = "ready";
                } else {
                    try (BufferedWriter writer = new BufferedWriter(
                            new OutputStreamWriter(output, StandardCharsets.UTF_8))) {
                        new LocalApi(local.getReadableDatabase()).export(query, writer);
                    }
                    output = null;
                    status = "saved";
                }
            } catch (Exception e) {
                closeStream();
                status = "error";
            }
            String outcome = status;
            owner.runOnUiThread(() -> {
                save = null;
                reply.accept(outcome);
            });
        });
    }

    // Backpressure from each reply keeps photos, backups and remote exports
    // from becoming one large JavaScript-to-native message.
    void write(String encoded, boolean last, Consumer<Object> reply) {
        io.execute(() -> {
            try {
                if (output == null || encoded.length() > 262144) throw new IOException();
                output.write(Base64.decode(encoded, Base64.NO_WRAP));
                if (last) {
                    output.close();
                    output = null;
                }
                reply.accept(last ? "saved" : "ready");
            } catch (Exception e) {
                closeStream();
                reply.accept("error");
            }
        });
    }

    void closeStream() {
        try { if (output != null) output.close(); }
        catch (IOException ignored) { }
        output = null;
    }

    void destroy() {
        if (confirmation != null) confirmation.cancel();
        if (upload != null) upload.onReceiveValue(null);
        upload = null;
        save = null;
        io.execute(this::closeStream);
    }
}
