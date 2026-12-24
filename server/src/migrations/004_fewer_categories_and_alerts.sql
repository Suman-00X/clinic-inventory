-- ---------- A short list of categories ----------
-- The original 17 are merged into 6. Categories people added or renamed are left alone.
CREATE TEMP TABLE merge (old text, new text, stocked boolean) ON COMMIT DROP;
INSERT INTO merge VALUES
  ('Medicines', 'Medicines', true), ('Injections & vaccines', 'Medicines', true),
  ('Consumables (gloves, syringes, cotton)', 'Consumables', true), ('Surgical & dressing', 'Consumables', true),
  ('Lab & diagnostics', 'Consumables', true), ('Cleaning & sanitation', 'Consumables', true),
  ('Medical equipment', 'Office & equipment', true), ('Office & stationery', 'Office & equipment', true),
  ('Rent', 'Rent & bills', false), ('Electricity & water', 'Rent & bills', false), ('Internet & phone', 'Rent & bills', false),
  ('Repairs & maintenance', 'Repairs', false),
  ('Salaries & wages', 'Other expenses', false), ('Biomedical waste disposal', 'Other expenses', false),
  ('Transport & courier', 'Other expenses', false), ('Licences & fees', 'Other expenses', false), ('Others', 'Other expenses', false);
INSERT INTO categories (name, stocked, proof_required) SELECT DISTINCT new, stocked, stocked FROM merge ON CONFLICT DO NOTHING;

CREATE TEMP TABLE moved ON COMMIT DROP AS
  SELECT o.id AS old_id, o.name AS old_name, n.id AS new_id
    FROM merge m JOIN categories o ON o.name = m.old AND o.stocked = m.stocked
    JOIN categories n ON lower(n.name) = lower(m.new) AND n.stocked = m.stocked WHERE o.id <> n.id;
UPDATE materials SET category_id = new_id FROM moved WHERE category_id = old_id;
ALTER TABLE entries DISABLE TRIGGER entries_update;
-- An expense without a description keeps its old category as one, so nothing is lost.
UPDATE entries SET category_id = new_id, item = CASE WHEN material_id IS NULL THEN coalesce(item, old_name) ELSE item END FROM moved WHERE category_id = old_id;
ALTER TABLE entries ENABLE TRIGGER entries_update;
DELETE FROM categories WHERE id IN (SELECT old_id FROM moved);

-- ---------- Alerts: what each user has already seen ----------
ALTER TABLE users ADD COLUMN alerts_seen_at timestamptz NOT NULL DEFAULT now();

-- ---------- Products and suppliers: view, edit and delete are separate ----------
ALTER TABLE users DROP CONSTRAINT permission_known;
UPDATE users SET permissions = array_remove(permissions, 'lists') || ARRAY['view', 'edit'] WHERE 'lists' = ANY (permissions);
ALTER TABLE users ADD CONSTRAINT permission_known
  CHECK (permissions <@ ARRAY['admin', 'purchase', 'use', 'pay', 'view', 'edit', 'delete', 'alerts', 'export']);
