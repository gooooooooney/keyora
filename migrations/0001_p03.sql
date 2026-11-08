CREATE TABLE vaults (
  account_id TEXT PRIMARY KEY NOT NULL,
  vault_id TEXT UNIQUE NOT NULL,
  active_generation_id TEXT NOT NULL,
  vault_revision INTEGER NOT NULL CHECK (vault_revision >= 0),
  key_revision INTEGER NOT NULL CHECK (key_revision > 0),
  transaction_marker TEXT
);

CREATE TABLE generations (
  vault_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('current', 'uploading', 'frozen', 'retired', 'aborted')),
  expected_vault_revision INTEGER,
  expected_key_revision INTEGER,
  staging_revision INTEGER NOT NULL DEFAULT 0 CHECK (staging_revision >= 0),
  manifest_digest TEXT,
  transaction_marker TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (vault_id, generation_id)
);

CREATE UNIQUE INDEX one_current_generation
  ON generations(vault_id) WHERE state = 'current';

CREATE TABLE vault_objects (
  vault_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  object_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('record', 'folder')),
  object_revision INTEGER NOT NULL CHECK (object_revision > 0),
  nonce TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  transaction_marker TEXT,
  PRIMARY KEY (vault_id, generation_id, object_id),
  FOREIGN KEY (vault_id, generation_id)
    REFERENCES generations(vault_id, generation_id) ON DELETE CASCADE
);

CREATE TABLE mutation_receipts (
  account_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  request_digest TEXT NOT NULL,
  response_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, request_id)
);

CREATE TABLE restore_chunks (
  vault_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  chunk_id TEXT NOT NULL,
  digest TEXT NOT NULL,
  object_count INTEGER NOT NULL CHECK (object_count > 0),
  staging_revision INTEGER NOT NULL CHECK (staging_revision > 0),
  PRIMARY KEY (vault_id, generation_id, chunk_id),
  FOREIGN KEY (vault_id, generation_id)
    REFERENCES generations(vault_id, generation_id) ON DELETE CASCADE
);

CREATE TABLE transaction_guards (
  guard_id TEXT PRIMARY KEY NOT NULL,
  passed INTEGER NOT NULL CHECK (passed = 1)
);

CREATE TABLE one_time_credentials (
  credential_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0)
);
