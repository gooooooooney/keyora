ALTER TABLE vault_objects ADD COLUMN deleted_at INTEGER CHECK(deleted_at IS NULL OR (kind='record' AND deleted_at>=0));
ALTER TABLE vault_objects ADD COLUMN purge_at INTEGER CHECK(purge_at IS NULL OR (deleted_at IS NOT NULL AND purge_at=deleted_at+2592000000));
CREATE INDEX vault_objects_purge ON vault_objects(purge_at) WHERE purge_at IS NOT NULL;
