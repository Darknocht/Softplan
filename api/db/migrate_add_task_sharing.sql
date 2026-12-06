-- Migration script for an existing Softplan database
-- Adds username to users and creates the task_shares table for role-based sharing

-- 1. Add username column to users if missing
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS username VARCHAR(50);

-- Backfill any existing users that do not have a username yet
UPDATE users
SET username = LEFT(SPLIT_PART(email, '@', 1) || '_' || id, 50)
WHERE username IS NULL;

ALTER TABLE users
    ALTER COLUMN username SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));

-- 2. Create task_shares table if missing
CREATE TABLE IF NOT EXISTS task_shares (
    task_id    BIGINT      NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'editor', 'subscriber')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (task_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_task_shares_user_id ON task_shares (user_id);
