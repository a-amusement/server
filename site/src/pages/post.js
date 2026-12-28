// Single post page. Opens from a click on a post card.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { renderPostCard } from '../feed.js';
import { renderTrendsCard } from '../trends.js';

export function postPage(viewer, csrf, post, comments = [], trends = []) {
  const card = renderPostCard(post, viewer, { openComments: true, comments });

  return (
    pageStart({ title: `Post by @${post.username}`, bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <header class="timeline-head"><h1>Post</h1></header>
        ${card}
    </section>
    <aside class="sidebar sidebar-right">
        ${trends.length ? renderTrendsCard(trends) : ''}
    </aside>
</main>
` +
    pageEnd()
  );
}

export function postNotFoundPage(viewer, csrf) {
  const back = viewer ? '<a href="/home" class="btn btn-ghost btn-sm">Back to feed</a>' : '<a href="/" class="btn btn-ghost btn-sm">Go to the start page</a>';
  return (
    pageStart({ title: 'Post not found', bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `<main class="auth-page"><div class="auth-card"><h1>Post not found</h1><p class="muted">The post may have been deleted.</p><p>${back}</p></div></main>` +
    pageEnd()
  );
}
