<?php
declare(strict_types=1);

const FEED_PAGE_SIZE = 30;

function app_config(): array
{
    static $config = null;
    if ($config === null) {
        $path = dirname(__DIR__) . '/config.php';
        if (!is_file($path)) {
            throw new RuntimeException('Missing config.php. Copy config.example.php and fill in your database credentials.');
        }
        $config = require $path;
    }
    return $config;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $db = app_config()['db'];
        $dsn = sprintf(
            'pgsql:host=%s;port=%d;dbname=%s',
            $db['host'],
            (int) $db['port'],
            $db['name']
        );
        $pdo = new PDO($dsn, $db['user'], $db['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }
    return $pdo;
}

function start_session(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
        session_set_cookie_params([
            'path' => '/',
            'httponly' => true,
            'samesite' => 'Lax',
            'secure' => $https,
        ]);
        session_start();
    }
}

function current_user(): ?array
{
    start_session();
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    $sessionId = (int) $_SESSION['user_id'];
    $cached = $GLOBALS['aa_current_user'] ?? null;
    if (is_array($cached) && ($cached['id'] ?? null) === $sessionId) {
        return $cached['user'];
    }
    $stmt = db()->prepare('SELECT id, username, email, display_name, bio, avatar_path, role, theme, created_at FROM users WHERE id = :id');
    $stmt->execute(['id' => $sessionId]);
    $user = $stmt->fetch() ?: null;
    if (!$user) {
        unset($_SESSION['user_id']);
    }
    $GLOBALS['aa_current_user'] = ['id' => $sessionId, 'user' => $user];
    return $user;
}

/** Drop the cached user row so the next current_user() call reads fresh data. */
function refresh_current_user(): void
{
    unset($GLOBALS['aa_current_user']);
}

function user_has_role(array $user, string ...$roles): bool
{
    return in_array($user['role'] ?? 'user', $roles, true);
}

function is_admin(?array $user = null): bool
{
    $user = $user ?? current_user();
    return $user && user_has_role($user, 'admin');
}

function is_moderator(?array $user = null): bool
{
    $user = $user ?? current_user();
    return $user && user_has_role($user, 'admin', 'moderator');
}

function require_admin(): array
{
    $user = require_login();
    if (!is_admin($user)) {
        http_response_code(403);
        exit('Forbidden');
    }
    return $user;
}

function require_moderator(): array
{
    $user = require_login();
    if (!is_moderator($user)) {
        http_response_code(403);
        exit('Forbidden');
    }
    return $user;
}

function require_login(): array
{
    $user = current_user();
    if (!$user) {
        header('Location: /login.php');
        exit;
    }
    return $user;
}

function require_login_api(): array
{
    $user = current_user();
    if (!$user) {
        json_error('Authentication required.', 401);
    }
    return $user;
}

function is_post(): bool
{
    return ($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST';
}

function json_response(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

function json_error(string $message, int $status = 400): never
{
    json_response(['ok' => false, 'error' => $message], $status);
}

function e(?string $value): string
{
    return htmlspecialchars($value ?? '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function csrf_token(): string
{
    start_session();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function csrf_field(): string
{
    return '<input type="hidden" name="_csrf" value="' . e(csrf_token()) . '">';
}

function csrf_valid(): bool
{
    start_session();
    $sent = $_POST['_csrf'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    $known = $_SESSION['csrf_token'] ?? '';
    return is_string($sent) && $known !== '' && hash_equals($known, $sent);
}

function require_csrf(): void
{
    if (csrf_valid()) {
        return;
    }
    $isApi = isset($_SERVER['HTTP_X_CSRF_TOKEN'])
        || str_starts_with($_SERVER['REQUEST_URI'] ?? '', '/api/');
    if ($isApi) {
        json_error('Your session expired. Reload the page and try again.', 419);
    }
    http_response_code(419);
    exit('Your session expired or the form token is missing. Go back, reload the page and try again.');
}

function time_ago(string $datetime): string
{
    $time = strtotime($datetime);
    if ($time === false) {
        return $datetime;
    }
    $diff = time() - $time;
    if ($diff < 60) {
        return 'just now';
    }
    if ($diff < 3600) {
        $m = (int) floor($diff / 60);
        return $m . 'm';
    }
    if ($diff < 86400) {
        $h = (int) floor($diff / 3600);
        return $h . 'h';
    }
    if ($diff < 604800) {
        $d = (int) floor($diff / 86400);
        return $d . 'd';
    }
    return date('M j, Y', $time);
}

function avatar_url(?array $user): string
{
    if (!$user || empty($user['avatar_path'])) {
        return '/assets/img/default-avatar.svg';
    }
    return '/' . ltrim($user['avatar_path'], '/');
}

/** The default picture, drawn inline so it reads the theme colours of the page. */
function default_avatar_html(string $class = 'avatar'): string
{
    return '<svg class="' . e($class) . '" viewBox="0 0 64 64" aria-hidden="true" focusable="false">'
        . '<circle cx="32" cy="32" r="32" fill="var(--surface-2)"/>'
        . '<circle cx="32" cy="26" r="10" fill="var(--muted)"/>'
        . '<ellipse cx="32" cy="50" rx="18" ry="12" fill="var(--muted)"/>'
        . '</svg>';
}

/** Avatar markup: the uploaded picture, or the theme-aware default. */
function avatar_html(?array $user, string $class = 'avatar'): string
{
    $path = trim((string) ($user['avatar_path'] ?? ''));
    if ($path === '') {
        return default_avatar_html($class);
    }
    return '<img src="' . e('/' . ltrim($path, '/')) . '" alt="" class="' . e($class) . '">';
}

function post_image_url(?string $path): ?string
{
    if (!$path) {
        return null;
    }
    return '/' . ltrim($path, '/');
}

function ini_bytes(string $value): int
{
    $value = trim($value);
    if ($value === '') {
        return 0;
    }
    $unit = strtolower(substr($value, -1));
    $number = (int) $value;
    return match ($unit) {
        'g' => $number * 1073741824,
        'm' => $number * 1048576,
        'k' => $number * 1024,
        default => $number,
    };
}

/** The largest file the app accepts: its own limit, or the PHP limit, whichever is smaller. */
function upload_limit_bytes(): int
{
    $appLimit = (int) app_config()['app']['upload_max_bytes'];
    $phpLimit = ini_bytes((string) ini_get('upload_max_filesize'));
    return $phpLimit > 0 ? min($appLimit, $phpLimit) : $appLimit;
}

function save_upload(array $file, string $subdir, array $allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']): string
{
    $error = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    $limit = upload_limit_bytes();
    $maxMb = max(1, (int) round($limit / 1048576));
    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
        throw new InvalidArgumentException('File is too large (max ' . $maxMb . ' MB).');
    }
    if ($error !== UPLOAD_ERR_OK) {
        throw new InvalidArgumentException('Upload failed. Please try again.');
    }
    if (($file['size'] ?? 0) > $limit) {
        throw new InvalidArgumentException('File is too large (max ' . $maxMb . ' MB).');
    }
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($file['tmp_name']) ?: '';
    if (!in_array($mime, $allowedTypes, true)) {
        throw new InvalidArgumentException('Unsupported image type.');
    }
    $ext = match ($mime) {
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/gif' => 'gif',
        'image/webp' => 'webp',
        default => 'bin',
    };
    $dir = dirname(__DIR__) . '/uploads/' . trim($subdir, '/');
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
        throw new RuntimeException('Could not create upload directory.');
    }
    $filename = bin2hex(random_bytes(16)) . '.' . $ext;
    $dest = $dir . '/' . $filename;
    if (!move_uploaded_file($file['tmp_name'], $dest)) {
        throw new RuntimeException('Could not save uploaded file.');
    }
    return 'uploads/' . trim($subdir, '/') . '/' . $filename;
}

function post_stats(int $postId, ?int $viewerId = null): array
{
    $pdo = db();
    $likes = (int) $pdo->query("SELECT COUNT(*) FROM likes WHERE post_id = {$postId}")->fetchColumn();
    $comments = (int) $pdo->query("SELECT COUNT(*) FROM comments WHERE post_id = {$postId}")->fetchColumn();

    $liked = false;
    if ($viewerId) {
        $stmt = $pdo->prepare('SELECT 1 FROM likes WHERE post_id = :post_id AND user_id = :user_id');
        $stmt->execute(['post_id' => $postId, 'user_id' => $viewerId]);
        $liked = (bool) $stmt->fetchColumn();
    }

    return compact('likes', 'comments', 'liked');
}

/** One page of the feed, newest first, plus whether older posts exist and the cursor for the next page. */
function fetch_post_page(?string $beforeCreatedAt = null, ?int $beforeId = null, ?int $userId = null, ?int $viewerId = null): array
{
    // One extra row tells us whether another page exists.
    $posts = fetch_posts(FEED_PAGE_SIZE + 1, $beforeCreatedAt, $beforeId, $userId, $viewerId);
    $hasMore = count($posts) > FEED_PAGE_SIZE;
    if ($hasMore) {
        array_pop($posts);
    }
    $last = $posts ? $posts[count($posts) - 1] : null;
    return [
        'posts' => $posts,
        'has_more' => $hasMore,
        'cursor' => $last ? post_cursor($last) : '',
    ];
}

/** Cursor for the last post on a page: its time and its id, so the next page starts after it. */
function post_cursor(array $post): string
{
    return $post['created_at'] . '|' . (int) $post['id'];
}

function fetch_posts(int $limit = FEED_PAGE_SIZE, ?string $beforeCreatedAt = null, ?int $beforeId = null, ?int $userId = null, ?int $viewerId = null): array
{
    $limit = max(1, min(100, $limit));
    $params = [];

    $viewerColumns = ', 0 AS liked';
    if ($viewerId) {
        $viewerColumns = ',
               (SELECT COUNT(*) FROM likes lv WHERE lv.post_id = p.id AND lv.user_id = :viewer_like) AS liked';
        $params['viewer_like'] = $viewerId;
    }

    $sql = '
        SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
               u.username, u.display_name, u.avatar_path, u.role,
               (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
               (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments'
        . $viewerColumns . '
        FROM posts p
        JOIN users u ON u.id = p.user_id
    ';
    $where = [];
    if ($userId) {
        $where[] = 'p.user_id = :user_id';
        $params['user_id'] = $userId;
    }
    // Older posts than the last one on the page. The cursor holds that post's time and id,
    // so pages stay stable when posts are added or deleted, and when ids do not follow time.
    if ($beforeCreatedAt !== null && $beforeId !== null) {
        $where[] = '(p.created_at, p.id) < (CAST(:before_created_at AS timestamptz), :before_id)';
        $params['before_created_at'] = $beforeCreatedAt;
        $params['before_id'] = $beforeId;
    }
    if ($where) {
        $sql .= ' WHERE ' . implode(' AND ', $where);
    }
    // The id breaks ties, so posts with the same timestamp keep one order.
    $sql .= ' ORDER BY p.created_at DESC, p.id DESC LIMIT ' . $limit;

    $stmt = db()->prepare($sql);
    foreach ($params as $key => $value) {
        $stmt->bindValue(':' . $key, $value, is_int($value) ? PDO::PARAM_INT : PDO::PARAM_STR);
    }
    $stmt->execute();
    $posts = $stmt->fetchAll();

    foreach ($posts as &$post) {
        $post['likes'] = (int) $post['likes'];
        $post['comments'] = (int) $post['comments'];
        $post['liked'] = (bool) (int) $post['liked'];
    }
    unset($post);

    return $posts;
}
