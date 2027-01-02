// JSON endpoints, the same paths and replies as the PHP api/ folder.

import { json, jsonError, e, nl2br, timeAgo, avatarUrl, postImageUrl, nowIso, verifiedBadgeType } from './util.js';
import { csrfValid, isModerator } from './auth.js';
import { fetchPostPage, postStats, renderPostCard, resolvePostTarget, deletePostTree } from './feed.js';
import { saveUpload } from './uploads.js';
import { postBlock, addPost } from './limits.js';
import {
  notifyNewPost,
  notifyLike,
  removeLikeNotification,
  notifyComment,
  removeCommentNotification,
  listNotifications,
  unreadCount,
} from './notifications.js';
import { followCounts, isFollowing, followUser, unfollowUser } from './follows.js';
import {
  blockBetween,
  blockUser,
  unblockUser,
  muteUser,
  unmuteUser,
  relationState,
  isHiddenForViewer,
  hiddenUsersSql,
  hiddenUsersParams,
} from './relations.js';

function requireLoginApi(session) {
  if (!session.user) {
    return jsonError('Authentication required.', 401);
  }
  return null;
}

async function readJson(request) {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

async function postExists(env, postId) {
  const row = await env.DB.prepare('SELECT 1 AS yes FROM posts WHERE id = ?').bind(postId).first();
  return Boolean(row);
}

async function postsApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;

  const form = await request.formData();
  if (!csrfValid(request, session, form)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const limited = await postBlock(env, session.user.id);
  if (limited) {
    const res = jsonError(limited.error, 429);
    res.headers.set('Retry-After', String(limited.retryAfter));
    return res;
  }

  const content = String(form.get('content') || '').trim();
  const file = form.get('image');
  const hasImage = file instanceof File && file.size > 0;
  const quoteField = String(form.get('quote_post_id') || '').trim();
  let quotePostId = 0;
  if (quoteField !== '') {
    const quoteRaw = Number(quoteField);
    if (!Number.isInteger(quoteRaw) || quoteRaw <= 0) return jsonError('Invalid quoted post.');
    quotePostId = await resolvePostTarget(env, quoteRaw);
    if (!quotePostId) return jsonError('Quoted post not found.', 404);
  }

  if (content === '' && !hasImage && !quotePostId) {
    return jsonError('Add text or a photo.');
  }
  if ([...content].length > 2000) {
    return jsonError('Post is too long (max 2000 characters).');
  }

  let imagePath = '';
  if (hasImage) {
    try {
      imagePath = await saveUpload(env, file, 'posts');
    } catch (err) {
      return jsonError(err.message);
    }
  }

  const created = nowIso();
  const row = await env.DB.prepare(
    'INSERT INTO posts (user_id, content, image_path, quote_post_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id'
  )
    .bind(session.user.id, content, imagePath, quotePostId || null, created, created)
    .first();

  await addPost(env, session.user.id);
  await notifyNewPost(env, session.user.id, Number(row.id));
  return json({ ok: true, post_id: Number(row.id) });
}

async function commentsApi(request, env, url, session) {
  if (request.method === 'POST') {
    const denied = requireLoginApi(session);
    if (denied) return denied;
    const input = await readJson(request);
    if (!csrfValid(request, session, null)) {
      return jsonError('Your session expired. Reload the page and try again.', 419);
    }
    const content = String(input.content || '').trim();
    const rawPostId = Number(input.post_id || 0);
    if (!rawPostId || rawPostId <= 0) return jsonError('Invalid post.');
    if (content === '') return jsonError('Comment cannot be empty.');
    if ([...content].length > 500) return jsonError('Comment is too long.');
    const postId = await resolvePostTarget(env, rawPostId);
    if (!postId) return jsonError('Post not found.', 404);
    const postRow = await env.DB.prepare('SELECT user_id FROM posts WHERE id = ?').bind(postId).first();
    if (!postRow) return jsonError('Post not found.', 404);
    if (await blockBetween(env, session.user.id, postRow.user_id)) {
      return jsonError('You cannot reply to this account.', 403);
    }
    if (await isHiddenForViewer(env, session.user.id, postRow.user_id)) {
      return jsonError('Post not found.', 404);
    }

    const created = nowIso();
    const row = await env.DB.prepare(
      'INSERT INTO comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?) RETURNING id, created_at'
    )
      .bind(postId, session.user.id, content, created)
      .first();
    await notifyComment(env, session.user.id, postId, Number(row.id));
    const stats = await postStats(env, postId, Number(session.user.id));

    return json({
      ok: true,
      comments: stats.comments,
      comment: {
        id: Number(row.id),
        username: session.user.username,
        display_name: session.user.display_name,
        verified: Boolean(Number(session.user.verified)),
        verified_badge: verifiedBadgeType(session.user),
        role: session.user.role,
        content,
        avatar_url: avatarUrl(session.user),
        time_ago: timeAgo(row.created_at),
        can_delete: true,
        can_report: false,
      },
    });
  }

  const rawPostId = Number(url.searchParams.get('post_id') || 0);
  if (!rawPostId || rawPostId <= 0) return jsonError('Invalid post.');
  const postId = await resolvePostTarget(env, rawPostId);
  if (!postId) return json({ ok: true, comments: [] });
  const postRow = await env.DB.prepare('SELECT user_id FROM posts WHERE id = ?').bind(postId).first();
  if (!postRow) return json({ ok: true, comments: [] });
  const viewer = session.user;
  if (viewer && (await isHiddenForViewer(env, viewer.id, postRow.user_id))) {
    return json({ ok: true, comments: [] });
  }

  const params = [postId];
  let hiddenClause = '';
  if (viewer) {
    hiddenClause = ` AND ${hiddenUsersSql('u.id')}`;
    params.push(...hiddenUsersParams(viewer.id));
  }
  const { results } = await env.DB.prepare(
    `SELECT c.id, c.user_id, c.content, c.created_at, u.username, u.display_name, u.avatar_path, u.verified, u.role
     FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.post_id = ?${hiddenClause}
     ORDER BY c.created_at ASC`
  )
    .bind(...params)
    .all();
  return json({
    ok: true,
    comments: (results || []).map((row) => ({
      id: Number(row.id),
      username: row.username,
      display_name: row.display_name,
      verified: Boolean(Number(row.verified)),
      verified_badge: verifiedBadgeType(row),
      role: row.role,
      content: row.content,
      avatar_url: avatarUrl({ avatar_path: row.avatar_path }),
      time_ago: timeAgo(row.created_at),
      can_delete: Boolean(viewer && (Number(viewer.id) === Number(row.user_id) || isModerator(viewer))),
      can_report: Boolean(viewer && Number(viewer.id) !== Number(row.user_id)),
    })),
  });
}

async function likeApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const rawPostId = Number(input.post_id || 0);
  if (!rawPostId || rawPostId <= 0) return jsonError('Invalid post.');
  const postId = await resolvePostTarget(env, rawPostId);
  if (!postId) return jsonError('Post not found.', 404);

  const existing = await env.DB.prepare('SELECT id FROM likes WHERE post_id = ? AND user_id = ?')
    .bind(postId, session.user.id)
    .first();

  let liked;
  if (existing) {
    await env.DB.prepare('DELETE FROM likes WHERE id = ?').bind(existing.id).run();
    await removeLikeNotification(env, session.user.id, postId);
    liked = false;
  } else {
    await env.DB.prepare('INSERT INTO likes (post_id, user_id, created_at) VALUES (?, ?, ?)')
      .bind(postId, session.user.id, nowIso())
      .run();
    await notifyLike(env, session.user.id, postId);
    liked = true;
  }

  const stats = await postStats(env, postId, Number(session.user.id));
  return json({ ok: true, liked, likes: stats.likes });
}

