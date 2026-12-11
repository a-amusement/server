<?php
declare(strict_types=1);

// Copy this file to config.php and fill in your own values.
// config.php is gitignored, because it holds the database password.

return [
    'db' => [
        'host' => 'localhost',
        'port' => 5432,
        'name' => 'aamusement',
        'user' => 'aamusement_user',
        'password' => 'change-me',
    ],
    'app' => [
        'name' => 'a-amusement',
        'url' => '',
        'upload_max_bytes' => 5 * 1024 * 1024,
    ],
];
