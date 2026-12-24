-- Two kinds of entry: products added (bills) and products used. Bills carry their own paid status,
-- so expenses become bills in categories that are not kept in inventory, and payments become paid marks.

DROP VIEW ledger;

-- ---------- Categories: kept in inventory or not ----------
ALTER TABLE categories ADD COLUMN stocked boolean NOT NULL DEFAULT true;
UPDATE categories SET stocked = (kind = 'material');
UPDATE categories c SET name = name || ' (not in inventory)'
 WHERE NOT stocked AND EXISTS (SELECT 1 FROM categories o WHERE o.stocked AND lower(o.name) = lower(c.name));
ALTER TABLE categories DROP COLUMN kind;
CREATE UNIQUE INDEX ON categories (lower(name));

-- ---------- Why a product left the inventory ----------
CREATE TABLE use_reasons (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  -- Expired stock can be thrown away or returned, but never "used".
  allow_expired boolean NOT NULL DEFAULT true,
  active        boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ON use_reasons (lower(name));
INSERT INTO use_reasons (name, allow_expired) VALUES ('Used', false), ('Wastage', true);
INSERT INTO use_reasons (name) SELECT 'Stock count shortage' WHERE EXISTS (SELECT 1 FROM entries WHERE type = 'count_out');

-- ---------- Bills ----------
CREATE TABLE bills (
  id          uuid PRIMARY KEY, -- the group_id of its entries
  bill_date   date NOT NULL,
  supplier_id bigint REFERENCES suppliers,
  reference   text,
  -- Only the paid columns may change. More is due if the bill grows after it was paid.
  paid_amount bigint NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  paid_on     date,
  paid_mode   payment_mode,
  paid_note   text,
  paid_proof_id uuid REFERENCES proofs,
  paid_by     bigint REFERENCES users,
  CHECK (paid_on IS NOT NULL OR paid_amount = 0)
);
CREATE INDEX ON bills (bill_date DESC, id);
CREATE INDEX ON bills (supplier_id);

-- Expenses were recorded when paid.
INSERT INTO bills (id, bill_date, supplier_id, reference, paid_amount, paid_on, paid_mode, paid_by)
SELECT group_id, min(entry_date), min(supplier_id), min(reference),
       CASE WHEN bool_and(type = 'expense') THEN sum(net_amount) ELSE 0 END,
       CASE WHEN bool_and(type = 'expense') THEN min(entry_date) END,
       CASE WHEN bool_and(type = 'expense') THEN min(payment_mode) END,
       CASE WHEN bool_and(type = 'expense') THEN min(created_by) END
  FROM entries WHERE type IN ('purchase', 'expense') GROUP BY group_id;

-- Payments were per supplier: they settle that supplier's oldest bills first, the last one perhaps in part.
WITH due AS (
  SELECT b.id, b.supplier_id, t.net, sum(t.net) OVER w - t.net AS before
    FROM bills b JOIN (SELECT group_id, sum(net_amount) AS net, min(serial) AS serial FROM entries WHERE type = 'purchase' GROUP BY 1) t ON t.group_id = b.id
  WINDOW w AS (PARTITION BY b.supplier_id ORDER BY b.bill_date, t.serial)
), pay AS (
  SELECT p.*, sum(net_amount) OVER (PARTITION BY supplier_id ORDER BY entry_date, serial) AS upto FROM entries p WHERE type = 'payment' AND net_amount > 0
), total AS (SELECT supplier_id, sum(net_amount) AS paid FROM pay GROUP BY 1)
UPDATE bills b
   SET paid_amount = x.amount, paid_on = x.entry_date, paid_mode = x.payment_mode, paid_note = x.note, paid_proof_id = x.proof_id, paid_by = x.created_by
  FROM (SELECT d.id, least(d.net, t.paid - d.before) AS amount, p.*
          FROM due d JOIN total t USING (supplier_id)
          CROSS JOIN LATERAL (SELECT entry_date, payment_mode, concat_ws(' · ', reference, note) AS note, proof_id, created_by FROM pay
                               WHERE supplier_id = d.supplier_id AND upto >= least(d.before + d.net, t.paid) ORDER BY upto LIMIT 1) p
         WHERE t.paid > d.before AND d.net > 0) x
 WHERE b.id = x.id;

-- ---------- Entries ----------
ALTER TABLE entries ADD COLUMN item text;            -- what a bill line was for, when it isn't a product
ALTER TABLE entries ADD COLUMN reason_id bigint;
ALTER TABLE entries DISABLE TRIGGER entries_update;
UPDATE entries SET reason_id = (SELECT id FROM use_reasons WHERE name =
         CASE type WHEN 'issue' THEN 'Used' WHEN 'wastage' THEN 'Wastage' ELSE 'Stock count shortage' END)
 WHERE type IN ('issue', 'wastage', 'count_out');
ALTER TABLE entries ENABLE TRIGGER entries_update;

DO $$
DECLARE c text;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'entries'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%entry_type%' LOOP
    EXECUTE format('ALTER TABLE entries DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
-- 'opening', 'count_in' and 'payment' remain only for entries made before this change.
ALTER TABLE entries ALTER COLUMN type TYPE text USING
  CASE type WHEN 'expense' THEN 'purchase' WHEN 'issue' THEN 'use' WHEN 'wastage' THEN 'use' WHEN 'count_out' THEN 'use' ELSE type::text END;
DROP TYPE entry_type;
ALTER TABLE entries
  ADD FOREIGN KEY (reason_id) REFERENCES use_reasons,
  ADD CONSTRAINT entry_type_known CHECK (type IN ('purchase', 'use', 'opening', 'count_in', 'payment')),
  ADD CONSTRAINT entry_product CHECK (material_id IS NOT NULL OR type IN ('purchase', 'payment')),
  ADD CONSTRAINT entry_category CHECK (category_id IS NOT NULL OR type = 'payment'),
  ADD CONSTRAINT entry_reason CHECK ((reason_id IS NOT NULL) = (type = 'use')),
  -- Something kept in inventory always has a supplier; rent or a repair may not.
  ADD CONSTRAINT entry_supplier CHECK (supplier_id IS NOT NULL OR NOT (type = 'payment' OR (type = 'purchase' AND material_id IS NOT NULL)));

CREATE FUNCTION guard_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - '{paid_amount,paid_on,paid_mode,paid_note,paid_proof_id,paid_by}'::text[])
     IS DISTINCT FROM (to_jsonb(OLD) - '{paid_amount,paid_on,paid_mode,paid_note,paid_proof_id,paid_by}'::text[]) THEN
    RAISE EXCEPTION 'bills are permanent: only the payment may change';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bills_update BEFORE UPDATE ON bills FOR EACH ROW EXECUTE FUNCTION guard_bill();
CREATE TRIGGER bills_delete BEFORE DELETE ON bills FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER bills_truncate BEFORE TRUNCATE ON bills EXECUTE FUNCTION forbid_change();

-- Every entry and adjustment as signed lines, each on its own day. Old payments now live on the bills.
CREATE VIEW ledger AS
  SELECT e.id AS entry_id, e.serial, 0 AS seq, e.type, e.entry_date AS day, e.qty, e.amount,
         e.category_id, e.material_id, e.supplier_id, e.reason_id, e.created_by, e.note AS remark, e.proof_id
    FROM entries e WHERE e.type <> 'payment'
  UNION ALL
  SELECT e.id, e.serial, a.seq, e.type, a.adj_date,
         CASE WHEN e.qty IS NULL THEN NULL WHEN a.kind = 'reversal' THEN -a.qty ELSE a.qty END,
         CASE WHEN a.kind = 'reversal' THEN -a.amount ELSE a.amount END,
         e.category_id, e.material_id, e.supplier_id, e.reason_id, a.created_by, a.reason, a.proof_id
    FROM adjustments a JOIN entries e ON e.id = a.entry_id WHERE e.type <> 'payment';

-- Each bill with what it comes to now, after reversals and corrections.
CREATE VIEW bill_totals AS
  SELECT b.*, e.amount, greatest(e.amount - b.paid_amount, 0) AS due, e.serial, e.proof_id, e.created_by
    FROM bills b JOIN (SELECT group_id, sum(net_amount)::bigint AS amount, min(serial) AS serial,
                              (array_agg(proof_id))[1] AS proof_id, min(created_by) AS created_by
                         FROM entries WHERE type = 'purchase' GROUP BY group_id) e ON e.group_id = b.id;

-- The price per unit of every product bought (in paise), next to the time before.
CREATE VIEW price_history AS
  SELECT *, lag(price) OVER (PARTITION BY material_id ORDER BY day, serial) AS previous
    FROM (SELECT e.id, e.serial, e.material_id, e.supplier_id, e.entry_date AS day, e.net_qty AS qty, e.net_amount AS amount,
                 round(e.net_amount / e.net_qty)::bigint AS price
            FROM entries e WHERE e.type = 'purchase' AND e.material_id IS NOT NULL AND e.net_qty > 0 AND e.net_amount > 0) p;
