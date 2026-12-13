-- A bookmark is a reference to the original message. It never copies a
-- message body or keeps an attachment alive after deletion.
ALTER TABLE messages ADD COLUMN saved_at timestamptz;
CREATE INDEX messages_saved_order ON messages (user_id, saved_at DESC, id DESC)
    WHERE saved_at IS NOT NULL AND deleted_at IS NULL;
