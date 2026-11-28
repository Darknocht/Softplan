-- Initialisation de la base de données Softplan
-- Création de la table tasks

CREATE TABLE IF NOT EXISTS tasks (
    id          BIGINT PRIMARY KEY,
    title       VARCHAR(100)    NOT NULL,
    description VARCHAR(500)    NOT NULL DEFAULT '',
    status      VARCHAR(20)     NOT NULL DEFAULT 'todo'
                    CHECK (status IN ('todo', 'in-progress', 'done')),
    date        DATE,
    time        TIME
);

-- Index pour accélérer les recherches par statut
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks (status);
