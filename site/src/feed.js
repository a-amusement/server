// Feed queries and the post card markup, the same behaviour as the PHP version.

import { e, timeAgo, avatarHtml, postImageUrl } from './util.js';
import { isModerator } from './auth.js';
import { linkifyContent } from './trends.js';

export const FEED_PAGE_SIZE = 30;

const REPLY_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';

const HEART_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';

const TRASH_ICON =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>';

export function postCursor(post) {
  return `${post.created_at}|${post.id}`;
}

export async function fetchPosts(env, { limit = FEED_PAGE_SIZE, beforeCreatedAt = null, beforeId = null, userId = null, viewerId = null } = {}) {
  const size = Math.max(1, Math.min(100, limit));
  const params = [];
  const where = [];

  let viewerColumn = ', 0 AS liked';
  if (viewerId) {
    viewerColumn = `,
      (SELECT COUNT(*) FROM likes lv WHERE lv.post_id = p.id AND lv.user_id = ?) AS liked`;
    params.push(viewerId);
  }

  if (userId) {
    where.push('p.user_id = ?');
    params.push(userId);
  }
  if (beforeCreatedAt !== null && beforeId !== null) {
    // Older posts than the last one on the page. Time and id together keep paging stable.
    where.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    params.push(beforeCreatedAt, beforeCreatedAt, beforeId);
  }

  let sql = `
    SELECT p.id, p.user_id, p.content, p.image_path, p.created_at, p.updated_at,
           u.username, u.display_name, u.avatar_path, u.role,
           (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
           (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments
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

  return (results || []).map((post) => ({
    ...post,
    id: Number(post.id),
    user_id: Number(post.user_id),
    likes: Number(post.likes),
    comments: Number(post.comments),
    liked: Boolean(Number(post.liked)),
  }));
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

export function renderPostCard(post, viewer) {
  const image = postImageUrl(post.image_path);
  const name = post.display_name || post.username;
  const canDelete = Boolean(viewer && (Number(viewer.id) === Number(post.user_id) || isModerator(viewer)));
  const id = Number(post.id);

  return `<article class="post-card" data-post-id="${id}">
    <header class="post-header">
        <a href="/profile.php?u=${e(post.username)}" class="post-author">
            ${avatarHtml({ avatar_path: post.avatar_path || '' })}
            <span class="author-meta">
                <strong>${e(name)}</strong>
                <span class="handle">@${e(post.username)} · <time datetime="${e(post.created_at)}">${e(timeAgo(post.created_at))}</time></span>
            </span>
        </a>
        ${
          canDelete
            ? `<button type="button" class="post-delete delete-post" data-post-id="${id}" aria-label="Delete post" title="Delete post">${TRASH_ICON}</button>`
            : ''
        }
    </header>
    ${post.content ? `<p class="post-content">${linkifyContent(post.content)}</p>` : ''}
    ${
      image
        ? `<figure class="post-media">
        <img src="${e(image)}" alt="Post image" loading="lazy" onerror="this.closest('figure').remove()">
    </figure>`
        : ''
    }
    <footer class="post-actions">
        <button type="button" class="action-btn comment-toggle" data-post-id="${id}" aria-label="Comments">
            ${REPLY_ICON}
            <span class="count">${Number(post.comments || 0)}</span>
        </button>
        <button type="button" class="action-btn like-btn${post.liked ? ' active' : ''}" data-post-id="${id}" aria-label="Like" ${
          !viewer ? 'disabled title="Log in to like"' : ''
        }>
            ${HEART_ICON}
            <span class="count">${Number(post.likes || 0)}</span>
        </button>
    </footer>
    <section class="comments-panel hidden" data-post-id="${id}">
        <div class="comments-list"></div>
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
