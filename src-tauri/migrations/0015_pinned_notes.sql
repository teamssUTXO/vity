-- A note can be pinned to the sidebar, where pinned notes keep the order they were pinned in.

ALTER TABLE pages ADD COLUMN pin_position INTEGER;
