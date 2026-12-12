-- A note is planned by a session, not by a date of its own: each dated
-- note becomes a session for that day (done if the note was), carried like it
-- was. Spaces get a colour, which their sessions take.

CREATE TEMP TABLE dated AS
    SELECT id, CASE WHEN trim(title) = '' THEN 'Untitled' ELSE trim(title) END AS title, next_step_date AS day,
           CASE WHEN status = 'done' THEN 'done' ELSE 'planned' END AS state, carried_from, created_at, updated_at
    FROM pages WHERE next_step_date IS NOT NULL AND deleted_at IS NULL;
INSERT INTO sessions (id, title, day, state, carried_from, created_at, updated_at)
    SELECT (SELECT COALESCE(MAX(id), 0) FROM sessions) + ROW_NUMBER() OVER (ORDER BY id),
           title, day, state, carried_from, created_at, updated_at
    FROM dated;
INSERT INTO session_pages (session_id, page_id)
    SELECT (SELECT COALESCE(MAX(id), 0) FROM sessions) - (SELECT COUNT(*) FROM dated)
           + ROW_NUMBER() OVER (ORDER BY id), id
    FROM dated;
DROP TABLE dated;
ALTER TABLE pages DROP COLUMN next_step_date;
ALTER TABLE pages DROP COLUMN carried_from;
UPDATE spaces SET color = (
    SELECT CASE COUNT(*) % 8 WHEN 0 THEN 'indigo' WHEN 1 THEN 'sky' WHEN 2 THEN 'teal' WHEN 3 THEN 'green'
           WHEN 4 THEN 'amber' WHEN 5 THEN 'orange' WHEN 6 THEN 'rose' ELSE 'violet' END
    FROM spaces o WHERE o.id < spaces.id)
 WHERE color IS NULL;
