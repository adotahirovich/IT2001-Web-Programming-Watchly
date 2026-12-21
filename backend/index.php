<?php
declare(strict_types=1);

require __DIR__ . '/vendor/autoload.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Authorization');
header('Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }
require __DIR__ . '/config/bootstrap.php';

use Flight\Engine;

$scriptDirectory = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? ''));
Flight::set('flight.base_url', $scriptDirectory === '/' ? '' : rtrim($scriptDirectory, '/'));
Flight::set('config', $config);
Flight::set('db', $pdo);
Flight::set('logger', $logger);
RequestLogger::$startedAt = microtime(true);

register_shutdown_function(static function () use ($logger): void {
    $status = (string) Flight::response()->status();
    $user = null;
    try {
        $user = AuthMiddleware::user(false);
    } catch (Throwable) {
        $user = null;
    }

    $logger->info(RequestLogger::line($status, $user));
});

Flight::map('error', static function (Throwable $error) use ($logger): void {
    $logger->error(RequestLogger::line('500', null, 'Unhandled exception: ' . $error->getMessage()));
    Flight::json(['message' => 'An unexpected server error occurred.'], 500);
});

require_once __DIR__ . '/middleware/Middleware.php';
require __DIR__ . '/routes/api.php';

Flight::start();
