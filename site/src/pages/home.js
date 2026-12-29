// Feed page, copied from home.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, avatarHtml, verifiedBadge } from '../util.js';
import { renderPostCard, renderEmbeddedPost } from '../feed.js';
import { renderTrendsCard } from '../trends.js';

const IMAGE_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';

export function homePage(user, csrf, page, feedError = '', trends = [], quotePost = null) {
  const cards = page.posts.map((post) => renderPostCard(post, user)).join('\n');
  const displayName = user.display_name || user.username;
  const loadMore = page.hasMore
    ? `<div class="load-more-wrap">
            <button type="button" class="btn btn-ghost" id="load-more" data-cursor="${e(page.cursor)}">Load older posts</button>
        </div>`
    : '';

  return (
    pageStart({ title: 'Home', bodyClass: 'app', user, csrf }) +
    appHeader(user) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left">
        <div class="sidebar-card welcome-card account-card">
            <div class="account-head">
                ${avatarHtml(user)}
                <div class="account-meta">
                    <strong>${e(displayName)}</strong>${verifiedBadge(user)}
                    <span class="muted">@${e(user.username)}</span>
                </div>
            </div>
            <p class="muted account-note">Share a photo, a thought, or both with the feed.</p>
            <a href="/profile.php?u=${e(user.username)}" class="btn btn-ghost btn-sm account-link">View profile</a>
        </div>
    </aside>

    <section class="feed-column">
        <header class="timeline-head"><h1>Home</h1></header>
        ${feedError ? `<div class="alert alert-error">${e(feedError)}</div>` : ''}
        <div class="compose-card">
            <div class="compose-row">
                ${avatarHtml(user)}
                <form id="compose-form" class="compose-form" enctype="multipart/form-data">
                    <textarea name="content" rows="3" maxlength="2000" placeholder="${
                      quotePost ? 'Add a comment (optional)' : "What's happening?"
                    }"></textarea>
                    ${
                      quotePost
                        ? `<div class="compose-quote" id="compose-quote">
                        <input type="hidden" name="quote_post_id" value="${Number(quotePost.id)}">
                        <div class="compose-quote-head">
                            <span class="muted">Quoting @${e(quotePost.username)}</span>
                            <a href="/home" class="compose-quote-cancel">Cancel</a>
                        </div>
                        ${renderEmbeddedPost(quotePost)}
                    </div>`
                        : ''
                    }
                    <div id="compose-preview" class="preview-wrap hidden"></div>
                    <div class="compose-actions">
                        <label class="file-label">
                            <input type="file" id="post-image" name="image" accept="image/jpeg,image/png,image/gif,image/webp">
                            ${IMAGE_ICON}
                            <span>Add photo</span>
                        </label>
                        <button type="submit" class="btn btn-primary">${quotePost ? 'Quote' : 'Post'}</button>
                    </div>
                </form>
            </div>
        </div>

        ${page.posts.length ? '' : '<div class="empty-state"><p class="muted">No posts yet. Be the first to share something.</p></div>'}

        ${cards}

        ${loadMore}
    </section>

    <aside class="sidebar sidebar-right">
        ${renderTrendsCard(trends)}
        <div class="sidebar-card">
            <h3>What's here</h3>
            <ul class="tip-list muted">
                <li>Posts support text, photos, or both.</li>
                <li>Tap comments to join the conversation.</li>
                <li>Use the moon/sun button for theme.</li>
            </ul>
        </div>
    </aside>
</main>
` +
    pageEnd()
  );
}
