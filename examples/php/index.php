<?php
// Visitor page: shows the element saved with editor.php (read only, no login needed).
require __DIR__ . '/config.php';
?>
<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AllInOne3D – ziyaretçi sayfası</title>
    <script type="importmap">
      { "imports": { "allinone3d": <?= json_encode(A3D_LIB_URL, JSON_UNESCAPED_SLASHES) ?> } }
    </script>
    <style>
      body { margin: 0; font-family: system-ui, sans-serif; }
      section { min-height: 100vh; padding: 2rem; box-sizing: border-box; }
    </style>
  </head>
  <body>
    <section><h1>Aşağı kaydırın</h1></section>
    <section></section>
    <section></section>
    <script type="module">
      import { mount, HttpAdapter } from "allinone3d";
      window.viewer = await mount({ id: "hero-3d", storage: new HttpAdapter("database3d.php") });
    </script>
  </body>
</html>
