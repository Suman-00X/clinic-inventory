-- Money is integer paise. Quantities have up to 3 decimals.

CREATE TYPE user_role AS ENUM ('admin', 'procurement', 'manager', 'accountant', 'viewer');
CREATE TYPE entry_type AS ENUM
  ('opening', 'purchase', 'issue', 'wastage', 'count_in', 'count_out', 'expense', 'payment');
CREATE TYPE adjustment_kind AS ENUM ('reversal', 'correction');
CREATE TYPE payment_mode AS ENUM ('cash', 'upi', 'bank', 'card', 'cheque');

CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username      text NOT NULL UNIQUE CHECK (username = lower(username)),
  name          text NOT NULL,
  role          user_role NOT NULL,
  password_hash text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users,
  expires_at timestamptz NOT NULL
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE categories (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           text NOT NULL CHECK (kind IN ('material', 'expense')),
  name           text NOT NULL,
  proof_required boolean NOT NULL DEFAULT false,
  active         boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ON categories (kind, lower(name));

CREATE TABLE materials (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name         text NOT NULL,
  category_id  bigint NOT NULL REFERENCES categories,
  unit         text NOT NULL,
  min_stock    numeric(14,3) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  track_expiry boolean NOT NULL DEFAULT false,
  active       boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ON materials (lower(name));

CREATE TABLE suppliers (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name    text NOT NULL,
  phone   text,
  gstin   text,
  address text,
  active  boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX ON suppliers (lower(name));

CREATE TABLE proofs (
  id          uuid PRIMARY KEY,
  storage     text NOT NULL CHECK (storage IN ('cloudinary', 'local')),
  storage_key text NOT NULL,
  mime        text NOT NULL,
  size        integer NOT NULL,
  uploaded_by bigint NOT NULL REFERENCES users,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Numbers entries without gaps: the row stays locked until the transaction ends.
CREATE TABLE counters (name text PRIMARY KEY, value bigint NOT NULL);
INSERT INTO counters VALUES ('entry', 0);

CREATE TABLE entries (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  serial       bigint NOT NULL UNIQUE,
  -- Entries saved together (lines of one bill, or an issue split over batches).
  group_id     uuid NOT NULL,
  type         entry_type NOT NULL,
  entry_date   date NOT NULL,
  category_id  bigint REFERENCES categories,
  material_id  bigint REFERENCES materials,
  supplier_id  bigint REFERENCES suppliers,
  lot_id       bigint,
  qty          numeric(14,3) CHECK (qty > 0),
  amount       bigint NOT NULL CHECK (amount >= 0),
  party        text,          -- issued to / paid to
  reference    text,          -- bill or transaction number
  payment_mode payment_mode,
  note         text,
  proof_id     uuid REFERENCES proofs,
  created_by   bigint NOT NULL REFERENCES users,
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- Derived from adjustments; the only columns that may change.
  net_qty      numeric(14,3) CHECK (net_qty >= 0),
  net_amount   bigint NOT NULL CHECK (net_amount >= 0),
  adj_count    integer NOT NULL DEFAULT 0,
  CHECK ((type IN ('expense', 'payment')) = (material_id IS NULL)),
  CHECK ((material_id IS NULL) = (qty IS NULL)),
  CHECK ((qty IS NULL) = (net_qty IS NULL)),
  CHECK (type NOT IN ('purchase', 'payment') OR supplier_id IS NOT NULL),
  CHECK (type = 'payment' OR category_id IS NOT NULL)
);
CREATE INDEX ON entries (entry_date DESC, serial DESC);
CREATE INDEX ON entries (group_id);
CREATE INDEX ON entries (material_id, entry_date);
CREATE INDEX ON entries (supplier_id);

-- One batch of a material, created by a purchase or opening entry.
-- Its unit cost is always source.net_amount / source.net_qty.
CREATE TABLE lots (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  material_id bigint NOT NULL REFERENCES materials,
  source_id   bigint NOT NULL UNIQUE REFERENCES entries,
  batch_no    text,
  expiry      date,
  on_hand     numeric(14,3) NOT NULL CHECK (on_hand >= 0)
);
CREATE INDEX ON lots (material_id) WHERE on_hand > 0;
ALTER TABLE entries ADD FOREIGN KEY (lot_id) REFERENCES lots;

CREATE TABLE adjustments (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id   bigint NOT NULL REFERENCES entries,
  seq        integer NOT NULL,
  kind       adjustment_kind NOT NULL,
  -- The day it was made. Reports count it here, so past periods never change.
  adj_date   date NOT NULL,
  qty        numeric(14,3) NOT NULL DEFAULT 0 CHECK (qty >= 0),
  amount     bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  reason     text NOT NULL CHECK (reason <> ''),
  proof_id   uuid REFERENCES proofs,
  created_by bigint NOT NULL REFERENCES users,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entry_id, seq),
  CHECK (qty > 0 OR amount > 0)
);
CREATE INDEX ON adjustments (adj_date);

CREATE TABLE audit_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint REFERENCES users,
  action     text NOT NULL,
  detail     jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Replays the first response when the same form is submitted twice.
CREATE TABLE requests (
  id         uuid PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users,
  response   jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- Permanence, enforced by the database ----------
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are permanent', TG_TABLE_NAME;
END $$;

CREATE FUNCTION guard_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A new purchase is linked to its lot once, right after both are created.
  IF (to_jsonb(NEW) - '{net_qty,net_amount,adj_count,lot_id}'::text[])
     IS DISTINCT FROM (to_jsonb(OLD) - '{net_qty,net_amount,adj_count,lot_id}'::text[])
     OR (OLD.lot_id IS NOT NULL AND NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
    RAISE EXCEPTION 'entries are permanent: add a reversal or correction';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION guard_lot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW) - 'on_hand') IS DISTINCT FROM (to_jsonb(OLD) - 'on_hand') THEN
    RAISE EXCEPTION 'batch details are permanent';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER entries_update BEFORE UPDATE ON entries FOR EACH ROW EXECUTE FUNCTION guard_entry();
CREATE TRIGGER entries_delete BEFORE DELETE ON entries FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER entries_truncate BEFORE TRUNCATE ON entries EXECUTE FUNCTION forbid_change();
CREATE TRIGGER lots_update BEFORE UPDATE ON lots FOR EACH ROW EXECUTE FUNCTION guard_lot();
CREATE TRIGGER lots_delete BEFORE DELETE ON lots FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER adjustments_change BEFORE UPDATE OR DELETE ON adjustments FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER adjustments_truncate BEFORE TRUNCATE ON adjustments EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER audit_truncate BEFORE TRUNCATE ON audit_log EXECUTE FUNCTION forbid_change();

-- Every entry and adjustment as signed lines, each on its own day.
CREATE VIEW ledger AS
  SELECT e.id AS entry_id, e.serial, 0 AS seq, e.type, e.entry_date AS day,
         e.qty AS qty, e.amount AS amount,
         e.category_id, e.material_id, e.supplier_id, e.created_by, e.note AS remark, e.proof_id
    FROM entries e
  UNION ALL
  SELECT e.id, e.serial, a.seq, e.type, a.adj_date,
         CASE WHEN e.qty IS NULL THEN NULL WHEN a.kind = 'reversal' THEN -a.qty ELSE a.qty END,
         CASE WHEN a.kind = 'reversal' THEN -a.amount ELSE a.amount END,
         e.category_id, e.material_id, e.supplier_id, a.created_by, a.reason, a.proof_id
    FROM adjustments a JOIN entries e ON e.id = a.entry_id;

INSERT INTO categories (kind, name, proof_required) VALUES
  ('material', 'Medicines', true),
  ('material', 'Injections & vaccines', true),
  ('material', 'Consumables (gloves, syringes, cotton)', true),
  ('material', 'Surgical & dressing', true),
  ('material', 'Lab & diagnostics', true),
  ('material', 'Medical equipment', true),
  ('material', 'Cleaning & sanitation', true),
  ('material', 'Office & stationery', true),
  ('expense', 'Rent', false),
  ('expense', 'Electricity & water', false),
  ('expense', 'Salaries & wages', false),
  ('expense', 'Repairs & maintenance', false),
  ('expense', 'Biomedical waste disposal', false),
  ('expense', 'Internet & phone', false),
  ('expense', 'Transport & courier', false),
  ('expense', 'Licences & fees', false),
  ('expense', 'Others', false);
