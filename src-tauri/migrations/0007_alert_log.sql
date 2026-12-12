-- How each alert was answered, for "Lately" (and a history later): started,
-- already done, put off, then stopped or finished. Times are local, like alerts.

CREATE TABLE alert_log (
    id        INTEGER PRIMARY KEY,
    alert_id  INTEGER REFERENCES alerts(id) ON DELETE CASCADE,
    message   TEXT    NOT NULL,
    action    TEXT    NOT NULL
              CHECK (action IN ('started','done','snoozed','stopped','finished')),
    at        TEXT    NOT NULL
);
CREATE INDEX idx_alert_log_at ON alert_log(at);
INSERT INTO alert_log (alert_id, message, action, at)
    SELECT id, message, 'done', strftime('%Y-%m-%dT%H:%M:%S', updated_at, 'localtime')
    FROM alerts WHERE state = 'done';
