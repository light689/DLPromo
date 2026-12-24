-- Dedicated EXAMS binding. A deleted row keeps only the keys needed to reject
-- delayed offline writes, never the exam name, timing or reminder settings.
CREATE TABLE IF NOT EXISTS exams (
    id          TEXT PRIMARY KEY,
    revision    INTEGER NOT NULL CHECK (revision > 0),
    operation   TEXT NOT NULL,
    generation  TEXT,
    name        TEXT,
    duration    INTEGER,
    used        INTEGER,
    alerts      TEXT,
    CHECK ((name IS NULL AND duration IS NULL AND used IS NULL AND alerts IS NULL AND generation IS NULL)
       OR (name IS NOT NULL AND generation IS NOT NULL AND alerts IS NOT NULL
           AND duration BETWEEN 60000 AND 86400000 AND duration % 60000 = 0
           AND used BETWEEN 0 AND duration))
);
