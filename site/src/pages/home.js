// Feed page, copied from home.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e } from '../util.js';
import { renderPostCard } from '../feed.js';

export function homePage(user, csrf, page, feedError = '') {
  const cards = page.posts.map((post) => renderPostCard(post, user)).join('\n');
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
        <div class="sidebar-card welcome-card">
            <h2>Welcome back</h2>
            <p class="muted">@${e(user.username)}</p>
            <p>Share a photo, a thought, or both with the feed.</p>
        </div>
    </aside>

    <section class="feed-column">
        ${feedError ? `<div class="alert alert-error">${e(feedError)}</div>` : ''}
        <div class="compose-card">
            <form id="compose-form" enctype="multipart/form-data">
                <textarea name="content" rows="3" maxlength="2000" placeholder="What's happening?"></textarea>
                <div id="compose-preview" class="preview-wrap hidden"></div>
                <div class="compose-actions">
                    <label class="file-label">
                        <input type="file" id="post-image" name="image" accept="image/jpeg,image/png,image/gif,image/webp">
                        <span>Add photo</span>
                    </label>
                    <button type="submit" class="btn btn-primary">Post</button>
                </div>
            </form>
        </div>

        ${page.posts.length ? '' : '<div class="sidebar-card"><p class="muted">No posts yet. Be the first to share something.</p></div>'}

        ${cards}

        ${loadMore}
    </section>

    <aside class="sidebar sidebar-right">
        <div class="sidebar-card">
            <h3>Tips</h3>
            <ul class="muted">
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
