// Feed queries and the post card markup, the same behaviour as the PHP version.

import { e, nl2br, timeAgo, avatarHtml, postImageUrl, nowIso, verifiedBadge } from './util.js';
import { isModerator } from './auth.js';
import { linkifyContent } from './trends.js';
import { hiddenUsersSql, hiddenUsersParams } from './relations.js';

export const FEED_PAGE_SIZE = 30;

const REPLY_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';

const HEART_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

const REPOST_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';

const QUOTE_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

const TRASH_ICON =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>';

const FLAG_ICON =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V4"/><path d="M4 4h13l-2.5 4.5L17 13H4"/></svg>';

function mapPostRow(post) {
  return {
    ...post,
    id: Number(post.id),
    user_id: Number(post.user_id),
    likes: Number(post.likes),
    comments: Number(post.comments),
    reposts: Number(post.reposts || 0),
    liked: Boolean(Number(post.liked)),
    reposted: Boolean(Number(post.reposted || 0)),
    repost_of_id: post.repost_of_id ? Number(post.repost_of_id) : 0,
    quote_post_id: post.quote_post_id ? Number(post.quote_post_id) : 0,
  };
}

function viewerColumns(viewerId, params) {
  if (!viewerId) return ', 0 AS liked, 0 AS reposted';
  params.push(viewerId, viewerId);
  return `,
      (SELECT COUNT(*) FROM likes lv WHERE lv.post_id = p.id AND lv.user_id = ?) AS liked,
      (SELECT COUNT(*) FROM posts rv WHERE rv.repost_of_id = p.id AND rv.user_id = ?) AS reposted`;
}

