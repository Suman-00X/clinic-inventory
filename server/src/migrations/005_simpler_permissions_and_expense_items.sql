-- ---------- Five permissions; all five together make an admin ----------
ALTER TABLE users DROP CONSTRAINT permission_known;
UPDATE users SET permissions = CASE WHEN 'admin' = ANY (permissions) THEN ARRAY['purchase', 'use', 'lists', 'alerts', 'export']
  ELSE ARRAY(SELECT p FROM unnest(ARRAY['purchase', 'use', 'lists', 'alerts', 'export']) p
              WHERE p = ANY (permissions)
                 -- Nobody becomes an admin by this change.
                 OR (p = 'lists' AND permissions && ARRAY['edit', 'delete'] AND NOT permissions @> ARRAY['purchase', 'use', 'alerts', 'export'])) END;
ALTER TABLE users ADD CONSTRAINT permission_known CHECK (permissions <@ ARRAY['purchase', 'use', 'lists', 'alerts', 'export']);

-- ---------- A bill photo is always optional ----------
ALTER TABLE categories DROP COLUMN proof_required;

-- ---------- Expenses are chosen from a list too, such as "Electricity bill" ----------
-- They have no unit, no quantity and no stock: a quantity is what marks something kept in the inventory.
ALTER TABLE materials ALTER COLUMN unit DROP NOT NULL;
DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'entries'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) ~ 'material_id IS NULL\) = \(qty IS NULL' LOOP
    EXECUTE format('ALTER TABLE entries DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE entries DROP CONSTRAINT entry_supplier;
ALTER TABLE entries
  ADD CONSTRAINT entry_qty CHECK (material_id IS NOT NULL OR qty IS NULL),
  ADD CONSTRAINT entry_supplier CHECK (supplier_id IS NOT NULL OR NOT (type = 'payment' OR (type = 'purchase' AND qty IS NOT NULL)));

CREATE TEMP TABLE expense_item ON COMMIT DROP AS
  SELECT e.category_id, lower(trim(coalesce(e.item, c.name))) AS key, min(trim(coalesce(e.item, c.name))) AS name, c.name AS category, NULL::bigint AS material_id
    FROM entries e JOIN categories c ON c.id = e.category_id WHERE e.type = 'purchase' AND e.material_id IS NULL GROUP BY 1, 2, c.name;
-- Product names are unique, so a repeated one gets its category added.
UPDATE expense_item x SET name = name || ' (' || category || ')'
 WHERE EXISTS (SELECT 1 FROM materials m WHERE lower(m.name) = x.key) OR EXISTS (SELECT 1 FROM expense_item o WHERE o.key = x.key AND o.category_id < x.category_id);
INSERT INTO materials (name, category_id) SELECT name, category_id FROM expense_item;
UPDATE expense_item x SET material_id = m.id FROM materials m WHERE m.name = x.name AND m.category_id = x.category_id;
ALTER TABLE entries DISABLE TRIGGER entries_update;
UPDATE entries e SET material_id = x.material_id FROM expense_item x, categories c
 WHERE c.id = e.category_id AND e.type = 'purchase' AND e.material_id IS NULL AND x.category_id = e.category_id AND x.key = lower(trim(coalesce(e.item, c.name)));
ALTER TABLE entries ENABLE TRIGGER entries_update;
