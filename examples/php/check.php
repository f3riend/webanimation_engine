<?php
/**
 * Installation check: open it after uploading the folder to the server (log in on editor.php first).
 * check.php?format=json returns the same results as JSON.
 */
declare(strict_types=1);

require __DIR__ . '/config.php';

if (!a3d_can_edit()) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Önce editor.php üzerinden giriş yapın.\n";
    exit;
}

/** @var array<int, array{name: string, status: string, detail: string}> $checks */
$checks = [];
$add = function (string $name, string $status, string $detail = '') use (&$checks): void {
    $checks[] = ['name' => $name, 'status' => $status, 'detail' => $detail];
};
$bytes = function (string $v): int {
    $n = (int) $v;
    switch (strtolower(substr(trim($v), -1))) {
        case 'g': return $n * 1024 ** 3;
        case 'm': return $n * 1024 ** 2;
        case 'k': return $n * 1024;
        default:  return $n;
    }
};

$add('PHP sürümü', version_compare(PHP_VERSION, '7.4', '>=') ? 'ok' : 'error', PHP_VERSION . ' (en az 7.4)');

$dsn = getenv('A3D_DSN') ?: 'mysql:host=127.0.0.1;dbname=site;charset=utf8mb4';
$driver = strtolower(explode(':', $dsn, 2)[0]);
$drivers = class_exists('PDO') ? PDO::getAvailableDrivers() : [];
$add('PDO sürücüsü', in_array($driver, $drivers, true) ? 'ok' : 'error', "$driver (yüklü: " . implode(', ', $drivers) . ')');

$db = null;
try {
    $db = a3d_pdo();
    $add('Veritabanı bağlantısı', 'ok', $driver);
} catch (Throwable $e) {
    $add('Veritabanı bağlantısı', 'error', 'A3D_DSN / A3D_DB_USER / A3D_DB_PASS kontrol edin: ' . $e->getMessage());
}
if ($db) {
    try {
        $db->query('SELECT 1 FROM ' . A3D_TABLE . ' LIMIT 1');
        $add('Tablo', 'ok', A3D_TABLE);
        // write, read back and delete a row, the way database3d.php does
        $id = '__a3d_check_' . bin2hex(random_bytes(4));
        $db->prepare('INSERT INTO ' . A3D_TABLE . ' (bls_id, site_no, baslik, selected, points, path, hdriPath) VALUES (?, ?, ?, ?, ?, ?, ?)')
            ->execute([$id, '1', 'check ğüşiöç', 0, '{"version":1,"options":{},"keyframes":[]}', '', '']);
        $st = $db->prepare('SELECT baslik FROM ' . A3D_TABLE . ' WHERE bls_id = ?');
        $st->execute([$id]);
        $back = $st->fetchColumn();
        $db->prepare('DELETE FROM ' . A3D_TABLE . ' WHERE bls_id = ?')->execute([$id]);
        $add('Yazma / okuma / silme', $back === 'check ğüşiöç' ? 'ok' : 'error',
            $back === 'check ğüşiöç' ? 'Türkçe karakterler korunuyor' : 'okunan: ' . var_export($back, true) . ' (charset=utf8mb4 olmalı)');
    } catch (Throwable $e) {
        $add('Tablo', 'error', 'schema.sql çalıştırıldı mı? ' . $e->getMessage());
    }
}

$dir = A3D_UPLOAD_DIR;
if (!is_dir($dir)) @mkdir($dir, 0755, true);
$add('Yükleme klasörü', is_dir($dir) && is_writable($dir) ? 'ok' : 'error', $dir . (is_writable($dir) ? ' yazılabilir' : ' yazılamıyor'));

$up = (string) ini_get('upload_max_filesize');
$post = (string) ini_get('post_max_size');
$min = 16 * 1024 * 1024;
$add('Yükleme limiti', $bytes($up) >= $min && $bytes($post) >= $min ? 'ok' : 'warn',
    "upload_max_filesize=$up, post_max_size=$post (modeller için en az 16M önerilir; .user.ini)");

if (!preg_match('#^(https?:)?//#', A3D_LIB_URL)) {
    $lib = __DIR__ . '/' . ltrim(A3D_LIB_URL, '/');
    $add('Kütüphane dosyası', is_file($lib) && is_dir(dirname($lib) . '/chunks') ? 'ok' : 'error', A3D_LIB_URL);
} else {
    $add('Kütüphane dosyası', 'ok', A3D_LIB_URL . ' (harici adres, burada kontrol edilmez)');
}

$add('Editör şifresi', A3D_EDITOR_PASSWORD !== '' ? 'ok' : 'warn', A3D_EDITOR_PASSWORD !== '' ? 'ayarlı' : 'ayarlanmamış: herkes düzenleyebilir');
$https = ($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off';
$add('HTTPS', $https ? 'ok' : 'warn', $https ? '' : 'şifre ve oturum çerezi şifresiz gidiyor; canlı sitede HTTPS kullanın');

$ok = !in_array('error', array_column($checks, 'status'), true);
if (($_GET['format'] ?? '') === 'json') a3d_json(200, ['ok' => $ok, 'checks' => $checks]);

$icon = ['ok' => '✔', 'warn' => '!', 'error' => '✘'];
$color = ['ok' => '#15803d', 'warn' => '#b45309', 'error' => '#b91c1c'];
?>
<!doctype html>
<html lang="tr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>AllInOne3D – kurulum kontrolü</title>
    <style>
      body { font-family: system-ui, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; }
      li { list-style: none; padding: .5rem 0; border-bottom: 1px solid #eee; }
      b { display: inline-block; width: 1.5rem; }
      small { display: block; color: #555; margin-left: 1.5rem; word-break: break-word; }
    </style>
  </head>
  <body>
    <h1><?= $ok ? 'Kurulum hazır' : 'Kurulumda sorun var' ?></h1>
    <ul>
      <?php foreach ($checks as $c) { ?>
      <li><b style="color:<?= $color[$c['status']] ?>"><?= $icon[$c['status']] ?></b><?= htmlspecialchars($c['name']) ?>
        <?php if ($c['detail'] !== '') { ?><small><?= htmlspecialchars($c['detail']) ?></small><?php } ?></li>
      <?php } ?>
    </ul>
    <p><a href="editor.php">Editör</a> · <a href="index.php">Ziyaretçi sayfası</a></p>
  </body>
</html>
