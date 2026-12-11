<?php
/**
 * Fresh table and empty upload folder before the PHP integration tests.
 *   A3D_DSN=sqlite:<file>         → new SQLite file (schema.sqlite.sql)
 *   A3D_DSN=mysql:host=…;dbname=… → the table is dropped and created again (schema.sql)
 */
$dsn = getenv('A3D_DSN');
if (!$dsn) {
    fwrite(STDERR, "A3D_DSN not set\n");
    exit(1);
}
$dir = __DIR__ . '/../../examples/php';
if (strncmp($dsn, 'sqlite:', 7) === 0) {
    $file = substr($dsn, 7);
    @mkdir(dirname($file), 0777, true);
    @unlink($file);
    $pdo = new PDO($dsn);
    $pdo->exec(file_get_contents("$dir/schema.sqlite.sql"));
} else {
    $pdo = new PDO($dsn, getenv('A3D_DB_USER') ?: 'root', getenv('A3D_DB_PASS') ?: '');
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->exec('DROP TABLE IF EXISTS allinone3d_elements');
    $pdo->exec(file_get_contents("$dir/schema.sql"));
}
$site = getenv('A3D_SITE_DIR') ?: $dir;
foreach (glob("$site/uploads/models/*.glb") ?: [] as $f) unlink($f);
echo "ready ($dsn)\n";