async function fetchRowsByIds(env, ids, viewerId = null) {
  if (!ids.length) return [];
  const params = [];
  const viewerColumn = viewerColumns(viewerId, params);
  const marks = ids.map(() => '?').join(',');
  let hiddenClause = '';
  if (viewerId) {
    hiddenClause = `${hiddenUsersSql('u.id')} AND `;
    params.push(...hiddenUsersParams(viewerId));
  }
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
            p.repost_of_id, p.quote_post_id,
            u.username, u.display_name, u.avatar_path, u.role, u.verified,
            (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments,
            (SELECT COUNT(*) FROM posts rp WHERE rp.repost_of_id = p.id) AS reposts
            ${viewerColumn}
     FROM posts p
     JOIN users u ON u.id = p.user_id
     WHERE ${hiddenClause}p.id IN (${marks})`
  )
    .bind(...params, ...ids)
    .all();
  return (results || []).map(mapPostRow);
}

// Adds the original post of each repost and the quoted post of each quote post.
// Three passes are enough for a quote of a quote of a quote.
export async function attachPostRefs(env, posts, viewerId = null) {
  const map = new Map();
  let ids = new Set();
  for (const row of posts) {
    if (row.repost_of_id) ids.add(row.repost_of_id);
    if (row.quote_post_id) ids.add(row.quote_post_id);
  }
  for (let depth = 0; depth < 3; depth++) {
    const missing = [...ids].filter((id) => !map.has(id));
    if (!missing.length) {
      ids = new Set();
      for (const row of map.values()) {
        if (row.quote_post_id && !map.has(row.quote_post_id)) ids.add(row.quote_post_id);
        if (row.repost_of_id && !map.has(row.repost_of_id)) ids.add(row.repost_of_id);
      }
      if (!ids.size) break;
      continue;
    }
    const rows = await fetchRowsByIds(env, missing, viewerId);
    for (const row of rows) map.set(row.id, row);
    ids = new Set();
    for (const row of map.values()) {
      if (row.quote_post_id && !map.has(row.quote_post_id)) ids.add(row.quote_post_id);
      if (row.repost_of_id && !map.has(row.repost_of_id)) ids.add(row.repost_of_id);
    }
  }
  const finish = (row) => {
    if (row.repost_of_id) row.repost_of = map.get(row.repost_of_id) || null;
    if (row.quote_post_id) row.quote = map.get(row.quote_post_id) || null;
    return row;
  };
  for (const row of map.values()) finish(row);
  for (const row of posts) finish(row);
  return posts;
}

// A repost row points at the post it shares. Actions always use the real post.
export async function resolvePostTarget(env, postId) {
  const row = await env.DB.prepare('SELECT id, repost_of_id FROM posts WHERE id = ?').bind(postId).first();
  if (!row) return 0;
  return Number(row.repost_of_id) || Number(row.id);
}

export async function fetchPostForQuote(env, postId, viewerId = null) {
  const targetId = await resolvePostTarget(env, postId);
  if (!targetId) return null;
  const rows = await fetchRowsByIds(env, [targetId], viewerId);
  if (!rows.length) return null;
  await attachPostRefs(env, rows, viewerId);
  return rows[0];
}

// One post with its repost and quote links, for the post page. A repost link
// opens the original post.
export async function fetchPostById(env, postId, viewerId = null) {
  const targetId = await resolvePostTarget(env, postId);
  if (!targetId) return null;
  const rows = await fetchRowsByIds(env, [targetId], viewerId);
  if (!rows.length) return null;
  await attachPostRefs(env, rows, viewerId);
  return rows[0];
}

// Comments of one post, oldest first, with the actions this viewer can use.
export async function fetchPostComments(env, postId, viewer = null) {
  const params = [postId];
  let hiddenClause = '';
  if (viewer && viewer.id) {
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
  return (results || []).map((row) => ({
    id: Number(row.id),
    user_id: Number(row.user_id),
    username: row.username,
    display_name: row.display_name,
    content: row.content,
    avatar_path: row.avatar_path,
    verified: Boolean(Number(row.verified)),
    role: row.role,
    time_ago: timeAgo(row.created_at),
    can_delete: Boolean(viewer && (Number(viewer.id) === Number(row.user_id) || isModerator(viewer))),
    can_report: Boolean(viewer && Number(viewer.id) !== Number(row.user_id)),
  }));
}

// Removes a post, its reposts, and its open reports. Quote posts stay up, with
// the quote removed, so their own words are not lost.
export async function deletePostTree(env, postId, actorId) {
  await env.DB.prepare(
    "UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ? WHERE status = 'open' AND post_id = ?"
  )
    .bind(actorId, nowIso(), postId)
    .run();
  await env.DB.prepare(
    `UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ?
     WHERE status = 'open' AND post_id IN (SELECT id FROM posts WHERE repost_of_id = ?)`
  )
    .bind(actorId, nowIso(), postId)
    .run();
  await env.DB.prepare(
    'DELETE FROM notifications WHERE post_id = ? OR post_id IN (SELECT id FROM posts WHERE repost_of_id = ?)'
  )
    .bind(postId, postId)
    .run();
  await env.DB.prepare('DELETE FROM posts WHERE repost_of_id = ?').bind(postId).run();
  await env.DB.prepare('UPDATE posts SET quote_post_id = NULL WHERE quote_post_id = ?').bind(postId).run();
  await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId).run();
}

export function postCursor(post) {
  return `${post.created_at}|${post.id}`;
}

export async function fetchPosts(env, { limit = FEED_PAGE_SIZE, beforeCreatedAt = null, beforeId = null, userId = null, viewerId = null } = {}) {
  const size = Math.max(1, Math.min(100, limit));
  const params = [];
  const where = [];
  const viewerColumn = viewerColumns(viewerId, params);

  if (userId) {
    where.push('p.user_id = ?');
    params.push(userId);
  }
  if (beforeCreatedAt !== null && beforeId !== null) {
    // Older posts than the last one on the page. Time and id together keep paging stable.
    where.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    params.push(beforeCreatedAt, beforeCreatedAt, beforeId);
  }
  if (viewerId) {
    // Hide posts from accounts the viewer blocked or muted, plus reposts of their posts.
    where.push(hiddenUsersSql('u.id'));
    params.push(...hiddenUsersParams(viewerId));
    where.push(`(p.repost_of_id IS NULL OR EXISTS (
      SELECT 1 FROM posts rp JOIN users ru ON ru.id = rp.user_id
      WHERE rp.id = p.repost_of_id AND ${hiddenUsersSql('ru.id')}
    ))`);
    params.push(...hiddenUsersParams(viewerId));
  }

  let sql = `
    SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
           p.repost_of_id, p.quote_post_id,
           u.username, u.display_name, u.avatar_path, u.role, u.verified,
           (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
           (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments,
           (SELECT COUNT(*) FROM posts rp WHERE rp.repost_of_id = p.id) AS reposts
           ${viewerColumn}
    FROM posts p
    JOIN users u ON u.id = p.user_id`;
  if (where.length) {
    sql += ' WHERE ' + where.join(' AND ');
  }
  sql += ' ORDER BY p.created_at DESC, p.id DESC LIMIT ' + size;

  const { results } = await env.DB.prepare(sql)
    .bind(...params)
    .all();

  const rows = (results || []).map(mapPostRow);
  await attachPostRefs(env, rows, viewerId);
  return rows;
}

export async function fetchPostPage(env, { beforeCreatedAt = null, beforeId = null, userId = null, viewerId = null } = {}) {
  const posts = await fetchPosts(env, {
    limit: FEED_PAGE_SIZE + 1,
    beforeCreatedAt,
    beforeId,
    userId,
    viewerId,
  });
  const hasMore = posts.length > FEED_PAGE_SIZE;
  if (hasMore) posts.pop();
  const last = posts.length ? posts[posts.length - 1] : null;
  return { posts, hasMore, cursor: last ? postCursor(last) : '' };
}

export async function postStats(env, postId, viewerId = null) {
  const likes = await env.DB.prepare('SELECT COUNT(*) AS n FROM likes WHERE post_id = ?').bind(postId).first();
  const comments = await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE post_id = ?')
    .bind(postId)
    .first();
  let liked = false;
  if (viewerId) {
    const row = await env.DB.prepare('SELECT 1 AS yes FROM likes WHERE post_id = ? AND user_id = ?')
      .bind(postId, viewerId)
      .first();
    liked = Boolean(row);
  }
  return { likes: Number(likes.n), comments: Number(comments.n), liked };
}

export function renderEmbeddedPost(post, depth = 0) {
  if (!post) return '';
  const name = post.display_name || post.username;
  const image = postImageUrl(post.image_path);
  return `<div class="quote-card" data-quote-id="${Number(post.id)}">
        <div class="quote-head">
            ${avatarHtml({ avatar_path: post.avatar_path || '' }, 'avatar quote-avatar')}
            <strong>${e(name)}</strong>${verifiedBadge(post)}
            <span class="handle">@${e(post.username)} · <a class="post-time-link" href="/post.php?id=${Number(post.id)}"><time datetime="${e(post.created_at)}">${e(timeAgo(post.created_at))}</time></a></span>
        </div>
        ${post.content ? `<p class="quote-content">${linkifyContent(post.content)}</p>` : ''}
        ${
          image
            ? `<figure class="quote-media">
            <img src="${e(image)}" alt="Quoted post image" loading="lazy" onerror="this.closest('figure').remove()">
        </figure>`
            : ''
        }
        ${depth < 1 && post.quote ? renderEmbeddedPost(post.quote, depth + 1) : ''}
    </div>`;
}

// One comment, as the post page draws it before the page script runs.
export function renderCommentItem(comment) {
  const name = comment.display_name || comment.username;
  const id = Number(comment.id);
  const actions = [];
  if (comment.can_delete) {
    actions.push(`<button type="button" class="comment-action delete-comment" data-comment-id="${id}">Delete</button>`);
  }
  if (comment.can_report) {
    actions.push(`<button type="button" class="comment-action report-comment" data-comment-id="${id}">Report</button>`);
  }
  return `<div class="comment-item">
        ${avatarHtml({ avatar_path: comment.avatar_path || '' })}
        <div class="comment-body">
            <strong>${e(name)}</strong>${verifiedBadge(comment)}
            <span class="muted">@${e(comment.username)} · ${e(comment.time_ago)}</span>
            <p>${nl2br(comment.content)}</p>
            ${actions.length ? `<div class="comment-actions">${actions.join('')}</div>` : ''}
        </div>
    </div>`;
}

export function renderPostCard(post, viewer, { openComments = false, comments = null } = {}) {
  const source = post.repost_of ? post.repost_of : post;
  const reposter = post.repost_of ? post : null;
  const image = postImageUrl(source.image_path);
  const name = source.display_name || source.username;
  const canDelete = Boolean(viewer && (Number(viewer.id) === Number(source.user_id) || isModerator(viewer)));
  const canReport = Boolean(viewer && Number(viewer.id) !== Number(source.user_id));
  const id = Number(source.id);
  const repostCount = Number(source.reposts || 0);
  const quoteHtml = source.quote ? renderEmbeddedPost(source.quote) : '';
  const panelClass = openComments ? 'comments-panel' : 'comments-panel hidden';
  const commentsHtml = openComments
    ? comments && comments.length
      ? comments.map(renderCommentItem).join('\n')
      : '<p class="muted">No comments yet.</p>'
    : '';

  return `<article class="post-card" data-post-id="${id}" id="post-${id}">
    ${
      reposter
        ? `<div class="repost-note"><a href="/profile.php?u=${e(reposter.username)}">${REPOST_ICON}<span><strong>${e(
            reposter.display_name || reposter.username
          )}</strong>${verifiedBadge(reposter)} reposted</span></a></div>`
        : ''
    }
    <header class="post-header">
        <div class="post-author">
            <a href="/profile.php?u=${e(source.username)}" class="post-author-avatar" aria-hidden="true" tabindex="-1">
                ${avatarHtml({ avatar_path: source.avatar_path || '' })}
            </a>
            <span class="author-meta">
                <a href="/profile.php?u=${e(source.username)}" class="post-author-name"><strong>${e(name)}</strong>${verifiedBadge(source)}</a>
                <span class="handle">@${e(source.username)} · <a class="post-time-link" href="/post.php?id=${id}"><time datetime="${e(source.created_at)}">${e(
                  timeAgo(source.created_at)
                )}</time></a></span>
            </span>
        </div>
        ${
          canDelete || canReport
            ? `<span class="post-header-actions">
        ${
          canReport
            ? `<button type="button" class="post-report report-post" data-post-id="${id}" aria-label="Report post" title="Report post">${FLAG_ICON}</button>`
            : ''
        }
        ${
          canDelete
            ? `<button type="button" class="post-delete delete-post" data-post-id="${id}" aria-label="Delete post" title="Delete post">${TRASH_ICON}</button>`
            : ''
        }
        </span>`
            : ''
        }
    </header>
    ${source.content ? `<p class="post-content">${linkifyContent(source.content)}</p>` : ''}
    ${
      image
        ? `<figure class="post-media">
        <img src="${e(image)}" alt="Post image" loading="lazy" onerror="this.closest('figure').remove()">
    </figure>`
        : ''
    }
    ${quoteHtml}
    <footer class="post-actions">
        <button type="button" class="action-btn comment-toggle" data-post-id="${id}" aria-label="Comments">
            ${REPLY_ICON}
            <span class="count">${Number(source.comments || 0)}</span>
        </button>
        <button type="button" class="action-btn repost-btn${source.reposted ? ' active' : ''}" data-post-id="${id}" aria-label="Repost" ${
          !viewer ? 'disabled title="Log in to repost"' : ''
        }>
            ${REPOST_ICON}
            <span class="count">${repostCount}</span>
        </button>
        <a class="action-btn quote-link" href="/home?quote=${id}" aria-label="Quote post" title="Quote post">
            ${QUOTE_ICON}
        </a>
        <button type="button" class="action-btn like-btn${source.liked ? ' active' : ''}" data-post-id="${id}" aria-label="Like" ${
          !viewer ? 'disabled title="Log in to like"' : ''
        }>
            ${HEART_ICON}
            <span class="count">${Number(source.likes || 0)}</span>
        </button>
    </footer>
    <section class="${panelClass}" data-post-id="${id}">
        <div class="comments-list">${commentsHtml}</div>
        ${
          viewer
            ? `<form class="comment-form" data-post-id="${id}">
            <textarea name="content" rows="2" maxlength="500" placeholder="Post your reply" required></textarea>
            <button type="submit" class="btn btn-primary btn-sm">Reply</button>
        </form>`
            : '<p class="muted"><a href="/login.php">Log in</a> to comment.</p>'
        }
    </section>
</article>`;
}
