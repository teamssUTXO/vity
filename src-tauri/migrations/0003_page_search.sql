-- Full-text search over pages, kept in sync by triggers.

CREATE VIRTUAL TABLE pages_fts USING fts5(
    title, content, tags,
    content = 'pages', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER pages_fts_ai AFTER INSERT ON pages BEGIN
    INSERT INTO pages_fts (rowid, title, content, tags)
    VALUES (new.id, new.title, new.content, new.tags);
END;
CREATE TRIGGER pages_fts_ad AFTER DELETE ON pages BEGIN
    INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
    VALUES ('delete', old.id, old.title, old.content, old.tags);
END;
CREATE TRIGGER pages_fts_au AFTER UPDATE OF title, content, tags ON pages BEGIN
    INSERT INTO pages_fts (pages_fts, rowid, title, content, tags)
    VALUES ('delete', old.id, old.title, old.content, old.tags);
    INSERT INTO pages_fts (rowid, title, content, tags)
    VALUES (new.id, new.title, new.content, new.tags);
END;
INSERT INTO pages_fts (pages_fts) VALUES ('rebuild');
CREATE INDEX idx_pages_updated ON pages(updated_at);
