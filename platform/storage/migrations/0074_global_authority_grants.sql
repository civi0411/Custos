PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

CREATE TABLE grants_global_scope (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL,
    capability TEXT NOT NULL,
    resource_pattern TEXT NOT NULL,
    max_risk TEXT NOT NULL,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    grantee TEXT NOT NULL DEFAULT '*',
    constraints_json TEXT NOT NULL DEFAULT '{}'
);

INSERT INTO grants_global_scope (
    id, task_id, capability, resource_pattern, max_risk, expires_at,
    created_at, grantee, constraints_json
)
SELECT id, task_id, capability, resource_pattern, max_risk, expires_at,
       created_at, grantee, constraints_json
FROM grants;

DROP TABLE grants;
ALTER TABLE grants_global_scope RENAME TO grants;

COMMIT;
PRAGMA foreign_keys = ON;