async function followApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const username = String(input.username || '').trim();
  if (username === '') return jsonError('Pick a user to follow.');
  const target = await env.DB.prepare('SELECT id, status FROM users WHERE lower(username) = lower(?)')
    .bind(username)
    .first();
  if (!target || target.status === 'terminated') return jsonError('User not found.', 404);
  if (Number(target.id) === Number(session.user.id)) return jsonError('You cannot follow yourself.');
  if (await blockBetween(env, session.user.id, target.id)) {
    return jsonError('You cannot follow this account.', 403);
  }

  const following = await isFollowing(env, session.user.id, target.id);
  if (following) {
    await unfollowUser(env, session.user.id, target.id);
  } else {
    const ok = await followUser(env, session.user.id, target.id);
    if (!ok) return jsonError('You cannot follow this account.', 403);
  }
  const counts = await followCounts(env, target.id);
  return json({ ok: true, following: !following, followers: counts.followers });
}

async function relationApi(request, env, session, kind) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const username = String(input.username || '').trim();
  if (username === '') return jsonError(kind === 'block' ? 'Pick a user to block.' : 'Pick a user to mute.');
  const target = await env.DB.prepare('SELECT id, status FROM users WHERE lower(username) = lower(?)')
    .bind(username)
    .first();
  if (!target || target.status === 'terminated') return jsonError('User not found.', 404);
  if (Number(target.id) === Number(session.user.id)) {
    return jsonError(`You cannot ${kind} yourself.`, 400);
  }

  const state = await relationState(env, session.user.id, target.id);
  if (kind === 'block') {
    if (state.isBlocking) {
      await unblockUser(env, session.user.id, target.id);
      return json({ ok: true, blocked: false });
    }
    await blockUser(env, session.user.id, target.id);
    return json({ ok: true, blocked: true });
  }
  if (state.isMuted) {
    await unmuteUser(env, session.user.id, target.id);
    return json({ ok: true, muted: false });
  }
  await muteUser(env, session.user.id, target.id);
  return json({ ok: true, muted: true });
}

