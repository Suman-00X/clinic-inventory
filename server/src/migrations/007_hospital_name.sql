-- One row of settings for the whole app.
CREATE TABLE settings (
  only_row      boolean PRIMARY KEY DEFAULT true CHECK (only_row),
  hospital_name text NOT NULL DEFAULT '' CHECK (length(hospital_name) <= 80)
);
INSERT INTO settings DEFAULT VALUES;
