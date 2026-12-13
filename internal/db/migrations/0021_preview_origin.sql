-- Keep attribution with the excerpt, including when a deletion replaces
-- the preview without changing last_activity_at. Unknown is neutral.
ALTER TABLE threads ADD COLUMN preview_origin text NOT NULL DEFAULT '';
