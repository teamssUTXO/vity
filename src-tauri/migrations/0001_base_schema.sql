-- Base schema. Timestamps are ISO-8601 UTC strings; task dates are local `YYYY-MM-DD`.

CREATE TABLE spaces (
    id          INTEGER PRIMARY KEY,
    name        TEXT    NOT NULL,
    color       TEXT,
    position    INTEGER NOT NULL DEFAULT 0,
    archived    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE pages (
    id              INTEGER PRIMARY KEY,
    space_id        INTEGER REFERENCES spaces(id) ON DELETE SET NULL,
    kind            TEXT    NOT NULL DEFAULT 'note' CHECK (kind IN ('note','card')),
    title           TEXT    NOT NULL DEFAULT '',
    content         TEXT    NOT NULL DEFAULT '',
    status          TEXT,
    next_step       TEXT,
    next_step_date  TEXT,
    tags            TEXT    NOT NULL DEFAULT '[]',
    postit          TEXT,
    source          TEXT    NOT NULL DEFAULT 'user',
    position        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at      TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    deleted_at      TEXT
);
CREATE INDEX idx_pages_space ON pages(space_id);

CREATE TABLE tasks (
    id            INTEGER PRIMARY KEY,
    title         TEXT    NOT NULL,
    date          TEXT    NOT NULL,
    done          INTEGER NOT NULL DEFAULT 0,
    done_at       TEXT,
    page_id       INTEGER REFERENCES pages(id) ON DELETE SET NULL,
    carried_from  TEXT,
    position      INTEGER NOT NULL DEFAULT 0,
    source        TEXT    NOT NULL DEFAULT 'user',
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_tasks_date ON tasks(date);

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
);
CREATE INDEX idx_alerts_due ON alerts(state, fire_at);

CREATE TABLE settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES
    ('hotkey', 'Alt+Space'),
    ('autostart', '1'),
    ('carry_over_tasks', '1');