async function themeApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const theme = input.theme;
  if (!['light', 'dark', 'system'].includes(theme)) {
    return jsonError('Invalid theme.');
  }
  await env.DB.prepare('UPDATE users SET theme = ?, updated_at = ? WHERE id = ?')
    .bind(theme, nowIso(), session.user.id)
    .run();
  return json({ ok: true, theme });
}

async function deletePostApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const postId = Number(input.post_id || 0);
  if (!postId || postId <= 0) return jsonError('Invalid post.');

  const post = await env.DB.prepare('SELECT user_id FROM posts WHERE id = ?').bind(postId).first();
  if (!post) return jsonError('Post not found.', 404);

  // The owner can delete their own post. Moderators and admins can delete any post.
  if (Number(post.user_id) !== Number(session.user.id) && !isModerator(session.user)) {
    return jsonError('You can only delete your own posts.', 403);
  }

  await deletePostTree(env, postId, session.user.id);
  return json({ ok: true });
}

async function repostApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const rawPostId = Number(input.post_id || 0);
  if (!rawPostId || rawPostId <= 0) return jsonError('Invalid post.');
  const postId = await resolvePostTarget(env, rawPostId);
  if (!postId) return jsonError('Post not found.', 404);

  const existing = await env.DB.prepare('SELECT id FROM posts WHERE user_id = ? AND repost_of_id = ?')
    .bind(session.user.id, postId)
    .first();
  let reposted;
  if (existing) {
    await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(existing.id).run();
    reposted = false;
  } else {
    const created = nowIso();
    await env.DB.prepare(
      'INSERT INTO posts (user_id, repost_of_id, created_at, updated_at) VALUES (?, ?, ?, ?)'
    )
      .bind(session.user.id, postId, created, created)
      .run();
    reposted = true;
  }
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE repost_of_id = ?')
    .bind(postId)
    .first();
  return json({ ok: true, reposted, reposts: Number(count.n) });
}

async function feedApi(request, env, url, session) {
  // Read only, so guests may call it too.
  const before = String(url.searchParams.get('before') || '').trim();
  const username = String(url.searchParams.get('user') || '').trim();

  let beforeCreatedAt = null;
  let beforeId = null;
  if (before !== '') {
    const sep = before.indexOf('|');
    if (sep > 0) {
      const time = before.slice(0, sep);
      const idText = before.slice(sep + 1);
      if (/^\d+$/.test(idText)) {
        beforeCreatedAt = time;
        beforeId = Number(idText);
      }
    }
  }

  let userId = null;
  if (username !== '') {
    const found = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
    if (!found) return jsonError('User not found.', 404);
    userId = Number(found.id);
  }

  const page = await fetchPostPage(env, {
    beforeCreatedAt,
    beforeId,
    userId,
    viewerId: session.user ? Number(session.user.id) : null,
  });

  return json({
    ok: true,
    html: page.posts.map((post) => renderPostCard(post, session.user)).join('\n'),
    has_more: page.hasMore,
    next_cursor: page.cursor,
  });
}

async function deleteCommentApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const commentId = Number(input.comment_id || 0);
  if (!commentId || commentId <= 0) return jsonError('Invalid comment.');

  const comment = await env.DB.prepare('SELECT id, post_id, user_id FROM comments WHERE id = ?')
    .bind(commentId)
    .first();
  if (!comment) return jsonError('Comment not found.', 404);

  // The author can delete their own comment. Moderators and admins can delete any comment.
  if (Number(comment.user_id) !== Number(session.user.id) && !isModerator(session.user)) {
    return jsonError('You can only delete your own comments.', 403);
  }

  await env.DB.prepare(
    "UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ? WHERE status = 'open' AND comment_id = ?"
  )
    .bind(session.user.id, nowIso(), commentId)
    .run();
  await removeCommentNotification(env, commentId);
  await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(commentId).run();

  const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE post_id = ?')
    .bind(comment.post_id)
    .first();
  return json({ ok: true, comments: Number(left.n) });
}

