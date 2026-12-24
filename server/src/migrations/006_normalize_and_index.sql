-- ---------- Each fact in one place ----------
-- The category belongs to the product, and the bill number to the bill; expenses are named by their product since 005.
DROP VIEW ledger;
ALTER TABLE entries DISABLE TRIGGER entries_update;
UPDATE entries SET note = concat_ws(' · ', reference, note) WHERE reference IS NOT NULL AND type <> 'purchase';
ALTER TABLE entries ENABLE TRIGGER entries_update;
ALTER TABLE entries DROP COLUMN category_id, DROP COLUMN item, DROP COLUMN reference;
ALTER TABLE entries DROP CONSTRAINT IF EXISTS entry_product;
ALTER TABLE entries ADD CONSTRAINT entry_product CHECK (material_id IS NOT NULL OR type = 'payment');

-- Generated columns are still empty when this trigger runs, so bill_id is left out of the comparison (it follows group_id and type).
CREATE OR REPLACE FUNCTION guard_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A new purchase is linked to its lot once, right after both are created.
  IF (to_jsonb(NEW) - '{net_qty,net_amount,adj_count,lot_id,bill_id}'::text[])
     IS DISTINCT FROM (to_jsonb(OLD) - '{net_qty,net_amount,adj_count,lot_id,bill_id}'::text[])
     OR (OLD.lot_id IS NOT NULL AND NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
    RAISE EXCEPTION 'entries are permanent: add a reversal or correction';
  END IF;
  RETURN NEW;
END $$;
-- Every purchase line must belong to a bill that exists.
ALTER TABLE entries ADD COLUMN bill_id uuid GENERATED ALWAYS AS (CASE WHEN type = 'purchase' THEN group_id END) STORED REFERENCES bills;

-- Every entry and adjustment as signed lines, each on its own day.
CREATE VIEW ledger AS
  SELECT e.id AS entry_id, e.serial, 0 AS seq, e.type, e.entry_date AS day, e.qty, e.amount,
         m.category_id, e.material_id, e.supplier_id, e.reason_id, e.created_by, e.note AS remark, e.proof_id
    FROM entries e JOIN materials m ON m.id = e.material_id WHERE e.type <> 'payment'
  UNION ALL
  SELECT e.id, e.serial, a.seq, e.type, a.adj_date,
         CASE WHEN e.qty IS NULL THEN NULL WHEN a.kind = 'reversal' THEN -a.qty ELSE a.qty END,
         CASE WHEN a.kind = 'reversal' THEN -a.amount ELSE a.amount END,
         m.category_id, e.material_id, e.supplier_id, e.reason_id, a.created_by, a.reason, a.proof_id
    FROM adjustments a JOIN entries e ON e.id = a.entry_id JOIN materials m ON m.id = e.material_id WHERE e.type <> 'payment';

-- ---------- Indexes: every filter, sort and link the app uses ----------
CREATE INDEX entries_type_date ON entries (type, entry_date DESC, serial DESC);
CREATE INDEX entries_by_date ON entries (created_by, entry_date DESC);
CREATE INDEX entries_supplier_date ON entries (supplier_id, entry_date DESC) WHERE supplier_id IS NOT NULL;
CREATE INDEX entries_reason_date ON entries (reason_id, entry_date DESC) WHERE reason_id IS NOT NULL;
CREATE INDEX entries_bill ON entries (bill_id) WHERE bill_id IS NOT NULL;
CREATE INDEX entries_lot ON entries (lot_id) WHERE lot_id IS NOT NULL;
CREATE INDEX entries_adjusted ON entries (entry_date DESC, serial DESC) WHERE adj_count > 0;
DROP INDEX IF EXISTS entries_supplier_id_idx; -- covered by entries_supplier_date
CREATE INDEX materials_category ON materials (category_id);
CREATE INDEX lots_material ON lots (material_id);
CREATE INDEX lots_expiry ON lots (expiry) WHERE on_hand > 0;
CREATE INDEX adjustments_created ON adjustments (created_at DESC);
CREATE INDEX bills_paid_on ON bills (paid_on) WHERE paid_on IS NOT NULL;
CREATE INDEX audit_user ON audit_log (user_id, id DESC);
CREATE INDEX audit_action ON audit_log (action, id DESC);
CREATE INDEX audit_created ON audit_log (created_at);
