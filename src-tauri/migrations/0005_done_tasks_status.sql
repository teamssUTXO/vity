-- A task is done when its page has the "done" status: align the two.

UPDATE pages SET status = 'done'
 WHERE id IN (SELECT page_id FROM tasks WHERE done = 1 AND page_id IS NOT NULL);
UPDATE tasks SET done = 1, done_at = COALESCE(done_at, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
 WHERE done = 0 AND page_id IN (SELECT id FROM pages WHERE status = 'done');
