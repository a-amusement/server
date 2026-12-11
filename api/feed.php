<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';
require_once dirname(__DIR__) . '/includes/layout.php';

// Older posts for the feed and for a profile page. Read only, so guests may call it too.
$viewer = current_user();
$before = trim((string) ($_GET['before'] ?? ''));
$username = trim((string) ($_GET['user'] ?? ''));

// The cursor is "<created_at>|<id>" of the last post on the page.
$beforeCreatedAt = null;
$beforeId = null;
if ($before !== '') {
    $parts = explode('|', $before, 2);
    if (count($parts) === 2 && $parts[0] !== '' && ctype_digit($parts[1])) {
        $beforeCreatedAt = $parts[0];
        $beforeId = (int) $parts[1];
    }
}

$userId = null;
if ($username !== '') {
    $stmt = db()->prepare('SELECT id FROM users WHERE username = :username');
    $stmt->execute(['username' => $username]);
    $found = $stmt->fetchColumn();
    if ($found === false) {
        json_error('User not found.', 404);
    }
    $userId = (int) $found;
}

$page = fetch_post_page($beforeCreatedAt, $beforeId, $userId, $viewer ? (int) $viewer['id'] : null);

ob_start();
foreach ($page['posts'] as $post) {
    render_post_card($post, $viewer);
}
$html = (string) ob_get_clean();

json_response([
    'ok' => true,
    'html' => $html,
    'has_more' => $page['has_more'],
    'next_cursor' => $page['cursor'],
]);
