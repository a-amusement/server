// Public JSON API, version 1, for custom clients (scripts, apps, bots).
// Clients sign in with a personal token: Authorization: Bearer aa_<hex>.
// The same code serves preview and production. See pages/api-docs.js.

import { nowIso, avatarUrl, bannerUrl, postImageUrl, verifiedBadgeType } from './util.js';
import { fetchPosts, postCursor, attachPostRefs, deletePostTree, resolvePostTarget } from './feed.js';
import { saveUpload } from './uploads.js';
import { postBlock, addPost } from './limits.js';
import { followCounts, followState, followUser, unfollowUser, listFollowers, listFollowing } from './follows.js';
import {
  blockBetween,
  blockUser,
  unblockUser,
  muteUser,
  unmuteUser,
  isHiddenForViewer,
  hiddenUsersSql,
  hiddenUsersParams,
} from './relations.js';
import { cleanQuery, queryLength, searchUsers, searchPostPage } from './search.js';
import { getTrends, TREND_WINDOW_DAYS } from './trends.js';
import {
  notifyNewPost,
  notifyLike,
  removeLikeNotification,
  notifyComment,
  removeCommentNotification,
  listNotifications,
  unreadCount,
} from './notifications.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

// One client gets this many requests in each minute. A token and an IP address
// each have their own count, so two scripts on one network do not block each other.
const RATE_LIMIT = 60;
const RATE_WINDOW = 60;

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS,
    },
  });
}

function fail(message, status = 400, code = '') {
  const body = { ok: false, error: message };
  if (code) body.code = code;
  return reply(body, status);
}

