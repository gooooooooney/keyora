CREATE TABLE auth_access (
  userId TEXT PRIMARY KEY REFERENCES auth_user(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('superadmin', 'member'))
);
CREATE UNIQUE INDEX auth_single_superadmin ON auth_access(role) WHERE role = 'superadmin';
CREATE UNIQUE INDEX auth_credential_user ON auth_account(userId, providerId);
