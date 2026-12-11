<?php
declare(strict_types=1);

/**
 * One-time setup: creates tables from schema.sql.
 * Run via CLI: php setup.php
 * Or visit /setup.php once in the browser, then delete this file.
 */

require_once __DIR__ . '/includes/bootstrap.php';

header('Content-Type: text/plain; charset=utf-8');

// Run setup only on an empty database. After that, use the CLI or delete this file.
$cli = PHP_SAPI === 'cli';
try {
    $userCount = (int) db()->query('SELECT COUNT(*) FROM users')->fetchColumn();
} catch (Throwable $e) {
    $userCount = 0; // The users table does not exist yet.
}
if (!$cli && $userCount > 0) {
    http_response_code(403);
    echo "Setup already ran. Delete setup.php from the server.\n";
    exit(1);
}

try {
    $sql = file_get_contents(__DIR__ . '/schema.sql');
    if ($sql === false) {
        throw new RuntimeException('Could not read schema.sql');
    }
    db()->exec($sql);

    echo "Database schema applied successfully.\n";
    echo "Register at /register.php, then make yourself an admin from psql:\n";
    echo "  UPDATE users SET role = 'admin' WHERE username = 'your-username';\n";
    echo "Delete setup.php from the server when you are done.\n";
} catch (Throwable $e) {
    http_response_code(500);
    echo "Setup failed: " . $e->getMessage() . "\n";
    exit(1);
}
