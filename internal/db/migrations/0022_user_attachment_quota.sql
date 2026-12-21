-- Per-account attachment quota override. NULL inherits the server's
-- FINALECHAT_ATTACHMENT_QUOTA_BYTES default; 0 removes the cap for that
-- account; a positive value sets the account's cap in bytes.

ALTER TABLE users
    ADD COLUMN attachment_quota_bytes bigint
    CHECK (attachment_quota_bytes IS NULL OR attachment_quota_bytes >= 0);
