<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

$user = require_login_api();

if (!is_post()) {
    json_error('Method not allowed', 405);
}

require_csrf();

$input = json_decode(file_get_contents('php://input') ?: '{}', true) ?: [];
$postId = (int) ($input['post_id'] ?? 0);
if ($postId <= 0) {
    json_error('Invalid post.');
}

$stmt = db()->prepare('SELECT user_id FROM posts WHERE id = :id');
$stmt->execute(['id' => $postId]);
$ownerId = $stmt->fetchColumn();
if ($ownerId === false) {
    json_error('Post not found.', 404);
}

// The owner can delete their own post. Moderators and admins can delete any post.
if ((int) $ownerId !== (int) $user['id'] && !is_moderator($user)) {
    json_error('You can only delete your own posts.', 403);
}

$del = db()->prepare('DELETE FROM posts WHERE id = :id');
$del->execute(['id' => $postId]);

json_response(['ok' => true]);
