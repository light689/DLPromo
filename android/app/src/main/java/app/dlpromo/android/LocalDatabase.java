package app.dlpromo.android;

import android.content.Context;
import android.content.res.AssetManager;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/** Private, on-device storage. Only the two data schemas are bundled, never user data or auth. */
final class LocalDatabase extends SQLiteOpenHelper {
    private final AssetManager assets;

    LocalDatabase(Context context, String name) {
        super(context, name, null, 1);
        assets = context.getAssets();
    }

    @Override public void onCreate(SQLiteDatabase db) {
        apply(db, "db/0001_schema.sql");
        apply(db, "exams/0001_exams.sql");
    }

    private void apply(SQLiteDatabase db, String file) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                assets.open("internal/migrations/" + file), StandardCharsets.UTF_8))) {
            // These migrations contain single statements terminated with a semicolon.
            StringBuilder sql = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sql.append(line.replaceFirst("--.*$", "")).append('\n');
                if (line.trim().endsWith(";")) {
                    db.execSQL(sql.toString());
                    sql.setLength(0);
                }
            }
            if (!sql.toString().trim().isEmpty()) throw new IllegalStateException("Incomplete migration");
        } catch (IOException e) {
            throw new IllegalStateException("Missing data schema", e);
        }
    }

    @Override public void onUpgrade(SQLiteDatabase db, int from, int to) {
        throw new IllegalStateException("No migration from " + from + " to " + to);
    }
}
