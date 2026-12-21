<?php
declare(strict_types=1);

use Firebase\JWT\Key;

final class WatchlyLogger
{
    private string $directory;

    public function __construct(string $directory)
    {
        if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
            throw new RuntimeException('Unable to create the backend log directory.');
        }

        $this->directory = rtrim($directory, DIRECTORY_SEPARATOR);
    }

    public function info(string $message): void
    {
        $this->write('info.log', 'INFO', $message);
    }

    public function error(string $message): void
    {
        $this->write('error.log', 'ERROR', $message);
    }

    private function write(string $fileName, string $level, string $message): void
    {
        $line = sprintf("[%s] %s %s%s", date(DATE_ATOM), $level, $message, PHP_EOL);
        $path = $this->directory . DIRECTORY_SEPARATOR . $fileName;

        if (file_put_contents($path, $line, FILE_APPEND | LOCK_EX) === false) {
            error_log(trim($line));
        }
    }
}

final class RequestLogger
{
    public static float $startedAt = 0.0;

    public static function line(string $status, ?array $user = null, string $detail = ''): string
    {
        $method = (string) ($_SERVER['REQUEST_METHOD'] ?? 'CLI');
        $route = (string) ($_SERVER['REQUEST_URI'] ?? '/');
        $elapsed = self::$startedAt > 0
            ? (int) round((microtime(true) - self::$startedAt) * 1000)
            : 0;
        $userId = $user['id'] ?? '-';
        $role = $user['role'] ?? '-';

        return sprintf(
            '%s %s %s %s user=%s role=%s %dms%s',
            $method,
            $route,
            $status,
            $detail,
            $userId,
            $role,
            $elapsed,
            $detail === '' ? '' : ''
        );
    }
}

final class ApiException extends RuntimeException
{
    public function __construct(string $message, public int $statusCode)
    {
        parent::__construct($message);
    }
}

final class AuthMiddleware
{
    public static function user(bool $required = true): ?array
    {
        $header = self::authorizationHeader();
        if ($header === null || !preg_match('/^Bearer\s+(.+)$/i', trim($header), $matches)) {
            if ($required) {
                throw new ApiException('Authentication is required.', 401);
            }

            return null;
        }

        $config = Flight::get('config');
        $secret = (string) ($config['jwt_secret'] ?? '');
        if (strlen($secret) < 32 || $secret === 'CHANGE_THIS_TO_A_LONG_RANDOM_SECRET') {
            throw new ApiException('JWT secret is not configured securely.', 500);
        }

        try {
            $claims = Firebase\JWT\JWT::decode($matches[1], new Key($secret, 'HS256'));
        } catch (Throwable $error) {
            Flight::get('logger')->error(RequestLogger::line('401', null, 'Invalid or expired access token'));
            throw new ApiException('Invalid or expired access token.', 401);
        }

        if (
            ($claims->iss ?? null) !== 'watchly'
            || !isset($claims->sub, $claims->role)
            || !ctype_digit((string) $claims->sub)
            || !is_string($claims->role)
            || $claims->role === ''
        ) {
            throw new ApiException('Invalid access token.', 401);
        }

        return [
            'id' => (int) $claims->sub,
            'role' => (string) $claims->role,
        ];
    }

    public static function requireAdmin(?array $user): void
    {
        if ($user === null) {
            Flight::get('logger')->error(RequestLogger::line('401', null, 'Authentication is required'));
            throw new ApiException('Authentication is required.', 401);
        }
        if ($user['role'] !== 'admin') {
            Flight::get('logger')->error(RequestLogger::line('403', $user, 'Administrator access is required'));
            throw new ApiException('Administrator access is required.', 403);
        }
    }

    public static function requireAnyUser(?array $user): array
    {
        if ($user === null) {
            Flight::get('logger')->error(RequestLogger::line('401', null, 'Authentication is required'));
            throw new ApiException('Authentication is required.', 401);
        }

        return $user;
    }

    public static function role(?array $user, string $requiredRole): void
    {
        $user = self::requireAnyUser($user);
        if ($user['role'] !== $requiredRole) {
            Flight::get('logger')->error(RequestLogger::line('403', $user, 'Required role: ' . $requiredRole));
            throw new ApiException('You do not have permission to perform this action.', 403);
        }
    }

    private static function authorizationHeader(): ?string
    {
        if (function_exists('getallheaders')) {
            foreach (getallheaders() as $name => $value) {
                if (strcasecmp((string) $name, 'Authorization') === 0) {
                    return (string) $value;
                }
            }
        }

        return $_SERVER['HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
            ?? $_SERVER['REDIRECT_REDIRECT_HTTP_AUTHORIZATION']
            ?? getenv('HTTP_AUTHORIZATION')
            ?: null;
    }
}
