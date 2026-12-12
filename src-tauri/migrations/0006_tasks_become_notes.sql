-- No more tasks: something planned on a day is a note with a date (its
-- next-step date). Each task becomes its note, dated, done and carried like it was.

ALTER TABLE pages ADD COLUMN carried_from TEXT;
INSERT INTO pages (title, source, next_step_date, status, created_at, updated_at)
    SELECT title, 'task', date, CASE WHEN done = 1 THEN 'done' END, created_at, updated_at
    FROM tasks WHERE page_id IS NULL;
UPDATE pages SET
    next_step_date = (SELECT t.date FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1),
    carried_from = (SELECT t.carried_from FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1),
    status = CASE
        WHEN (SELECT t.done FROM tasks t WHERE t.page_id = pages.id ORDER BY t.id LIMIT 1) = 1 THEN 'done'
        ELSE status END
    WHERE id IN (SELECT page_id FROM tasks WHERE page_id IS NOT NULL);
DROP TABLE tasks;
UPDATE settings SET key = 'carry_over' WHERE key = 'carry_over_tasks';
