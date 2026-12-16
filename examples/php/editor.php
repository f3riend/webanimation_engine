<?php
// Editor page: protected by A3D_EDITOR_PASSWORD (config.php). Only a logged-in editor may change data.
require __DIR__ . '/config.php';
a3d_session();

if (isset($_GET['logout'])) {
    $_SESSION = [];
    session_regenerate_id(true);
    header('Location: editor.php');
    exit;
}
$error = '';
if (A3D_EDITOR_PASSWORD === '') {
    $_SESSION['allinone3d_editor'] = true; // demo mode: no password configured
} elseif (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && isset($_POST['password'])) {
    if (a3d_password_ok((string) $_POST['password'])) {
        session_regenerate_id(true); // new session id after login
        $_SESSION['allinone3d_editor'] = true;
        header('Location: editor.php');
        exit;
    }
    usleep(500000); // slows down password guessing
    $error = 'Şifre yanlış.';
}
if (empty($_SESSION['allinone3d_editor'])) {
    http_response_code(401);
    ?>
<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AllInOne3D – editör girişi</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: #f4f4f5; }
      form { background: #fff; padding: 2rem; border-radius: 12px; box-shadow: 0 1px 4px #0002; display: grid; gap: .75rem; min-width: 260px; }
      input, button { font: inherit; padding: .6rem .75rem; border-radius: 8px; border: 1px solid #ccc; }
      button { background: #111; color: #fff; border: 0; cursor: pointer; }
      .err { color: #b91c1c; margin: 0; }
    </style>
  </head>
  <body>
    <form method="post" action="editor.php">
      <strong>Editör girişi</strong>
      <label for="password">Şifre</label>
      <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
      <?php if ($error !== '') { ?><p class="err" role="alert"><?= htmlspecialchars($error) ?></p><?php } ?>
      <button type="submit">Giriş</button>
    </form>
  </body>
</html>
<?php
    exit;
}
?>
<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AllInOne3D – PHP editör örneği</title>
    <script type="importmap">
      { "imports": { "allinone3d": <?= json_encode(A3D_LIB_URL, JSON_UNESCAPED_SLASHES) ?> } }
    </script>
    <style>
      body { margin: 0; font-family: system-ui, sans-serif; }
      section { min-height: 100vh; padding: 2rem; box-sizing: border-box; }
      pre { max-height: 40vh; overflow: auto; background: #f4f4f4; padding: 1rem; font-size: 12px; }
    </style>
  </head>
  <body>
    <section>
      <?php if (A3D_EDITOR_PASSWORD === '') { ?>
      <p role="alert" style="background:#fef3c7;padding:.75rem 1rem;border-radius:8px">
        Editör şifresi ayarlanmamış: bu sayfayı açan herkes düzenleyebilir. config.local.php içinde
        A3D_EDITOR_PASSWORD tanımlayın.
      </p>
      <?php } else { ?>
      <p><a href="editor.php?logout=1">Çıkış</a></p>
      <?php } ?>
      <h1>Editör</h1>
      <!-- Kendi formunuzla göndermek isterseniz: editör her değişiklikte bu alanları doldurur -->
      <form method="post" onsubmit="return false">
        <input type="hidden" name="bls_id" id="f-id" />
        <input type="hidden" name="points" id="f-points" />
        <input type="hidden" name="path" id="f-path" />
        <button type="button" id="save-now">Şimdi kaydet</button>
      </form>
      <h2>Güncel veri (sahne JSON)</h2>
      <pre id="out">yükleniyor…</pre>
    </section>
    <section></section>
    <section></section>

    <script type="module">
      import { mount, HttpAdapter } from "allinone3d";

      // Editör verisini tuttuğumuz değişken: her değişiklikte güncellenir
      let sonVeri = null;

      let el = null;
      const show = (data) => {
        sonVeri = data; // { version, id, model, hdri, options, keyframes }
        document.getElementById("out").textContent = JSON.stringify(data, null, 2);
        if (!el) return;
        // this PHP backend still uses the legacy row (bls_id, points, path)
        const row = el.getRow();
        document.getElementById("f-id").value = row.bls_id;
        document.getElementById("f-points").value = row.points; // JSON metni
        document.getElementById("f-path").value = row.path; // model adresi
      };

      el = await mount({
        id: "hero-3d",
        mode: "editor",
        locale: "tr",
        storage: new HttpAdapter("database3d.php"),
        model: <?= json_encode(A3D_DEFAULT_MODEL, JSON_UNESCAPED_SLASHES) ?>, // used until a model is chosen
        // Kullanıcının seçtiği model (.glb, .gltf + .bin + dokular, .obj + .mtl, klasör veya .zip)
        // tarayıcıda TEK bir .glb dosyasına paketlenir; sunucu yalnızca bu dosyayı saklar.
        uploadModel: async (file) => {
          const body = new FormData();
          body.append("file", file);
          const res = await fetch("upload.php", { method: "POST", body });
          // with display_errors on, PHP may print an HTML warning before the JSON: read the JSON part
          const text = await res.text();
          let json = {};
          try {
            json = JSON.parse(text.slice(text.indexOf("{")));
          } catch {
            // not JSON at all (proxy / server error page)
          }
          if (!res.ok || !json.url) {
            const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
            throw new Error(json.error ?? `HTTP ${res.status}: ${plain}`);
          }
          return json.url;
        },
        onChange: show, // her düzenlemede (kayıt beklemeden)
        onSave: (data) => console.log("kaydedildi", data.id),
        onSaveError: (err) => console.error("kaydedilemedi", err.message),
      });

      await el.ready;
      show(el.getData()); // ilk durum

      document.getElementById("save-now").addEventListener("click", async () => {
        const stored = await el.save(); // beklemeden kaydet
        console.log("sunucudaki kayıt", stored);
      });

      // Konsoldan deneyin: window.editor.getData()
      window.editor = el;
    </script>
  </body>
</html>
