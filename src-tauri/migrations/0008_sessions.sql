-- Sessions: time set aside on a day (at set times or not), with the notes
-- to move forward. Runs hold the time actually worked (a break is the gap
-- between two runs). Alerts stay as reminders, full screen when important.

CREATE TABLE sessions (
    id            INTEGER PRIMARY KEY,
    title         TEXT    NOT NULL,
    day           TEXT    NOT NULL,
    start_time    TEXT,
    end_time      TEXT,
    color         TEXT,
    alert_start   INTEGER NOT NULL DEFAULT 0,
    alert_end     INTEGER NOT NULL DEFAULT 0,
    state         TEXT    NOT NULL DEFAULT 'planned'
                  CHECK (state IN ('planned','running','paused','done','stopped','skipped','missed')),
    extra_min     INTEGER NOT NULL DEFAULT 0,
    call_at       TEXT,
    carried_from  TEXT,
    source        TEXT    NOT NULL DEFAULT 'user',
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    CHECK ((start_time IS NULL) = (end_time IS NULL)),
    CHECK (end_time IS NULL OR end_time > start_time)
);
CREATE INDEX idx_sessions_day ON sessions(day, start_time);
CREATE INDEX idx_sessions_call ON sessions(call_at) WHERE call_at IS NOT NULL;
CREATE INDEX idx_sessions_state ON sessions(state);

CREATE TABLE session_pages (
    session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    page_id     INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (session_id, page_id)
);
CREATE INDEX idx_session_pages_page ON session_pages(page_id);

CREATE TABLE session_runs (
    id          INTEGER PRIMARY KEY,
    session_id  INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    started_at  TEXT    NOT NULL,
    ended_at    TEXT
);
CREATE INDEX idx_session_runs_session ON session_runs(session_id);

ALTER TABLE alerts ADD COLUMN important INTEGER NOT NULL DEFAULT 0;
INSERT OR IGNORE INTO settings (key, value) VALUES ('pause_reminder', '10');
