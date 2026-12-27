-- Schema mínimo para Cloudflare D1 (SQLite) — Car Hunter RS
-- Aplicar localmente: npx wrangler d1 execute car-hunter-rs-db --local --file=./db/schema.sql
-- Aplicar em produção: npx wrangler d1 execute car-hunter-rs-db --remote --file=./db/schema.sql

CREATE TABLE IF NOT EXISTS saved_cars (
  id TEXT PRIMARY KEY,
  plate TEXT,
  brand TEXT,
  model TEXT,
  year INTEGER,
  asking REAL,
  fipe_value REAL,
  verdict TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_cars_created_at ON saved_cars (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_cars_plate ON saved_cars (plate);

CREATE TABLE IF NOT EXISTS plate_cache (
  plate TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
