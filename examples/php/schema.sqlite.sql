-- Same table for SQLite (tests, small sites). MySQL / MariaDB: schema.sql
CREATE TABLE IF NOT EXISTS allinone3d_elements (
  bls_id     TEXT    NOT NULL PRIMARY KEY,
  site_no    TEXT    NOT NULL DEFAULT '1',
  baslik     TEXT    NOT NULL DEFAULT '',
  selected   INTEGER NOT NULL DEFAULT 0,
  points     TEXT    NOT NULL,
  path       TEXT    NOT NULL,
  hdriPath   TEXT    NOT NULL,
  updated_at TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
