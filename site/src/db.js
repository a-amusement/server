// Database setup for D1 (SQLite). Tables are created on the first request of each
// isolate, so a new preview or production database works with no extra step.

import { ensureImport } from './seed.js';
import { DEFAULT_CARDS } from './cards.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    avatar_path TEXT NOT NULL DEFAULT '',
    banner_path TEXT NOT NULL DEFAULT '',
    verified INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
    status TEXT NOT NULL DEFAULT 'active',
    status_reason TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
    repost_of_id INTEGER,
    quote_post_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE (post_id, user_id)
  )`,
  // One row for each follow. A user follows another user at most once.
  `CREATE TABLE IF NOT EXISTS follows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE (follower_id, following_id),
    CHECK (follower_id <> following_id)
  )`,
  // Blocks stop follows and replies between two accounts. Mutes only hide content.
  `CREATE TABLE IF NOT EXISTS blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
  )`,
  `CREATE TABLE IF NOT EXISTS mutes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    muter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    muted_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    UNIQUE (muter_id, muted_id),
    CHECK (muter_id <> muted_id)
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    csrf TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  )`,
  // Applies the old PostgreSQL data once; see seed.js.
  `CREATE TABLE IF NOT EXISTS imports (
    name TEXT PRIMARY KEY,
    imported_at TEXT NOT NULL
  )`,
  // One Freebuff account per a-amusement account, and the other way round.
  `CREATE TABLE IF NOT EXISTS freebuff_links (
    sub TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    linked_at TEXT NOT NULL
  )`,
  // Tokens for the public API. Only the SHA-256 hash of a token is stored.
  `CREATE TABLE IF NOT EXISTS api_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_used_at TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id)',
  // Fixed-window request counters for the public API rate limit.
  `CREATE TABLE IF NOT EXISTS api_rate (
    key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
  )`,
  // Feature cards on the landing page, managed from the Admin page.
  `CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    icon TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    visible INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  // Reports from users on a post or a comment. An admin or moderator resolves them.
  `CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'dismissed')),
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TEXT,
    created_at TEXT NOT NULL,
    CHECK (post_id IS NOT NULL OR comment_id IS NOT NULL)
  )`,
  // Appeals from terminated accounts. An admin accepts or denies each one.
  `CREATE TABLE IF NOT EXISTS appeals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'denied')),
    resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    resolved_at TEXT,
    created_at TEXT NOT NULL
  )`,
  // Site-wide settings, such as the temporary signup switch.
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  )`,
  // Notifications for new posts, likes and comments. The bell and the API read this table.
  `CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
    comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'new_post',
    read_at TEXT,
    created_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id, read_at)',
  'CREATE INDEX IF NOT EXISTS idx_notifications_post ON notifications(post_id)',
  'CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_reports_post_id ON reports(post_id)',
  'CREATE INDEX IF NOT EXISTS idx_reports_comment_id ON reports(comment_id)',
  'CREATE INDEX IF NOT EXISTS idx_appeals_user ON appeals(user_id, id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals(status, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id)',
  'CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_comments_post_id ON comments(post_id)',
  'CREATE INDEX IF NOT EXISTS idx_likes_post_id ON likes(post_id)',
  'CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_blocks_blocker ON blocks(blocker_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks(blocked_id)',
  'CREATE INDEX IF NOT EXISTS idx_mutes_muter ON mutes(muter_id, created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_mutes_muted ON mutes(muted_id)',
];

let ready = null;

// Add the default landing cards one time. The marker in "imports" keeps a
// second request, or an admin who deleted every card, from adding them again.
async function ensureCards(env) {
  const marker = 'cards-v1';
  const now = new Date().toISOString();
  const statements = DEFAULT_CARDS.map((card, index) =>
    env.DB.prepare(
      `INSERT INTO cards (icon, title, body, sort_order, visible, created_at, updated_at)
       SELECT ?, ?, ?, ?, 1, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM imports WHERE name = ?)`
    ).bind(card.icon, card.title, card.body, (index + 1) * 10, now, now, marker)
  );
  statements.push(
    env.DB.prepare('INSERT OR IGNORE INTO imports (name, imported_at) VALUES (?, ?)').bind(marker, now)
  );
  await env.DB.batch(statements);
}

// Older databases have no users.status, status_reason, banner_path or verified column yet. Add them once.
async function ensureUserColumns(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(users)').all();
  const names = new Set((results || []).map((col) => col.name));
  const missing = [];
  if (!names.has('status')) missing.push("status TEXT NOT NULL DEFAULT 'active'");
  if (!names.has('status_reason')) missing.push("status_reason TEXT NOT NULL DEFAULT ''");
  if (!names.has('banner_path')) missing.push("banner_path TEXT NOT NULL DEFAULT ''");
  if (!names.has('verified')) missing.push('verified INTEGER NOT NULL DEFAULT 0');
  for (const column of missing) {
    try {
      await env.DB.prepare(`ALTER TABLE users ADD COLUMN ${column}`).run();
    } catch (err) {
      // Another request may have added the column first.
      if (!/duplicate column/i.test(String(err && err.message))) throw err;
    }
  }
}

// Older databases have no repost or quote columns yet. Add them once.
async function ensurePostColumns(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(posts)').all();
  const names = new Set((results || []).map((col) => col.name));
  const missing = [];
  if (!names.has('repost_of_id')) missing.push('repost_of_id INTEGER');
  if (!names.has('quote_post_id')) missing.push('quote_post_id INTEGER');
  for (const column of missing) {
    try {
      await env.DB.prepare(`ALTER TABLE posts ADD COLUMN ${column}`).run();
    } catch (err) {
      // Another request may have added the column first.
      if (!/duplicate column/i.test(String(err && err.message))) throw err;
    }
  }
  // One repost for each user and post. A repost row holds only the link.
  await env.DB.batch([
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_posts_repost_of_id ON posts(repost_of_id)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_posts_quote_post_id ON posts(quote_post_id)'),
    env.DB.prepare(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_posts_repost_unique ON posts(user_id, repost_of_id) WHERE repost_of_id IS NOT NULL'
    ),
  ]);
}

// Older databases have no comment link on notifications yet. Add it once.
async function ensureNotificationColumns(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(notifications)').all();
  const names = new Set((results || []).map((col) => col.name));
  if (!names.has('comment_id')) {
    try {
      await env.DB.prepare(
        'ALTER TABLE notifications ADD COLUMN comment_id INTEGER REFERENCES comments(id) ON DELETE CASCADE'
      ).run();
    } catch (err) {
      // Another request may have added the column first.
      if (!/duplicate column/i.test(String(err && err.message))) throw err;
    }
  }
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_notifications_comment ON notifications(comment_id)').run();
}

export function ensureSchema(env) {
  if (ready === null) {
    ready = (async () => {
      await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
      await ensureUserColumns(env);
      await ensurePostColumns(env);
      await ensureNotificationColumns(env);
      await ensureImport(env);
      await ensureCards(env);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
