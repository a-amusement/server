// Follows: who follows whom. Profiles, the web API and the public API share this.

import { nowIso } from './util.js';
import { blockBetween, hiddenUsersSql, hiddenUsersParams } from './relations.js';

/** Follower and following counts for one account. */
export async function followCounts(env, userId) {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM follows WHERE following_id = ?) AS followers,
       (SELECT COUNT(*) FROM follows WHERE follower_id = ?) AS following`
  )
    .bind(Number(userId), Number(userId))
    .first();
  return { followers: Number(row ? row.followers : 0), following: Number(row ? row.following : 0) };
}

export async function isFollowing(env, followerId, followingId) {
  if (!followerId || !followingId) return false;
  const row = await env.DB.prepare('SELECT 1 AS yes FROM follows WHERE follower_id = ? AND following_id = ?')
    .bind(Number(followerId), Number(followingId))
    .first();
  return Boolean(row);
}

export async function followUser(env, followerId, followingId) {
  if (await blockBetween(env, followerId, followingId)) return false;
  await env.DB.prepare('INSERT OR IGNORE INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)')
    .bind(Number(followerId), Number(followingId), nowIso())
    .run();
  return true;
}

export async function unfollowUser(env, followerId, followingId) {
  await env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?')
    .bind(Number(followerId), Number(followingId))
    .run();
}

/** Counts and the viewer's follow state for one account. */
export async function followState(env, viewerId, targetId) {
  const counts = await followCounts(env, targetId);
  return {
    followers: counts.followers,
    following: counts.following,
    is_following: viewerId ? await isFollowing(env, viewerId, targetId) : false,
  };
}

// User columns with follow counts and whether the viewer follows the row.
const LIST_COLUMNS = `u.id, u.username, u.display_name, u.bio, u.avatar_path, u.role, u.verified, u.created_at,
       (SELECT COUNT(*) FROM follows c WHERE c.following_id = u.id) AS followers,
       (SELECT COUNT(*) FROM follows c WHERE c.follower_id = u.id) AS following,
       EXISTS (SELECT 1 FROM follows v WHERE v.follower_id = ? AND v.following_id = u.id) AS is_following`;

function limitSize(limit, fallback = 50) {
  const n = Math.trunc(Number(limit));
  return Math.max(1, Math.min(100, Number.isFinite(n) && n > 0 ? n : fallback));
}

/** People who follow userId, newest follow first. */
export async function listFollowers(env, userId, limit = 50, viewerId = null) {
  const size = limitSize(limit, 50);
  const params = [Number(viewerId) || 0, Number(userId)];
  let hiddenClause = '';
  if (viewerId) {
    hiddenClause = ` AND ${hiddenUsersSql('u.id')}`;
    params.push(...hiddenUsersParams(viewerId));
  }
  const { results } = await env.DB.prepare(
    `SELECT ${LIST_COLUMNS}
     FROM follows f
     JOIN users u ON u.id = f.follower_id
     WHERE f.following_id = ? AND u.status = 'active'${hiddenClause}
     ORDER BY f.created_at DESC, f.id DESC
     LIMIT ${size}`
  )
    .bind(...params)
    .all();
  return results || [];
}

/** Accounts that userId follows, newest follow first. */
export async function listFollowing(env, userId, limit = 50, viewerId = null) {
  const size = limitSize(limit, 50);
  const params = [Number(viewerId) || 0, Number(userId)];
  let hiddenClause = '';
  if (viewerId) {
    hiddenClause = ` AND ${hiddenUsersSql('u.id')}`;
    params.push(...hiddenUsersParams(viewerId));
  }
  const { results } = await env.DB.prepare(
    `SELECT ${LIST_COLUMNS}
     FROM follows f
     JOIN users u ON u.id = f.following_id
     WHERE f.follower_id = ? AND u.status = 'active'${hiddenClause}
     ORDER BY f.created_at DESC, f.id DESC
     LIMIT ${size}`
  )
    .bind(...params)
    .all();
  return results || [];
}
