-- AllInOne3D: one row per element on the page (MySQL / MariaDB).
-- Column names match what HttpAdapter posts, so the PHP endpoint can stay a thin layer.
CREATE TABLE IF NOT EXISTS allinone3d_elements (
  -- element id (mount({ id })); binary collation: "Hero" and "hero" are different elements
  bls_id     VARCHAR(64)  CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  site_no    VARCHAR(32)  NOT NULL DEFAULT '1',
  baslik     VARCHAR(255) NOT NULL DEFAULT '',   -- title
  selected   TINYINT(1)   NOT NULL DEFAULT 0,    -- 1 = has keyframes
  points     LONGTEXT     NOT NULL,              -- scene JSON: { version, options, keyframes: [...] }
  path       TEXT         NOT NULL,              -- model URL (.glb after an editor upload)
  hdriPath   TEXT         NOT NULL,              -- HDRI URL
  updated_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (bls_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
