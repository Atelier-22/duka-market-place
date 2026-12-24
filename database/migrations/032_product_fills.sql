CREATE TABLE IF NOT EXISTS product_fills (
  name_key text PRIMARY KEY,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
