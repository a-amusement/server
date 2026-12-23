// Notifications for new posts. The web page polls /api/notifications.php and
// the public API serves /api/v1/notifications from the same table.

import { nowIso } from './util.js';

const MAX_LIMIT = 50;

/**
 * Makes one notification for every active user except the author.
 * A failed notification must never stop a post.
 */
export async function notifyNewPost(env, actorId, postId) {
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (user_id, actor_id, post_id, kind, created_at)
       SELECT u.id, ?, ?, 'new_post', ?
       FROM users u
       WHERE u.id <> ? AND u.status = 'active'`
    )
      .bind(Number(actorId), Number(postId), nowIso(), Number(actorId))
      .run();
  } catch (err) {
    console.error('notification insert failed', err && err.message ? err.message : err);
  }
}

export async function unreadCount(env, userId) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL')
    .bind(Number(userId))
    .first();
  return Number(row ? row.n : 0);
}

/**
 * Notifications for one user, newest first. With after > 0, only rows with a
 * higher id. Returns the rows and latest_id, the highest id seen so far.
 */
export async function listNotifications(env, userId, { after = 0, limit = 20 } = {}) {
  const size = Math.max(1, Math.min(MAX_LIMIT, Math.trunc(Number(limit)) || 20));
  const afterId = Math.max(0, Math.trunc(Number(after)) || 0);
  const params = [Number(userId)];
  let sql = `
    SELECT n.id, n.post_id, n.kind, n.read_at, n.created_at,
           a.username, a.display_name, a.avatar_path,
           p.content, p.image_path, p.created_at AS post_created_at
    FROM notifications n
    JOIN users a ON a.id = n.actor_id
    JOIN posts p ON p.id = n.post_id
    WHERE n.user_id = ?`;
  if (afterId > 0) {
    sql += ' AND n.id > ?';
    params.push(afterId);
  }
  sql += ` ORDER BY n.id DESC LIMIT ${size}`;

  const { results } = await env.DB.prepare(sql)
    .bind(...params)
    .all();
  const rows = results || [];
  return {
    notifications: rows,
    latest_id: rows.length ? Number(rows[0].id) : afterId,
  };
}
