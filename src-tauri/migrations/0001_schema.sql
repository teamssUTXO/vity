-- vity's schema, in one file: the app was not released before it, so its
-- development history was folded in. A change to the schema is a new file,
-- 0002_….sql, with its line in MIGRATIONS (db.rs).

CREATE TABLE spaces (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    color       TEXT,
    position    INTEGER NOT NULL DEFAULT 0,
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
, icon TEXT, description TEXT NOT NULL DEFAULT '');

CREATE TABLE pages (
    id              INTEGER PRIMARY KEY,
    space_id        INTEGER REFERENCES spaces(id) ON DELETE SET NULL,
    title           TEXT    NOT NULL DEFAULT '',
    content         TEXT    NOT NULL DEFAULT '',
    status          TEXT,
    tags            TEXT    NOT NULL DEFAULT '[]',
    postit          TEXT,
    source          TEXT    NOT NULL DEFAULT 'user',
    position        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    deleted_at      TEXT
, pin_position INTEGER);

CREATE INDEX idx_pages_space ON pages(space_id);

CREATE TABLE alerts (
    id             INTEGER PRIMARY KEY,
    message        TEXT    NOT NULL,
    fire_at        TEXT    NOT NULL,
    recurrence     TEXT,
    snoozed_until  TEXT,
    page_id        INTEGER REFERENCES pages(id) ON DELETE SET NULL,
    state          TEXT    NOT NULL DEFAULT 'pending'
                   CHECK (state IN ('pending','fired','done','cancelled')),
    source         TEXT    NOT NULL DEFAULT 'user',
    created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
, important INTEGER NOT NULL DEFAULT 0);

CREATE INDEX idx_alerts_due ON alerts(state, fire_at);

CREATE TABLE settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);

CREATE VIRTUAL TABLE pages_fts USING fts5(
    title, content, tags,
    content = 'pages', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER pages_fts_ai AFTER INSERT ON pages BEGIN
    INSERT INTO pages_fts (rowid, title, content, tags)
    VALUES (new.id, new.title, new.content, new.tags);
END;

CREATE TRIGGER pages_fts_ad AFTER DELETE ON pages BEGIN
    INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
    VALUES ('delete', old.id, old.title, old.content, old.tags);
END;

CREATE TRIGGER pages_fts_au AFTER UPDATE OF title, content, tags ON pages BEGIN
    INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
    VALUES ('delete', old.id, old.title, old.content, old.tags);
    INSERT INTO pages_fts (rowid, title, content, tags)
    VALUES (new.id, new.title, new.content, new.tags);
END;

CREATE INDEX idx_pages_updated ON pages(updated_at);

CREATE TABLE alert_log (
    id        INTEGER PRIMARY KEY,
    alert_id  INTEGER REFERENCES alerts(id) ON DELETE CASCADE,
    message   TEXT    NOT NULL,
    action    TEXT    NOT NULL
              CHECK (action IN ('started','done','snoozed','stopped','finished')),
    at        TEXT    NOT NULL
);

CREATE INDEX idx_alert_log_at ON alert_log(at);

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
    call_at       TEXT,
    carried_from  TEXT,
    source        TEXT    NOT NULL DEFAULT 'user',
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')), series_id INTEGER REFERENCES session_series(id) ON DELETE SET NULL, series_day TEXT, extended INTEGER NOT NULL DEFAULT 0,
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

CREATE UNIQUE INDEX idx_sessions_series ON sessions(series_id, series_day) WHERE series_id IS NOT NULL;

-- Default settings.
INSERT INTO settings (key, value) VALUES ('hotkey', 'Alt+Space');
INSERT INTO settings (key, value) VALUES ('autostart', '1');
INSERT INTO settings (key, value) VALUES ('carry_over', '1');
INSERT INTO settings (key, value) VALUES ('locale', 'en');
INSERT INTO settings (key, value) VALUES ('pause_reminder', '10');
