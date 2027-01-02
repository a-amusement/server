// Search queries shared by the search page and the public API.

import { attachPostRefs } from './feed.js';
import { hiddenUsersSql, hiddenUsersParams } from './relations.js';

const MAX_QUERY_LENGTH = 100;

/** Collapse spaces and cap the length. */
export function cleanQuery(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, MAX_QUERY_LENGTH).join('');
}

/** The length of the query before it is capped, for API validation. */
export function queryLength(raw) {
  return [...String(raw || '').replace(/\s+/g, ' ').trim()].length;
}

/** Escape LIKE wildcards. Queries use ! as the escape character. */
export function escapeLike(value) {
  return String(value).replace(/!/g, '!!').replace(/%/g, '!%').replace(/_/g, '!_');
}

export async function searchUsers(env, query, limit = 20, viewerId = null) {
  const size = Math.max(1, Math.min(100, Math.trunc(Number(limit)) || 20));
  const pattern = `%${escapeLike(query)}%`;
  const prefix = `${escapeLike(query)}%`;
  const params = [Number(viewerId) || 0];
  let hiddenClause = '';
  if (viewerId) {
    hiddenClause = ` AND ${hiddenUsersSql('users.id')}`;
    params.push(...hiddenUsersParams(viewerId));
  }
  params.push(pattern, pattern, pattern, query, prefix, query, prefix, size);
  const { results } = await env.DB.prepare(
    `SELECT id, username, display_name, bio, avatar_path, role, verified, created_at,
            (SELECT COUNT(*) FROM follows WHERE following_id = users.id) AS followers,
            (SELECT COUNT(*) FROM follows WHERE follower_id = users.id) AS following,
            EXISTS (SELECT 1 FROM follows WHERE follower_id = ? AND following_id = users.id) AS is_following
     FROM users
     WHERE status <> 'terminated'${hiddenClause}
       AND (lower(username) LIKE lower(?) ESCAPE '!'
        OR lower(display_name) LIKE lower(?) ESCAPE '!'
        OR lower(bio) LIKE lower(?) ESCAPE '!')
     ORDER BY CASE
       WHEN lower(username) = lower(?) THEN 0
       WHEN lower(username) LIKE lower(?) ESCAPE '!' THEN 1
       WHEN lower(display_name) = lower(?) THEN 2
       WHEN lower(display_name) LIKE lower(?) ESCAPE '!' THEN 3
       ELSE 4
     END, username ASC
     LIMIT ?`
  )
    .bind(...params)
    .all();

  return (results || []).map((row) => ({
    id: Number(row.id),
    username: row.username,
    display_name: row.display_name,
    bio: row.bio,
    avatar_path: row.avatar_path,
    role: row.role,
    verified: Boolean(Number(row.verified)),
    followers: Number(row.followers || 0),
    following: Number(row.following || 0),
    is_following: Boolean(Number(row.is_following)),
    created_at: row.created_at,
  }));
}

export async function searchPosts(
  env,
  { query, limit = 30, beforeCreatedAt = null, beforeId = null, viewerId = null, mediaOnly = false } = {}
) {
  const size = Math.max(1, Math.min(100, Math.trunc(Number(limit)) || 30));
  const pattern = `%${escapeLike(query)}%`;
  const params = [];

  let viewerColumn = ', 0 AS liked, 0 AS reposted';
  if (viewerId) {
    viewerColumn = `,
      (SELECT COUNT(*) FROM likes lv WHERE lv.post_id = p.id AND lv.user_id = ?) AS liked,
      (SELECT COUNT(*) FROM posts rv WHERE rv.repost_of_id = p.id AND rv.user_id = ?) AS reposted`;
    params.push(viewerId, viewerId);
  }

  const where = [
    'p.repost_of_id IS NULL',
    `(lower(p.content) LIKE lower(?) ESCAPE '!'
      OR lower(u.username) LIKE lower(?) ESCAPE '!'
      OR lower(u.display_name) LIKE lower(?) ESCAPE '!')`,
  ];
  params.push(pattern, pattern, pattern);

  if (viewerId) {
    where.push(hiddenUsersSql('u.id'));
    params.push(...hiddenUsersParams(viewerId));
  }

  if (mediaOnly) {
    where.push("p.image_path <> ''");
  }
  if (beforeCreatedAt !== null && beforeId !== null) {
    where.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    params.push(beforeCreatedAt, beforeCreatedAt, beforeId);
  }

  const sql = `
    SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
           p.repost_of_id, p.quote_post_id,
           u.username, u.display_name, u.avatar_path, u.role, u.verified,
           (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
           (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments,
           (SELECT COUNT(*) FROM posts rp WHERE rp.repost_of_id = p.id) AS reposts
           ${viewerColumn}
    FROM posts p
    JOIN users u ON u.id = p.user_id
    WHERE ${where.join(' AND ')}
    ORDER BY p.created_at DESC, p.id DESC LIMIT ${size}`;

  const { results } = await env.DB.prepare(sql)
    .bind(...params)
    .all();

  const rows = (results || []).map((post) => ({
    ...post,
    id: Number(post.id),
    user_id: Number(post.user_id),
    likes: Number(post.likes),
    comments: Number(post.comments),
    reposts: Number(post.reposts || 0),
    liked: Boolean(Number(post.liked)),
    reposted: Boolean(Number(post.reposted)),
    repost_of_id: post.repost_of_id ? Number(post.repost_of_id) : 0,
    quote_post_id: post.quote_post_id ? Number(post.quote_post_id) : 0,
  }));
  await attachPostRefs(env, rows, viewerId);
  return rows;
}

export async function searchPostPage(
  env,
  { query, limit = 30, beforeCreatedAt = null, beforeId = null, viewerId = null, mediaOnly = false } = {}
) {
  const posts = await searchPosts(env, {
    query,
    limit: limit + 1,
    beforeCreatedAt,
    beforeId,
    viewerId,
    mediaOnly,
  });
  const hasMore = posts.length > limit;
  if (hasMore) posts.pop();
  const last = posts.length ? posts[posts.length - 1] : null;
  return {
    posts,
    hasMore,
    cursor: last ? `${last.created_at}|${last.id}` : '',
  };
}
