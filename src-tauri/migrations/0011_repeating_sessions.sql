-- Repeating sessions: a series holds what its sessions copy and the
-- weekdays they come back on (bit 0 is Monday). Its sessions are made ahead of
-- time, each for one day of the series (`series_day`), up to `filled_to`.

CREATE TABLE session_series (
    id           INTEGER PRIMARY KEY,
    title        TEXT    NOT NULL,
    start_time   TEXT,
    end_time     TEXT,
    color        TEXT,
    alert_start  INTEGER NOT NULL DEFAULT 0,
    alert_end    INTEGER NOT NULL DEFAULT 0,
    weekdays     INTEGER NOT NULL CHECK (weekdays BETWEEN 1 AND 127),
    first_day    TEXT    NOT NULL,
    last_day     TEXT,
    filled_to    TEXT    NOT NULL,
    source       TEXT    NOT NULL DEFAULT 'user',
    created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK ((start_time IS NULL) = (end_time IS NULL)),
    CHECK (last_day IS NULL OR last_day >= first_day)
);

CREATE TABLE series_pages (
    series_id  INTEGER NOT NULL REFERENCES session_series(id) ON DELETE CASCADE,
    page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    position   INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (series_id, page_id)
);

ALTER TABLE sessions ADD COLUMN series_id INTEGER REFERENCES session_series(id) ON DELETE SET NULL;
ALTER TABLE sessions ADD COLUMN series_day TEXT;
CREATE UNIQUE INDEX idx_sessions_series ON sessions(series_id, series_day) WHERE series_id IS NOT NULL;
