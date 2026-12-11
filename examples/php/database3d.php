<?php
/**
 * Storage endpoint for HttpAdapter (new HttpAdapter("/database3d.php")).
 *
 * Request: POST, application/x-www-form-urlencoded
 *   action=cell    bls_id                                                   → row or empty body
 *   action=add     bls_id, site_no, baslik, selected, points, path, hdriPath → stored row
 *   action=update  (same fields as add)                                     → stored row
 *   action=delete  bls_id                                                   → {"ok":true}
 *   action=list    [site_no]                                                → [row, ...]  (for your admin pages)
 *
 * `points` is a JSON string: { "version": 1, "options": {...}, "keyframes": [...] }.
 * Decode it with json_decode($row['points'], true) when you want to reshape or query the scene.
 */
declare(strict_types=1);

require __DIR__ . '/config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    a3d_json(405, ['error' => 'POST only']);
}

$action = (string) ($_POST['action'] ?? '');
$id = trim((string) ($_POST['bls_id'] ?? ''));
$table = A3D_TABLE;

/** Row as the client expects it (all strings, selected "0"/"1"). */
function a3d_row(array $r): array
{
    return [
        'bls_id'   => (string) $r['bls_id'],
        'site_no'  => (string) $r['site_no'],
        'baslik'   => (string) $r['baslik'],
        'selected' => $r['selected'] ? '1' : '0',
        'points'   => (string) $r['points'],
        'path'     => (string) $r['path'],
        'hdriPath' => (string) $r['hdriPath'],
    ];
}

function a3d_find(string $id): ?array
{
    $st = a3d_pdo()->prepare('SELECT * FROM ' . A3D_TABLE . ' WHERE bls_id = ?');
    $st->execute([$id]);
    $r = $st->fetch();
    return $r ? a3d_row($r) : null;
}

try {
    switch ($action) {
        case 'cell':
            if ($id === '') a3d_json(400, ['error' => 'bls_id required']);
            $row = a3d_find($id);
            if ($row === null) {
                http_response_code(200); // empty body = "not stored yet"
                exit;
            }
            a3d_json(200, $row);

        case 'list':
            if (!a3d_can_edit()) a3d_json(403, ['error' => 'not allowed']); // admin pages only
            $site = (string) ($_POST['site_no'] ?? '');
            $st = $site === ''
                ? a3d_pdo()->query("SELECT * FROM $table ORDER BY bls_id")
                : a3d_pdo()->prepare("SELECT * FROM $table WHERE site_no = ? ORDER BY bls_id");
            if ($site !== '') $st->execute([$site]);
            a3d_json(200, array_map('a3d_row', $st->fetchAll()));

        case 'add':
        case 'update':
            if (!a3d_can_edit()) a3d_json(403, ['error' => 'not allowed']);
            if ($id === '' || strlen($id) > 64) a3d_json(400, ['error' => 'invalid bls_id']);
            $points = (string) ($_POST['points'] ?? '');
            $scene = json_decode($points, true);
            if (!is_array($scene) || !isset($scene['keyframes']) || !is_array($scene['keyframes'])) {
                a3d_json(400, ['error' => 'points must be the scene JSON']);
            }
            // Your own processing can go here, e.g. copying keyframe data into other tables:
            //   foreach ($scene['keyframes'] as $kf) { $kf['progress']; $kf['box']; $kf['camera']; ... }
            $values = [
                ':id'     => $id,
                ':site'   => (string) ($_POST['site_no'] ?? '1'),
                ':title'  => (string) ($_POST['baslik'] ?? ''),
                ':sel'    => ($_POST['selected'] ?? '0') === '1' ? 1 : 0,
                ':points' => $points,
                ':path'   => (string) ($_POST['path'] ?? ''),
                ':hdri'   => (string) ($_POST['hdriPath'] ?? ''),
            ];
            // "update if it exists, else insert" in plain SQL: works on MySQL, MariaDB, SQLite and PostgreSQL
            $pdo = a3d_pdo();
            $pdo->beginTransaction();
            $exists = $pdo->prepare("SELECT 1 FROM $table WHERE bls_id = ?");
            $exists->execute([$id]);
            $st = $pdo->prepare($exists->fetchColumn() !== false
                ? "UPDATE $table SET site_no = :site, baslik = :title, selected = :sel, points = :points,
                     path = :path, hdriPath = :hdri WHERE bls_id = :id"
                : "INSERT INTO $table (bls_id, site_no, baslik, selected, points, path, hdriPath)
                     VALUES (:id, :site, :title, :sel, :points, :path, :hdri)");
            $st->execute($values);
            $pdo->commit();
            a3d_json(200, a3d_find($id));

        case 'delete':
            if (!a3d_can_edit()) a3d_json(403, ['error' => 'not allowed']);
            if ($id === '') a3d_json(400, ['error' => 'bls_id required']);
            a3d_pdo()->prepare("DELETE FROM $table WHERE bls_id = ?")->execute([$id]);
            a3d_json(200, ['ok' => true]);

        default:
            a3d_json(400, ['error' => 'unknown action']);
    }
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) $pdo->rollBack();
    error_log('allinone3d: ' . $e->getMessage());
    a3d_json(500, ['error' => 'server error']);
}
