-- The user's favorites follow their account. Archiving keeps the star.
ALTER TABLE threads ADD COLUMN starred BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX threads_starred_activity ON threads (user_id, last_activity_at DESC, id DESC) WHERE starred;
