-- Pending invitations never grant access. Existing task_shares stay active.
CREATE TABLE IF NOT EXISTS task_invitations (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id     BIGINT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invited_by  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role        VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'editor', 'subscriber')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (task_id, user_id),
    CHECK (user_id <> invited_by)
);

CREATE INDEX IF NOT EXISTS idx_task_invitations_recipient
    ON task_invitations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_invitations_sender
    ON task_invitations (invited_by);