/** A token is shown once. Only its SHA-256 hash is stored. */
export async function hashToken(token) {
  const bytes = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The user behind the Authorization header, or null. */
export async function userForToken(env, request) {
  const header = String(request.headers.get('Authorization') || '');
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return null;
  const token = match[1];
  if (!token.startsWith('aa_') || token.length < 20) return null;

  const hash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT t.id AS token_id, t.last_used_at, u.id, u.username, u.email, u.display_name, u.bio,
            u.avatar_path, u.banner_path, u.role, u.verified, u.created_at
     FROM api_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND u.status = 'active'`
  )
    .bind(hash)
    .first();
  if (!row) return null;

  const user = {
    id: Number(row.id),
    username: row.username,
    email: row.email,
    display_name: row.display_name,
    bio: row.bio,
    avatar_path: row.avatar_path,
    banner_path: row.banner_path,
    role: row.role,
    verified: Boolean(Number(row.verified)),
    created_at: row.created_at,
  };

  // One write per token per hour is enough for a "last used" mark.
  const staleBefore = new Date(Date.now() - 3600 * 1000).toISOString();
  if (!row.last_used_at || row.last_used_at < staleBefore) {
    await env.DB.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?')
      .bind(nowIso(), row.token_id)
      .run();
  }

  return { tokenId: Number(row.token_id), user };
}

function publicUser(user, base, extra = {}) {
  return {
    username: user.username,
    display_name: user.display_name || user.username,
    bio: user.bio || '',
    avatar_url: avatarUrl(user),
    banner_url: user.banner_path ? bannerUrl(user) : null,
    role: user.role,
    verified: Boolean(Number(user.verified)),
    verified_badge: verifiedBadgeType(user),
    followers: Number(user.followers || 0),
    following: Number(user.following || 0),
    is_following: Boolean(Number(user.is_following)),
    created_at: user.created_at,
    profile_url: `${base}/profile.php?u=${encodeURIComponent(user.username)}`,
    ...extra,
  };
}

function publicPost(post, base, depth = 0) {
  if (post.repost_of && depth === 0) {
    return {
      ...publicPost(post.repost_of, base, 1),
      reposted_by: {
        username: post.username,
        display_name: post.display_name || post.username,
        role: post.role,
        verified: Boolean(Number(post.verified)),
        verified_badge: verifiedBadgeType(post),
        avatar_url: avatarUrl({ avatar_path: post.avatar_path }),
        profile_url: `${base}/profile.php?u=${encodeURIComponent(post.username)}`,
      },
      reposted_at: post.created_at,
    };
  }
  return {
    id: post.id,
    content: post.content,
    image_url: post.image_path ? `${base}${postImageUrl(post.image_path)}` : null,
    created_at: post.created_at,
    url: `${base}/post.php?id=${post.id}`,
    author: {
      username: post.username,
      display_name: post.display_name || post.username,
      role: post.role,
      verified: Boolean(Number(post.verified)),
      verified_badge: verifiedBadgeType(post),
      avatar_url: avatarUrl({ avatar_path: post.avatar_path }),
      profile_url: `${base}/profile.php?u=${encodeURIComponent(post.username)}`,
    },
    likes: post.likes,
    comments: post.comments,
    liked: Boolean(post.liked),
    reposts: Number(post.reposts || 0),
    reposted: Boolean(post.reposted),
    quote: depth < 1 && post.quote ? publicPost(post.quote, base, depth + 1) : null,
  };
}

async function readInput(request) {
  const type = String(request.headers.get('Content-Type') || '').toLowerCase();
  if (type.includes('multipart/form-data')) {
    try {
      const form = await request.formData();
      return { fields: form, text: (name) => String(form.get(name) || '').trim() };
    } catch {
      return { fields: null, text: () => '' };
    }
  }
  let data = {};
  try {
    data = (await request.json()) || {};
  } catch {
    data = {};
  }
  if (typeof data !== 'object' || data === null) data = {};
  return { fields: null, text: (name) => String(data[name] === undefined ? '' : data[name]).trim() };
}

async function findPost(env, postId, viewerId = null) {
  const row = await env.DB.prepare(
    `SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
            p.repost_of_id, p.quote_post_id,
            u.username, u.display_name, u.avatar_path, u.role, u.verified,
            (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments,
            (SELECT COUNT(*) FROM posts rp WHERE rp.repost_of_id = p.id) AS reposts
     FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`
  )
    .bind(postId)
    .first();
  if (!row) return null;
  if (viewerId) {
    if (await isHiddenForViewer(env, viewerId, Number(row.user_id))) return null;
    if (row.repost_of_id) {
      const source = await env.DB.prepare('SELECT user_id FROM posts WHERE id = ?')
        .bind(Number(row.repost_of_id))
        .first();
      if (!source || (await isHiddenForViewer(env, viewerId, Number(source.user_id)))) return null;
    }
  }
  const post = {
    ...row,
    id: Number(row.id),
    user_id: Number(row.user_id),
    likes: Number(row.likes),
    comments: Number(row.comments),
    reposts: Number(row.reposts),
    liked: false,
    reposted: false,
    repost_of_id: row.repost_of_id ? Number(row.repost_of_id) : 0,
    quote_post_id: row.quote_post_id ? Number(row.quote_post_id) : 0,
  };
  await attachPostRefs(env, [post], viewerId);
  if (viewerId) {
    const actionId = post.repost_of_id || post.id;
    const likeRow = await env.DB.prepare('SELECT 1 AS yes FROM likes WHERE post_id = ? AND user_id = ?')
      .bind(actionId, viewerId)
      .first();
    const repostRow = await env.DB.prepare('SELECT 1 AS yes FROM posts WHERE repost_of_id = ? AND user_id = ?')
      .bind(actionId, viewerId)
      .first();
    post.liked = Boolean(likeRow);
    post.reposted = Boolean(repostRow);
  }
  return post;
}

function parsePostId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

function decodeCursor(value) {
  const text = String(value || '').trim();
  const sep = text.indexOf('|');
  if (sep <= 0) return { beforeCreatedAt: null, beforeId: null };
  const time = text.slice(0, sep);
  const idText = text.slice(sep + 1);
  if (!/^\d+$/.test(idText)) return { beforeCreatedAt: null, beforeId: null };
  return { beforeCreatedAt: time, beforeId: Number(idText) };
}

async function userByName(env, username) {
  return env.DB.prepare(
    "SELECT id, username, display_name, bio, avatar_path, banner_path, role, verified, created_at FROM users WHERE lower(username) = lower(?) AND status <> 'terminated'"
  )
    .bind(username)
    .first();
}

function clientKey(request, who) {
  if (who) return `token:${who.tokenId}`;
  const ip = String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '')
    .split(',')[0]
    .trim();
  return `ip:${ip || 'unknown'}`;
}

/** Count this request for its key and window. One row per key. */
async function countRequest(env, key, windowStart) {
  const row = await env.DB.prepare(
    `INSERT INTO api_rate (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN api_rate.window_start = excluded.window_start THEN api_rate.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`
  )
    .bind(key, windowStart)
    .first();
  return row ? Number(row.count) : 1;
}

function limitHeaders(count, resetAt) {
  return {
    'X-RateLimit-Limit': String(RATE_LIMIT),
    'X-RateLimit-Remaining': String(Math.max(0, RATE_LIMIT - count)),
    'X-RateLimit-Reset': String(resetAt),
  };
}

/** The public API, with a rate limit for each token or client address. */
export async function handleApiV1(request, env, url) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS });
  }

  const who = await userForToken(env, request);
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = nowSec - (nowSec % RATE_WINDOW);
  const resetAt = windowStart + RATE_WINDOW;

  let count = 0;
  try {
    count = await countRequest(env, clientKey(request, who), windowStart);
  } catch {
    // If the counter cannot be read, the API still answers.
    count = 0;
  }

  if (count > RATE_LIMIT) {
    const wait = Math.max(1, resetAt - nowSec);
    return new Response(
      JSON.stringify({
        ok: false,
        error: `Too many requests. Try again in ${wait} seconds.`,
        code: 'rate_limited',
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Retry-After': String(wait),
          ...limitHeaders(count, resetAt),
          ...CORS,
        },
      }
    );
  }

  const response = await routeApiV1(request, env, url, who);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(limitHeaders(count, resetAt))) {
    headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}

async function routeApiV1(request, env, url, who) {
  const base = new URL(request.url).origin;
  const parts = url.pathname.replace(/^\/api\/v1\/?/, '').split('/').filter(Boolean);
  const method = request.method;

  // GET /api/v1
  if (parts.length === 0 || (parts.length === 1 && parts[0] === 'index')) {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    return reply({
      ok: true,
      name: 'a-amusement API',
      version: 1,
      docs: `${base}/api-docs`,
      authentication: 'Send Authorization: Bearer <token>. Create a token in Settings.',
    });
  }

  // GET /api/v1/me
  if (parts.length === 1 && parts[0] === 'me') {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const posts = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?')
      .bind(who.user.id)
      .first();
    const follow = await followState(env, Number(who.user.id), Number(who.user.id));
    return reply({
      ok: true,
      user: publicUser(who.user, base, { email: who.user.email, posts: Number(posts.n), ...follow }),
    });
  }

  // GET /api/v1/users/<username>
  if (parts.length === 2 && parts[0] === 'users') {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    const user = await userByName(env, parts[1]);
    if (!user) return fail('User not found.', 404, 'not_found');
    const posts = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?')
      .bind(user.id)
      .first();
    const follow = await followState(env, who ? Number(who.user.id) : null, Number(user.id));
    return reply({ ok: true, user: publicUser(user, base, { posts: Number(posts.n), ...follow }) });
  }

  // GET /api/v1/users/<username>/followers or /following
  if (parts.length === 3 && parts[0] === 'users' && (parts[2] === 'followers' || parts[2] === 'following')) {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    const user = await userByName(env, parts[1]);
    if (!user) return fail('User not found.', 404, 'not_found');
    const limitRaw = Number(url.searchParams.get('limit') || 20);
    const limit = Math.max(1, Math.min(100, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
    const viewerId = who ? Number(who.user.id) : null;
    const rows =
      parts[2] === 'followers'
        ? await listFollowers(env, Number(user.id), limit, viewerId)
        : await listFollowing(env, Number(user.id), limit, viewerId);
    return reply({ ok: true, users: rows.map((row) => publicUser(row, base)) });
  }

  // POST or DELETE /api/v1/users/<username>/follow
  if (parts.length === 3 && parts[0] === 'users' && parts[2] === 'follow') {
    if (method !== 'POST' && method !== 'DELETE') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const target = await userByName(env, parts[1]);
    if (!target) return fail('User not found.', 404, 'not_found');
    if (Number(target.id) === Number(who.user.id)) {
      return fail('You cannot follow yourself.', 400, 'invalid_request');
    }
    if (await blockBetween(env, who.user.id, Number(target.id))) {
      return fail('You cannot follow this account.', 403, 'blocked');
    }
    if (method === 'POST') {
      const ok = await followUser(env, who.user.id, Number(target.id));
      if (!ok) return fail('You cannot follow this account.', 403, 'blocked');
    } else {
      await unfollowUser(env, who.user.id, Number(target.id));
    }
    const counts = await followCounts(env, Number(target.id));
    return reply({ ok: true, following: method === 'POST', followers: counts.followers });
  }

  // POST or DELETE /api/v1/users/<username>/block or /mute
  if (parts.length === 3 && parts[0] === 'users' && (parts[2] === 'block' || parts[2] === 'mute')) {
    const kind = parts[2];
    if (method !== 'POST' && method !== 'DELETE') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const target = await userByName(env, parts[1]);
    if (!target) return fail('User not found.', 404, 'not_found');
    if (Number(target.id) === Number(who.user.id)) {
      return fail(`You cannot ${kind} yourself.`, 400, 'invalid_request');
    }
    const active = method === 'POST';
    if (kind === 'block') {
      if (active) await blockUser(env, who.user.id, Number(target.id));
      else await unblockUser(env, who.user.id, Number(target.id));
      return reply({ ok: true, blocked: active });
    }
    if (active) await muteUser(env, who.user.id, Number(target.id));
    else await unmuteUser(env, who.user.id, Number(target.id));
    return reply({ ok: true, muted: active });
  }

  // GET /api/v1/search
  if (parts.length === 1 && parts[0] === 'search') {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    const rawQuery = url.searchParams.get('q') || '';
    const query = cleanQuery(rawQuery);
    if (query === '') return fail('Add a search query in q.', 400, 'invalid_request');
    if (queryLength(rawQuery) > 100) {
      return fail('Search query is too long (max 100 characters).', 400, 'invalid_request');
    }
    const typeRaw = String(url.searchParams.get('type') || 'all').trim().toLowerCase();
    const types = { all: 'all', users: 'users', people: 'users', posts: 'posts', media: 'media' };
    const type = types[typeRaw || 'all'];
    if (!type) return fail('Type must be all, users, posts or media.', 400, 'invalid_request');

    const limitRaw = Number(url.searchParams.get('limit') || 20);
    const limit = Math.max(1, Math.min(100, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
    const cursor = decodeCursor(url.searchParams.get('cursor'));

    let users = [];
    if (type === 'all' || type === 'users') {
      users = await searchUsers(env, query, limit, who ? Number(who.user.id) : null);
    }

    let posts = [];
    let nextCursor = null;
    if (type !== 'users') {
      const page = await searchPostPage(env, {
        query,
        limit,
        beforeCreatedAt: cursor.beforeCreatedAt,
        beforeId: cursor.beforeId,
        viewerId: who ? who.user.id : null,
        mediaOnly: type === 'media',
      });
      posts = page.posts;
      nextCursor = page.hasMore ? page.cursor : null;
    }

    return reply({
      ok: true,
      query,
      users: users.map((user) => publicUser(user, base)),
      posts: posts.map((post) => publicPost(post, base)),
      next_cursor: nextCursor,
    });
  }

  // GET /api/v1/trends
  if (parts.length === 1 && parts[0] === 'trends') {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    const limitRaw = Number(url.searchParams.get('limit') || 10);
    const limit = Math.max(1, Math.min(50, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 10));
    const trends = await getTrends(env, { limit, viewerId: who ? Number(who.user.id) : null });
    return reply({
      ok: true,
      window_days: TREND_WINDOW_DAYS,
      trends: trends.map((trend) => ({
        ...trend,
        url: `${base}/search?q=${encodeURIComponent(trend.query)}`,
      })),
    });
  }

  // /api/v1/posts
  if (parts.length === 1 && parts[0] === 'posts') {
    if (method === 'GET') {
      const limitRaw = Number(url.searchParams.get('limit') || 20);
      const limit = Math.max(1, Math.min(100, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
      const username = String(url.searchParams.get('username') || '').trim();
      const cursor = decodeCursor(url.searchParams.get('cursor'));

      let userId = null;
      if (username !== '') {
        const found = await userByName(env, username);
        if (!found) return fail('User not found.', 404, 'not_found');
        userId = Number(found.id);
      }

      const rows = await fetchPosts(env, {
        limit: limit + 1,
        beforeCreatedAt: cursor.beforeCreatedAt,
        beforeId: cursor.beforeId,
        userId,
        viewerId: who ? who.user.id : null,
      });
      const hasMore = rows.length > limit;
      if (hasMore) rows.pop();
      const last = rows.length ? rows[rows.length - 1] : null;

      return reply({
        ok: true,
        posts: rows.map((post) => publicPost(post, base)),
        next_cursor: hasMore && last ? postCursor(last) : null,
      });
    }

    if (method === 'POST') {
      if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
      const limited = await postBlock(env, who.user.id);
      if (limited) {
        return new Response(
          JSON.stringify({ ok: false, error: limited.error, code: 'rate_limited' }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'Retry-After': String(limited.retryAfter),
              ...CORS,
            },
          }
        );
      }
      const input = await readInput(request);
      const content = input.text('content');
      const file = input.fields ? input.fields.get('image') : null;
      const hasImage = file instanceof File && file.size > 0;
      const quoteField = input.text('quote_post_id');
      let quotePostId = 0;
      if (quoteField !== '') {
        const quoteRaw = parsePostId(quoteField);
        if (!quoteRaw) return fail('Invalid quoted post.', 400, 'invalid_request');
        quotePostId = await resolvePostTarget(env, quoteRaw);
        if (!quotePostId) return fail('Quoted post not found.', 404, 'not_found');
      }

      if (content === '' && !hasImage && !quotePostId) return fail('Add text or a photo.', 400, 'invalid_request');
      if ([...content].length > 2000) return fail('Post is too long (max 2000 characters).', 400, 'invalid_request');

      let imagePath = '';
      if (hasImage) {
        try {
          imagePath = await saveUpload(env, file, 'posts');
        } catch (err) {
          return fail(err.message, 400, 'invalid_image');
        }
      }

      const created = nowIso();
      const row = await env.DB.prepare(
        'INSERT INTO posts (user_id, content, image_path, quote_post_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id'
      )
        .bind(who.user.id, content, imagePath, quotePostId || null, created, created)
        .first();

      await addPost(env, who.user.id);
      await notifyNewPost(env, who.user.id, Number(row.id));
      const post = await findPost(env, Number(row.id), who.user.id);
      return reply({ ok: true, post: publicPost(post, base) }, 201);
    }

    return fail('Method not allowed.', 405, 'method_not_allowed');
  }

  // /api/v1/posts/<id>...
  if (parts.length >= 2 && parts[0] === 'posts') {
    const postId = parsePostId(parts[1]);
    if (!postId) return fail('Invalid post id.', 400, 'invalid_request');
    const post = await findPost(env, postId, who ? who.user.id : null);
    if (!post) return fail('Post not found.', 404, 'not_found');
    const actionId = Number(post.repost_of_id) || postId;

    // GET or DELETE /api/v1/posts/<id>
    if (parts.length === 2) {
      if (method === 'GET') return reply({ ok: true, post: publicPost(post, base) });

      if (method === 'DELETE') {
        if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
        const moderator = who.user.role === 'admin' || who.user.role === 'moderator';
        if (post.user_id !== who.user.id && !moderator) {
          return fail('You can only delete your own posts.', 403, 'forbidden');
        }
        await deletePostTree(env, postId, who.user.id);
        return reply({ ok: true, deleted: true, id: postId });
      }

      return fail('Method not allowed.', 405, 'method_not_allowed');
    }

    // /api/v1/posts/<id>/like
    if (parts.length === 3 && parts[2] === 'like') {
      if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
      const existing = await env.DB.prepare('SELECT id FROM likes WHERE post_id = ? AND user_id = ?')
        .bind(actionId, who.user.id)
        .first();

      let isLiked;
      if (method === 'POST') {
        if (existing) {
          isLiked = true;
        } else {
          await env.DB.prepare('INSERT INTO likes (post_id, user_id, created_at) VALUES (?, ?, ?)')
            .bind(actionId, who.user.id, nowIso())
            .run();
          await notifyLike(env, who.user.id, actionId);
          isLiked = true;
        }
      } else if (method === 'DELETE') {
        if (existing) {
          await env.DB.prepare('DELETE FROM likes WHERE id = ?').bind(existing.id).run();
        }
        await removeLikeNotification(env, who.user.id, actionId);
        isLiked = false;
      } else {
        return fail('Method not allowed.', 405, 'method_not_allowed');
      }

      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?').bind(actionId).first();
      return reply({ ok: true, liked: isLiked, likes: Number(count.n) });
    }

    // /api/v1/posts/<id>/repost
    if (parts.length === 3 && parts[2] === 'repost') {
      if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
      const targetId = await resolvePostTarget(env, postId);
      if (!targetId) return fail('Post not found.', 404, 'not_found');
      const existing = await env.DB.prepare('SELECT id FROM posts WHERE user_id = ? AND repost_of_id = ?')
        .bind(who.user.id, targetId)
        .first();
      let reposted;
      if (method === 'POST') {
        if (!existing) {
          const created = nowIso();
          await env.DB.prepare(
            'INSERT INTO posts (user_id, repost_of_id, created_at, updated_at) VALUES (?, ?, ?, ?)'
          )
            .bind(who.user.id, targetId, created, created)
            .run();
        }
        reposted = true;
      } else if (method === 'DELETE') {
        if (existing) {
          await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(existing.id).run();
        }
        reposted = false;
      } else {
        return fail('Method not allowed.', 405, 'method_not_allowed');
      }
      const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE repost_of_id = ?')
        .bind(targetId)
        .first();
      return reply({ ok: true, post_id: targetId, reposted, reposts: Number(count.n) });
    }

    // /api/v1/posts/<id>/comments
    if (parts.length === 3 && parts[2] === 'comments') {
      if (method === 'GET') {
        const params = [actionId];
        let hiddenClause = '';
        if (who) {
          hiddenClause = ` AND ${hiddenUsersSql('u.id')}`;
          params.push(...hiddenUsersParams(who.user.id));
        }
        const { results } = await env.DB.prepare(
          `SELECT c.id, c.content, c.created_at, u.username, u.display_name, u.avatar_path, u.role, u.verified
           FROM comments c JOIN users u ON u.id = c.user_id
           WHERE c.post_id = ?${hiddenClause} ORDER BY c.created_at ASC`
        )
          .bind(...params)
          .all();
        return reply({
          ok: true,
          comments: (results || []).map((row) => ({
            id: Number(row.id),
            content: row.content,
            created_at: row.created_at,
            author: {
              username: row.username,
              display_name: row.display_name || row.username,
              role: row.role,
              verified: Boolean(Number(row.verified)),
              verified_badge: verifiedBadgeType(row),
              avatar_url: avatarUrl({ avatar_path: row.avatar_path }),
              profile_url: `${base}/profile.php?u=${encodeURIComponent(row.username)}`,
            },
          })),
        });
      }

      if (method === 'POST') {
        if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
        const input = await readInput(request);
        const content = input.text('content');
        if (content === '') return fail('Comment cannot be empty.', 400, 'invalid_request');
        if ([...content].length > 500) return fail('Comment is too long (max 500 characters).', 400, 'invalid_request');

        const created = nowIso();
        const row = await env.DB.prepare(
          'INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?) RETURNING id'
        )
          .bind(actionId, who.user.id, content, created)
          .first();
        await notifyComment(env, who.user.id, actionId, Number(row.id));

        return reply(
          {
            ok: true,
            comment: {
              id: Number(row.id),
              content,
              created_at: created,
              author: {
                username: who.user.username,
                display_name: who.user.display_name || who.user.username,
                role: who.user.role,
                verified: Boolean(Number(who.user.verified)),
                verified_badge: verifiedBadgeType(who.user),
                avatar_url: avatarUrl(who.user),
                profile_url: `${base}/profile.php?u=${encodeURIComponent(who.user.username)}`,
              },
            },
          },
          201
        );
      }

      return fail('Method not allowed.', 405, 'method_not_allowed');
    }
  }

  // GET /api/v1/notifications
  if (parts.length === 1 && parts[0] === 'notifications') {
    if (method !== 'GET') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const limitRaw = Number(url.searchParams.get('limit') || 20);
    const limit = Math.max(1, Math.min(50, Number.isFinite(limitRaw) ? Math.trunc(limitRaw) : 20));
    const afterRaw = Number(url.searchParams.get('after') || 0);
    const after = Number.isFinite(afterRaw) && afterRaw > 0 ? Math.trunc(afterRaw) : 0;
    const list = await listNotifications(env, who.user.id, { after, limit });
    return reply({
      ok: true,
      unread: await unreadCount(env, who.user.id),
      latest_id: list.latest_id,
      notifications: list.notifications.map((row) => {
        const postId = Number(row.post_id);
        const comment = row.comment_id
          ? { id: Number(row.comment_id), content: row.comment_content || '' }
          : null;
        return {
          id: Number(row.id),
          kind: row.kind,
          post_id: postId,
          created_at: row.created_at,
          read: Boolean(row.read_at),
          actor: {
            username: row.username,
            display_name: row.display_name || row.username,
            role: row.role,
            verified: Boolean(Number(row.verified)),
            verified_badge: verifiedBadgeType(row),
            avatar_url: avatarUrl({ avatar_path: row.avatar_path }),
            profile_url: `${base}/profile.php?u=${encodeURIComponent(row.username)}`,
          },
          comment,
          post: {
            id: postId,
            content: row.content || '',
            image_url: row.image_path ? `${base}${postImageUrl(row.image_path)}` : null,
            created_at: row.post_created_at,
            url: `${base}/home#post-${postId}`,
          },
        };
      }),
    });
  }

  // POST /api/v1/notifications/read
  if (parts.length === 2 && parts[0] === 'notifications' && parts[1] === 'read') {
    if (method !== 'POST') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const input = await readInput(request);
    const upTo = Number(input.text('up_to') || 0);
    const now = nowIso();
    if (upTo > 0) {
      await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id <= ?')
        .bind(now, who.user.id, Math.trunc(upTo))
        .run();
    } else {
      await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
        .bind(now, who.user.id)
        .run();
    }
    return reply({ ok: true, unread: await unreadCount(env, who.user.id) });
  }

  // DELETE /api/v1/comments/<id>
  if (parts.length === 2 && parts[0] === 'comments') {
    const commentId = parsePostId(parts[1]);
    if (!commentId) return fail('Invalid comment id.', 400, 'invalid_request');
    const comment = await env.DB.prepare('SELECT id, post_id, user_id FROM comments WHERE id = ?')
      .bind(commentId)
      .first();
    if (!comment) return fail('Comment not found.', 404, 'not_found');
    if (method !== 'DELETE') return fail('Method not allowed.', 405, 'method_not_allowed');
    if (!who) return fail('Authentication required. Send a token in the Authorization header.', 401, 'unauthorized');
    const moderator = who.user.role === 'admin' || who.user.role === 'moderator';
    if (Number(comment.user_id) !== who.user.id && !moderator) {
      return fail('You can only delete your own comments.', 403, 'forbidden');
    }
    await env.DB.prepare(
      "UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ? WHERE status = 'open' AND comment_id = ?"
    )
      .bind(who.user.id, nowIso(), commentId)
      .run();
    await removeCommentNotification(env, commentId);
    await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(commentId).run();
    return reply({ ok: true, deleted: true, id: commentId });
  }

  return fail('Not found.', 404, 'not_found');
}
