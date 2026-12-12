-- A space says what it is for.

ALTER TABLE spaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
