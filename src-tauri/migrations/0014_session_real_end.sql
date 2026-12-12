-- A session's end is its real end: "+15 min" moves it (within its day)
-- instead of adding minutes on the side, and only `extended` remembers it.

ALTER TABLE sessions ADD COLUMN extended INTEGER NOT NULL DEFAULT 0;
UPDATE sessions SET
    extended = 1,
    end_time = CASE
        WHEN CAST(substr(end_time, 1, 2) AS INTEGER) * 60 + CAST(substr(end_time, 4, 2) AS INTEGER) + extra_min >= 1440
        THEN '23:59'
        ELSE strftime('%H:%M', '2000-01-01 ' || end_time, '+' || extra_min || ' minutes')
    END
WHERE extra_min > 0 AND end_time IS NOT NULL;
ALTER TABLE sessions DROP COLUMN extra_min;
