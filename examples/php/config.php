<?php
/**
 * Shared settings for every page and endpoint of this folder. Each value can come from an environment
 * variable of the same name, or from config.local.php (see below).
 */
declare(strict_types=1);

// The endpoints answer JSON: PHP notices must go to the log, never into a response body.
// (Warnings PHP prints before any script runs, e.g. "POST Content-Length exceeds the limit" when
// display_errors is on, cannot be stopped here; the editor reads the message after them.)
ini_set('display_errors', '0');
ini_set('log_errors', '1');

// Your settings and credentials: put them in config.local.php next to this file (never committed), e.g.
//   <?php
//   putenv('A3D_DSN=mysql:host=localhost;dbname=site;charset=utf8mb4');
//   putenv('A3D_DB_USER=site');
//   putenv('A3D_DB_PASS=secret');
//   putenv('A3D_EDITOR_PASSWORD=a long password');
if (is_file(__DIR__ . '/config.local.php')) {
    require __DIR__ . '/config.local.php';
}

const A3D_TABLE = 'allinone3d_elements';

/** Folder (on disk) and public URL prefix for uploaded models. */
define('A3D_UPLOAD_DIR', getenv('A3D_UPLOAD_DIR') ?: __DIR__ . '/uploads/models');
define('A3D_UPLOAD_URL', getenv('A3D_UPLOAD_URL') ?: 'uploads/models');
/** Where the pages load the library from (the package ships it in lib/), and the model an element starts with. */
// (an import map needs "./lib/…", "/lib/…" or a full URL: a bare "lib/…" is ignored by browsers)
define('A3D_LIB_URL', (function (string $u): string {
    return preg_match('#^(\.{0,2}/|[a-z][a-z0-9+.-]*:)#i', $u) ? $u : "./$u";
})((string) (getenv('A3D_LIB_URL') ?: './lib/allinone3d.js')));
define(
    'A3D_DEFAULT_MODEL',
    getenv('A3D_DEFAULT_MODEL')
        ?: 'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/Fox/glTF-Binary/Fox.glb'
);
/** Largest model accepted by upload.php (bytes). Keep it below upload_max_filesize / post_max_size. */
define('A3D_MAX_MODEL_BYTES', (int) (getenv('A3D_MAX_MODEL_BYTES') ?: 50 * 1024 * 1024));
/**
 * Password for editor.php. Plain text or a password_hash() result. When empty, editor.php opens for
 * everyone (demo mode, with a warning on the page): set it before the site is public.
 */
define('A3D_EDITOR_PASSWORD', (string) (getenv('A3D_EDITOR_PASSWORD') ?: ''));

function a3d_pdo(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO(
            getenv('A3D_DSN') ?: 'mysql:host=127.0.0.1;dbname=site;charset=utf8mb4',
            getenv('A3D_DB_USER') ?: 'root',
            getenv('A3D_DB_PASS') ?: '',
            [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
        );
    }
    return $pdo;
}

/** Session cookie that scripts cannot read and other sites cannot send along with a POST. */
function a3d_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $https = ($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off';
    session_set_cookie_params(['httponly' => true, 'samesite' => 'Lax', 'secure' => $https, 'path' => '/']);
    session_start();
}

/**
 * Who may change data (add / update / delete / upload). Visitors only read (action=cell).
 * editor.php sets the flag after the password check; replace this with your own login if you have one.
 */
function a3d_can_edit(): bool
{
    a3d_session();
    return !empty($_SESSION['allinone3d_editor']);
}

/** Checks a password against A3D_EDITOR_PASSWORD (plain text or password_hash()). */
function a3d_password_ok(string $given): bool
{
    $want = A3D_EDITOR_PASSWORD;
    if ($want === '') return true;
    if (preg_match('/^\$(2y|2a|argon2i|argon2id)\$/', $want)) return password_verify($given, $want);
    return hash_equals($want, $given);
}

function a3d_json(int $status, $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
