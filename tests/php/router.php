<?php
/**
 * Router for `php -S` in the PHP integration tests: serves the test models (/test-assets) from the
 * repository; everything else is the packaged site (deploy/allinone3d-php) as it ships.
 */
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';
if (preg_match('#^/test-assets/#', $path)) {
    $root = realpath(__DIR__ . '/../..');
    $file = realpath($root . $path);
    if ($file === false || strpos($file, $root) !== 0 || !is_file($file)) {
        http_response_code(404);
        return true;
    }
    $types = ['js' => 'text/javascript', 'map' => 'application/json', 'glb' => 'model/gltf-binary', 'hdr' => 'application/octet-stream'];
    header('Content-Type: ' . ($types[pathinfo($file, PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
    readfile($file);
    return true;
}
return false; // the packaged site
