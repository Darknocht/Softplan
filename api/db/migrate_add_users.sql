-- Migration script for an existing Softplan database
-- Adds the users table and links tasks to their owner via user_id

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    email         VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Add user_id column if it does not exist yet
ALTER TABLE tasks
    ADD COLUMN IF NOT EXISTS user_id BIGINT;

-- Ensure foreign key constraint exists (remove orphan rows without an owner if needed)
DELETE FROM tasks WHERE user_id IS NULL;

ALTER TABLE tasks
    ALTER COLUMN user_id SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'fk_tasks_user'
    ) THEN
        ALTER TABLE tasks
            ADD CONSTRAINT fk_tasks_user
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks (user_id);
