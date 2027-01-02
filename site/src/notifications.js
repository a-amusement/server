// Notifications for new posts, likes and comments. The web page polls
// /api/notifications.php and the public API serves /api/v1/notifications from
// the same table.

import { nowIso } from './util.js';
import { hiddenUsersSql, hiddenUsersParams } from './relations.js';

const MAX_LIMIT = 50;

/**
 * Makes one notification for every active follower of the author.
 * A failed notification must never stop a post.
 */
export async function notifyNewPost(env, actorId, postId) {
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (user_id, actor_id, post_id, kind, created_at)
       SELECT f.follower_id, ?, ?, 'new_post', ?
       FROM follows f
       JOIN users u ON u.id = f.follower_id
       WHERE f.following_id = ? AND u.status = 'active' AND f.follower_id <> ?
         AND NOT EXISTS (SELECT 1 FROM mutes m WHERE m.muter_id = f.follower_id AND m.muted_id = ?)
         AND NOT EXISTS (SELECT 1 FROM blocks b
           WHERE (b.blocker_id = f.follower_id AND b.blocked_id = ?)
              OR (b.blocker_id = ? AND b.blocked_id = f.follower_id))`
    )
      .bind(
        Number(actorId),
        Number(postId),
        nowIso(),
        Number(actorId),
        Number(actorId),
        Number(actorId),
        Number(actorId),
        Number(actorId)
      )
      .run();
  } catch (err) {
    console.error('notification insert failed', err && err.message ? err.message : err);
  }
}

/**
 * Tells the post author about a like. There is only one like for each person
 * and post, so a like replaces any older like notification for the same pair.
 * A failed notification must never stop a like.
 */
export async function notifyLike(env, actorId, postId) {
  try {
    await env.DB.prepare("DELETE FROM notifications WHERE kind = 'like' AND actor_id = ? AND post_id = ?")
      .bind(Number(actorId), Number(postId))
      .run();
    await env.DB.prepare(
      `INSERT INTO notifications (user_id, actor_id, post_id, kind, created_at)
       SELECT p.user_id, ?, p.id, 'like', ?
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND p.user_id <> ? AND u.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM mutes m WHERE m.muter_id = p.user_id AND m.muted_id = ?)
         AND NOT EXISTS (SELECT 1 FROM blocks b
           WHERE (b.blocker_id = p.user_id AND b.blocked_id = ?)
              OR (b.blocker_id = ? AND b.blocked_id = p.user_id))`
    )
      .bind(Number(actorId), nowIso(), Number(postId), Number(actorId), Number(actorId), Number(actorId), Number(actorId))
      .run();
  } catch (err) {
    console.error('like notification failed', err && err.message ? err.message : err);
  }
}

export async function removeLikeNotification(env, actorId, postId) {
  try {
    await env.DB.prepare("DELETE FROM notifications WHERE kind = 'like' AND actor_id = ? AND post_id = ?")
      .bind(Number(actorId), Number(postId))
      .run();
  } catch (err) {
    console.error('like notification delete failed', err && err.message ? err.message : err);
  }
}

/**
 * Tells the post author about a comment. A failed notification must never stop
 * a comment.
 */
export async function notifyComment(env, actorId, postId, commentId) {
  try {
    await env.DB.prepare(
      `INSERT INTO notifications (user_id, actor_id, post_id, comment_id, kind, created_at)
       SELECT p.user_id, ?, p.id, ?, 'comment', ?
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND p.user_id <> ? AND u.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM mutes m WHERE m.muter_id = p.user_id AND m.muted_id = ?)
         AND NOT EXISTS (SELECT 1 FROM blocks b
           WHERE (b.blocker_id = p.user_id AND b.blocked_id = ?)
              OR (b.blocker_id = ? AND b.blocked_id = p.user_id))`
    )
      .bind(
        Number(actorId),
        Number(commentId),
        nowIso(),
        Number(postId),
        Number(actorId),
        Number(actorId),
        Number(actorId),
        Number(actorId)
      )
      .run();
  } catch (err) {
    console.error('comment notification failed', err && err.message ? err.message : err);
  }
}

export async function removeCommentNotification(env, commentId) {
  try {
    await env.DB.prepare("DELETE FROM notifications WHERE kind = 'comment' AND comment_id = ?")
      .bind(Number(commentId))
      .run();
  } catch (err) {
    console.error('comment notification delete failed', err && err.message ? err.message : err);
  }
}

export async function unreadCount(env, userId) {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM notifications n
     WHERE n.user_id = ? AND n.read_at IS NULL AND ${hiddenUsersSql('n.actor_id')}`
  )
    .bind(Number(userId), ...hiddenUsersParams(userId))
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
  const params = [Number(userId), ...hiddenUsersParams(userId)];
  let sql = `
    SELECT n.id, n.post_id, n.comment_id, n.kind, n.read_at, n.created_at,
           a.username, a.display_name, a.avatar_path, a.verified, a.role,
           p.content, p.image_path, p.created_at AS post_created_at,
           c.content AS comment_content
    FROM notifications n
    JOIN users a ON a.id = n.actor_id
    JOIN posts p ON p.id = n.post_id
    LEFT JOIN comments c ON c.id = n.comment_id
    WHERE n.user_id = ? AND ${hiddenUsersSql('a.id')}`;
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
