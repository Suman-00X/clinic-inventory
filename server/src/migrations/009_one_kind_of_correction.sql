-- ---------- A correction is simply a signed change: −2 or +2 ----------
DROP VIEW ledger;
DO $$ DECLARE c text; BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'adjustments'::regclass AND contype = 'c' LOOP
    EXECUTE format('ALTER TABLE adjustments DROP CONSTRAINT %I', c);
  END LOOP;
END $$;
ALTER TABLE adjustments DISABLE TRIGGER adjustments_change;
UPDATE adjustments SET qty = -qty, amount = -amount WHERE kind = 'reversal';
ALTER TABLE adjustments ENABLE TRIGGER adjustments_change;
ALTER TABLE adjustments DROP COLUMN kind;
DROP TYPE adjustment_kind;
ALTER TABLE adjustments ADD CONSTRAINT adjustment_reason CHECK (reason <> ''), ADD CONSTRAINT adjustment_changes CHECK (qty <> 0 OR amount <> 0);

-- ---------- No longer used: batch number, "who is it for" and bill number ----------
DROP VIEW bill_totals;
ALTER TABLE lots DROP COLUMN batch_no;
ALTER TABLE entries DROP COLUMN party;
ALTER TABLE bills DROP COLUMN reference;

CREATE VIEW bill_totals AS
  SELECT b.*, e.amount, greatest(e.amount - b.paid_amount, 0) AS due, e.serial, e.proof_id, e.created_by
    FROM bills b JOIN (SELECT bill_id, sum(net_amount)::bigint AS amount, min(serial) AS serial,
                              (array_agg(proof_id))[1] AS proof_id, min(created_by) AS created_by
                         FROM entries WHERE bill_id IS NOT NULL GROUP BY bill_id) e ON e.bill_id = b.id;

-- Every entry and correction as signed lines, each on its own day.
CREATE VIEW ledger AS
  SELECT e.id AS entry_id, e.serial, 0 AS seq, e.type, e.entry_date AS day, e.qty, e.amount,
         m.category_id, e.material_id, e.supplier_id, e.reason_id, e.created_by, e.note AS remark, e.proof_id
    FROM entries e JOIN materials m ON m.id = e.material_id WHERE e.type <> 'payment'
  UNION ALL
  SELECT e.id, e.serial, a.seq, e.type, a.adj_date, CASE WHEN e.qty IS NOT NULL THEN a.qty END, a.amount,
         m.category_id, e.material_id, e.supplier_id, e.reason_id, a.created_by, a.reason, a.proof_id
    FROM adjustments a JOIN entries e ON e.id = a.entry_id JOIN materials m ON m.id = e.material_id WHERE e.type <> 'payment';
