CREATE TABLE vault_key_envelopes (
  vault_id TEXT PRIMARY KEY NOT NULL REFERENCES vaults(vault_id) ON DELETE CASCADE,
  master_envelope TEXT NOT NULL,
  recovery_envelope TEXT NOT NULL
);
