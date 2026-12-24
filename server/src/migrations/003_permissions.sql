-- Permissions are ticked per user instead of coming from a fixed role. No ticks means read only.
ALTER TABLE users ADD COLUMN permissions text[] NOT NULL DEFAULT '{}'
  CONSTRAINT permission_known CHECK (permissions <@ ARRAY['admin', 'purchase', 'use', 'pay', 'lists', 'alerts', 'export']);
UPDATE users SET permissions = CASE role
  WHEN 'admin' THEN ARRAY['admin']
  WHEN 'procurement' THEN ARRAY['purchase']
  WHEN 'manager' THEN ARRAY['purchase', 'use', 'export']
  WHEN 'accountant' THEN ARRAY['pay', 'export']
  ELSE '{}'::text[] END;
ALTER TABLE users DROP COLUMN role;
DROP TYPE user_role;
