CREATE TABLE IF NOT EXISTS admin_logs (
  id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  category TEXT NOT NULL CHECK (category IN ('http', 'auth', 'email', 'cron', 'admin', 'error')),
  event TEXT NOT NULL,
  message TEXT NOT NULL,
  method TEXT,
  path TEXT,
  status INTEGER,
  duration_ms INTEGER,
  actor_user_id TEXT,
  actor_email TEXT,
  target_email TEXT,
  ip TEXT,
  user_agent TEXT,
  detail_json TEXT
);

CREATE INDEX IF NOT EXISTS admin_logs_created_at ON admin_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS admin_logs_level_created ON admin_logs(level, created_at DESC);
CREATE INDEX IF NOT EXISTS admin_logs_category_created ON admin_logs(category, created_at DESC);
