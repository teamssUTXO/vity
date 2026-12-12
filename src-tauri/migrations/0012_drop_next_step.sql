-- A note's next step is its next session now: the field goes. Spaces
-- get an icon of their own.

ALTER TABLE pages DROP COLUMN next_step;
ALTER TABLE spaces ADD COLUMN icon TEXT;
