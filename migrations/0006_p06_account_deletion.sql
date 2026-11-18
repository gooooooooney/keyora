CREATE TABLE account_deletions (
  account_id TEXT PRIMARY KEY NOT NULL,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX account_deletions_pending ON account_deletions(requested_at)
  WHERE completed_at IS NULL;
