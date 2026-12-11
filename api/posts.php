<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/includes/bootstrap.php';

$user = require_login_api();

if (!is_post()) {
    json_error('Method not allowed', 405);
}

require_csrf();

$content = trim($_POST['content'] ?? '');
$hasImage = !empty($_FILES['image']['name']);

// PHP drops the whole request when the body is over post_max_size, so $_POST and $_FILES are empty.
$postMax = ini_bytes((string) ini_get('post_max_size'));
if ($content === '' && !$hasImage && $postMax > 0 && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > $postMax) {
    json_error('Upload failed. The file is larger than the server accepts.');
}

if ($content === '' && !$hasImage) {
    json_error('Add text or a photo.');
}
if (mb_strlen($content) > 2000) {
    json_error('Post is too long (max 2000 characters).');
}

$imagePath = '';
if ($hasImage) {
    try {
        $imagePath = save_upload($_FILES['image'], 'posts');
    } catch (Throwable $e) {
        json_error($e->getMessage());
    }
}

$stmt = db()->prepare('INSERT INTO posts (user_id, content, image_path) VALUES (:user_id, :content, :image_path) RETURNING id');
$stmt->execute([
    'user_id' => $user['id'],
    'content' => $content,
    'image_path' => $imagePath,
]);
$postId = (int) $stmt->fetchColumn();

json_response(['ok' => true, 'post_id' => $postId]);
