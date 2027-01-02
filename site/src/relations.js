// Blocks and mutes. A block removes follows both ways and stops follows and
// replies between the two accounts. A mute only hides content from the muter.

import { nowIso } from './util.js';

/** Relation flags for viewer towards target. */
export async function relationState(env, viewerId, targetId) {
  if (!viewerId || !targetId) return { isBlocking: false, isBlockedBy: false, isMuted: false };
  const v = Number(viewerId);
  const t = Number(targetId);
  const row = await env.DB.prepare(
    `SELECT
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?) AS is_blocking,
       EXISTS (SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?) AS is_blocked_by,
       EXISTS (SELECT 1 FROM mutes WHERE muter_id = ? AND muted_id = ?) AS is_muted`
  )
    .bind(v, t, t, v, v, t)
    .first();
  return {
    isBlocking: Boolean(row && Number(row.is_blocking)),
    isBlockedBy: Boolean(row && Number(row.is_blocked_by)),
    isMuted: Boolean(row && Number(row.is_muted)),
  };
}

/** True when either account blocks the other. */
export async function blockBetween(env, a, b) {
  if (!a || !b || Number(a) === Number(b)) return false;
  const row = await env.DB.prepare(
    `SELECT 1 AS yes FROM blocks
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
     LIMIT 1`
  )
    .bind(Number(a), Number(b), Number(b), Number(a))
    .first();
  return Boolean(row);
}

/** True when viewer blocks the author, blocks the author, or mutes the author. */
export async function isHiddenForViewer(env, viewerId, authorId) {
  if (!viewerId || !authorId) return false;
  if (Number(viewerId) === Number(authorId)) return false;
  const row = await env.DB.prepare(
    `SELECT 1 AS yes FROM (
       SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
       UNION ALL
       SELECT 1 FROM mutes WHERE muter_id = ? AND muted_id = ?
     ) LIMIT 1`
  )
    .bind(Number(viewerId), Number(authorId), Number(authorId), Number(viewerId), Number(viewerId), Number(authorId))
    .first();
  return Boolean(row);
}

/** SQL condition that hides blocked and muted accounts from a viewer. Uses 3 bind values. */
export function hiddenUsersSql(column) {
  return `${column} NOT IN (
    SELECT blocked_id FROM blocks WHERE blocker_id = ?
    UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?
    UNION SELECT muted_id FROM mutes WHERE muter_id = ?
  )`;
}

/** Bind values for hiddenUsersSql(). */
export function hiddenUsersParams(viewerId) {
  const id = Number(viewerId) || 0;
  return [id, id, id];
}

export async function blockUser(env, blockerId, blockedId) {
  const blocker = Number(blockerId);
  const blocked = Number(blockedId);
  const now = nowIso();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)').bind(
      blocker,
      blocked,
      now
    ),
    env.DB.prepare(
      `DELETE FROM follows
       WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`
    ).bind(blocker, blocked, blocked, blocker),
    env.DB.prepare(
      `DELETE FROM notifications
       WHERE (user_id = ? AND actor_id = ?) OR (user_id = ? AND actor_id = ?)`
    ).bind(blocker, blocked, blocked, blocker),
  ]);
}

export async function unblockUser(env, blockerId, blockedId) {
  await env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .bind(Number(blockerId), Number(blockedId))
    .run();
}

export async function muteUser(env, muterId, mutedId) {
  const muter = Number(muterId);
  const muted = Number(mutedId);
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO mutes (muter_id, muted_id, created_at) VALUES (?, ?, ?)').bind(
      muter,
      muted,
      nowIso()
    ),
    env.DB.prepare('DELETE FROM notifications WHERE user_id = ? AND actor_id = ?').bind(muter, muted),
  ]);
}

export async function unmuteUser(env, muterId, mutedId) {
  await env.DB.prepare('DELETE FROM mutes WHERE muter_id = ? AND muted_id = ?')
    .bind(Number(muterId), Number(mutedId))
    .run();
}

async function listRelations(env, userId, table, mine, other) {
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.avatar_path, u.role, u.verified,
            r.created_at AS relation_created_at
     FROM ${table} r
     JOIN users u ON u.id = r.${other}
     WHERE r.${mine} = ? AND u.status <> 'terminated'
     ORDER BY r.created_at DESC, r.id DESC`
  )
    .bind(Number(userId))
    .all();
  return results || [];
}

export async function listBlocked(env, userId) {
  return listRelations(env, userId, 'blocks', 'blocker_id', 'blocked_id');
}

export async function listMuted(env, userId) {
  return listRelations(env, userId, 'mutes', 'muter_id', 'muted_id');
}
