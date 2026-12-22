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
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL DEFAULT '',
    image_path TEXT NOT NULL DEFAULT '',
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
  'CREATE INDEX IF NOT EXISTS idx_posts_user_id ON posts(user_id)',
  'CREATE INDEX IF NOT EXISTS idx_posts_created_at ON posts(created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_comments_post_id ON comments(post_id)',
  'CREATE INDEX IF NOT EXISTS idx_likes_post_id ON likes(post_id)',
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

export function ensureSchema(env) {
  if (ready === null) {
    ready = (async () => {
      await env.DB.batch(SCHEMA.map((sql) => env.DB.prepare(sql)));
      await ensureImport(env);
      await ensureCards(env);
    })().catch((err) => {
      ready = null;
      throw err;
    });
  }
  return ready;
}
