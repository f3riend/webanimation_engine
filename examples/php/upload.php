<?php
/**
 * Model upload endpoint for the editor's `uploadModel` option.
 *
 * The editor always sends ONE self-contained .glb (a .gltf with its .bin / textures, an .obj with its .mtl,
 * or a .zip are packed in the browser first), so this script only stores a single file.
 *
 * Request: POST multipart/form-data, field "file". Response: {"url": "uploads/models/<name>.glb"}
 */
declare(strict_types=1);

require __DIR__ . '/config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') a3d_json(405, ['error' => 'POST only']);
if (!a3d_can_edit()) a3d_json(403, ['error' => 'not allowed']);

/** "64M" → bytes (php.ini size notation). */
function a3d_ini_bytes(string $v): int
{
    $n = (int) $v;
    switch (strtolower(substr(trim($v), -1))) {
        case 'g': return $n * 1024 ** 3;
        case 'm': return $n * 1024 ** 2;
        case 'k': return $n * 1024;
        default:  return $n;
    }
}

$limits = 'upload_max_filesize=' . ini_get('upload_max_filesize') . ', post_max_size=' . ini_get('post_max_size');
// a body larger than post_max_size arrives as an empty $_FILES: say why instead of "no file"
$postMax = a3d_ini_bytes((string) ini_get('post_max_size'));
if ($postMax > 0 && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $postMax) {
    a3d_json(413, ['error' => "file larger than the server allows ($limits). Raise both values in php.ini or .user.ini."]);
}
$f = $_FILES['file'] ?? null;
$code = $f['error'] ?? UPLOAD_ERR_NO_FILE;
if ($code === UPLOAD_ERR_INI_SIZE || $code === UPLOAD_ERR_FORM_SIZE) {
    a3d_json(413, ['error' => "file larger than the server allows ($limits). Raise both values in php.ini or .user.ini."]);
}
if ($code !== UPLOAD_ERR_OK) {
    $why = [
        UPLOAD_ERR_PARTIAL    => 'the upload was interrupted',
        UPLOAD_ERR_NO_FILE    => 'no file was sent (form field "file")',
        UPLOAD_ERR_NO_TMP_DIR => 'the server has no temporary folder (upload_tmp_dir)',
        UPLOAD_ERR_CANT_WRITE => 'the server could not write the temporary file',
        UPLOAD_ERR_EXTENSION  => 'a PHP extension stopped the upload',
    ][$code] ?? "error code $code";
    a3d_json(400, ['error' => "upload failed: $why"]);
}
if ($f['size'] > A3D_MAX_MODEL_BYTES) {
    a3d_json(413, ['error' => 'file larger than A3D_MAX_MODEL_BYTES (' . A3D_MAX_MODEL_BYTES . ' bytes)']);
}

// a GLB starts with the bytes "glTF" followed by version 2
$head = file_get_contents($f['tmp_name'], false, null, 0, 8);
if ($head === false || substr($head, 0, 4) !== 'glTF' || unpack('V', substr($head, 4, 4))[1] !== 2) {
    a3d_json(415, ['error' => 'not a GLB file']);
}

if (!is_dir(A3D_UPLOAD_DIR) && !mkdir(A3D_UPLOAD_DIR, 0755, true)) {
    a3d_json(500, ['error' => 'cannot create upload folder']);
}
// never trust the client's file name: random name, fixed extension
$name = bin2hex(random_bytes(16)) . '.glb';
if (!move_uploaded_file($f['tmp_name'], A3D_UPLOAD_DIR . '/' . $name)) {
    a3d_json(500, ['error' => 'cannot store file']);
}
a3d_json(200, ['url' => rtrim(A3D_UPLOAD_URL, '/') . '/' . $name]);
