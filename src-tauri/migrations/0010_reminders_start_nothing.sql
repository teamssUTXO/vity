-- Reminders no longer start anything (sessions do): their answers are
-- "done" or "snoozed", and the bars started from them are gone.

UPDATE alert_log SET action = 'done' WHERE action IN ('started', 'stopped', 'finished');
DELETE FROM settings WHERE key = 'focus_items';