async function reportApi(request, env, session) {
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const denied = requireLoginApi(session);
  if (denied) return denied;
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }

  let postId = Number(input.post_id || 0);
  const commentId = Number(input.comment_id || 0);
  const reason = String(input.reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if ((postId <= 0 && commentId <= 0) || (postId > 0 && commentId > 0)) {
    return jsonError('Pick a post or a comment to report.');
  }

  let target;
  if (postId > 0) {
    postId = await resolvePostTarget(env, postId);
    if (!postId) return jsonError('Post not found.', 404);
    target = await env.DB.prepare('SELECT user_id FROM posts WHERE id = ?').bind(postId).first();
    if (!target) return jsonError('Post not found.', 404);
  } else {
    target = await env.DB.prepare('SELECT user_id FROM comments WHERE id = ?').bind(commentId).first();
    if (!target) return jsonError('Comment not found.', 404);
  }

  const own = Number(target.user_id) === Number(session.user.id);
  if (own) {
    return jsonError(postId > 0 ? 'You cannot report your own post.' : 'You cannot report your own comment.');
  }

  const existing = await env.DB.prepare(
    `SELECT id FROM reports
     WHERE reporter_id = ? AND status = 'open'
       AND ((post_id IS NULL AND ? = 0) OR post_id = ?)
       AND ((comment_id IS NULL AND ? = 0) OR comment_id = ?)`
  )
    .bind(session.user.id, postId, postId, commentId, commentId)
    .first();
  if (existing) {
    return json({ ok: true, already: true, message: 'You already reported this. Thank you.' });
  }

  await env.DB.prepare(
    'INSERT INTO reports (reporter_id, post_id, comment_id, reason, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  )
    .bind(session.user.id, postId > 0 ? postId : null, commentId > 0 ? commentId : null, reason, 'open', nowIso())
    .run();
  return json({ ok: true, message: 'Thank you. A moderator will look at it.' });
}

async function notificationsApi(request, env, url, session) {
  const denied = requireLoginApi(session);
  if (denied) return denied;

  if (request.method === 'GET') {
    const userId = Number(session.user.id);
    try {
      const after = Number(url.searchParams.get('after') || 0);
      const limit = Number(url.searchParams.get('limit') || 20);
      const list = await listNotifications(env, userId, { after, limit });
      const unread = await unreadCount(env, userId);
      return json({
        ok: true,
        unread,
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
            time_ago: timeAgo(row.created_at),
            read: Boolean(row.read_at),
            actor: {
              username: row.username,
              display_name: row.display_name || row.username,
              verified: Boolean(Number(row.verified)),
              verified_badge: verifiedBadgeType(row),
              role: row.role,
              avatar_url: avatarUrl({ avatar_path: row.avatar_path }),
              profile_url: `/profile.php?u=${encodeURIComponent(row.username)}`,
            },
            comment,
            post: {
              id: postId,
              content: row.content || '',
              image_url: row.image_path ? postImageUrl(row.image_path) : null,
              created_at: row.post_created_at,
              url: `/home#post-${postId}`,
            },
          };
        }),
      });
    } catch (err) {
      console.error('notifications failed', err && err.message ? err.message : err);
      return jsonError('Could not load notifications right now.', 500);
    }
  }

  if (request.method !== 'POST') return jsonError('Method not allowed', 405);
  const input = await readJson(request);
  if (!csrfValid(request, session, null)) {
    return jsonError('Your session expired. Reload the page and try again.', 419);
  }
  const action = String(input.action || '');
  const now = nowIso();
  const userId = Number(session.user.id);
  if (action === 'mark_read') {
    const id = Number(input.id || 0);
    if (!id || id <= 0) return jsonError('Invalid notification.');
    await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
      .bind(now, id, userId)
      .run();
  } else if (action === 'mark_all') {
    await env.DB.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
      .bind(now, userId)
      .run();
  } else {
    return jsonError('Unknown action.');
  }
  return json({ ok: true, unread: await unreadCount(env, userId) });
}

export async function handleApi(request, env, url, session) {
  switch (url.pathname) {
    case '/api/notifications.php':
      return notificationsApi(request, env, url, session);
    case '/api/posts.php':
      return postsApi(request, env, session);
    case '/api/comments.php':
      return commentsApi(request, env, url, session);
    case '/api/like.php':
      return likeApi(request, env, session);
    case '/api/follow.php':
      return followApi(request, env, session);
    case '/api/block.php':
      return relationApi(request, env, session, 'block');
    case '/api/mute.php':
      return relationApi(request, env, session, 'mute');
    case '/api/repost.php':
      return repostApi(request, env, session);
    case '/api/theme.php':
      return themeApi(request, env, session);
    case '/api/delete-post.php':
      return deletePostApi(request, env, session);
    case '/api/delete-comment.php':
      return deleteCommentApi(request, env, session);
    case '/api/report.php':
      return reportApi(request, env, session);
    case '/api/feed.php':
      return feedApi(request, env, url, session);
    default:
      return jsonError('Not found', 404);
  }
}
