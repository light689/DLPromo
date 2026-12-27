CREATE TABLE IF NOT EXISTS records (
                    id              INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind            TEXT    NOT NULL CHECK (kind IN ('done','skip','abandon')),
                    task            TEXT    NOT NULL DEFAULT '',
                    planned_minutes INTEGER NOT NULL DEFAULT 0,
                    actual_minutes  INTEGER NOT NULL DEFAULT 0,
                    reason          TEXT    NOT NULL DEFAULT '',
                    start_at        TEXT    NOT NULL,
                    end_at          TEXT    NOT NULL,
                    created_at      TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
                , session_id TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_records_session ON records(session_id);
CREATE INDEX IF NOT EXISTS idx_records_end ON records(end_at);
CREATE TABLE IF NOT EXISTS quit_logs (
                    id          INTEGER PRIMARY KEY AUTOINCREMENT,
                    quit_at     TEXT    NOT NULL,              -- YYYY-MM-DD HH:MM:SS
                    reason      TEXT    NOT NULL DEFAULT '',
                    created_at  TEXT    NOT NULL DEFAULT (datetime('now','localtime'))
                , event_id TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_quit_event ON quit_logs(event_id);
CREATE INDEX IF NOT EXISTS idx_quit_date ON quit_logs(quit_at);
CREATE TABLE IF NOT EXISTS task_goals (
                name TEXT PRIMARY KEY,
                target_pomos INTEGER NOT NULL CHECK(target_pomos BETWEEN 1 AND 10000)
            );
CREATE TABLE IF NOT EXISTS quit_deletes (
                    id          INTEGER PRIMARY KEY AUTOINCREMENT,
                    quit_log_id INTEGER NOT NULL,
                    reason      TEXT    NOT NULL,
                    deleted_at  TEXT    NOT NULL DEFAULT (datetime('now','localtime')),
                    date        TEXT    NOT NULL
                );
CREATE INDEX IF NOT EXISTS idx_quit_deletes_date ON quit_deletes(date);
