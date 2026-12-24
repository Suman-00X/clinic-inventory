-- An admin is now marked as one when added. Before this, having all five permissions made an admin, so those stay admins.
ALTER TABLE users ADD COLUMN is_admin boolean NOT NULL DEFAULT false;
UPDATE users SET is_admin = true WHERE permissions @> ARRAY['purchase', 'use', 'lists', 'alerts', 'export'];
ALTER TABLE users ADD CONSTRAINT admin_has_all CHECK (NOT is_admin OR permissions @> ARRAY['purchase', 'use', 'lists', 'alerts', 'export']);
