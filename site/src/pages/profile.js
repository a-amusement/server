// Profile page, copied from profile.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, nl2br, avatarHtml } from '../util.js';
import { renderPostCard } from '../feed.js';

export function profilePage(viewer, csrf, profile, page) {
  const name = profile.display_name || profile.username;
  const isOwn = viewer && Number(viewer.id) === Number(profile.id);
  const cards = page.posts.map((post) => renderPostCard(post, viewer)).join('\n');
  const loadMore = page.hasMore
    ? `<div class="load-more-wrap">
            <button type="button" class="btn btn-ghost" id="load-more" data-cursor="${e(page.cursor)}" data-user="${e(profile.username)}">Load older posts</button>
        </div>`
    : '';

  return (
    pageStart({ title: name, bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <div class="profile-card">
            <div class="profile-hero">
                ${avatarHtml(profile)}
                <div>
                    <h1>${e(name)}</h1>
                    <p class="muted">@${e(profile.username)}</p>
                    ${profile.role !== 'user' ? `<span class="role-badge ${e(profile.role)}">${e(profile.role)}</span>` : ''}
                </div>
            </div>
            ${profile.bio ? `<p>${nl2br(profile.bio)}</p>` : ''}
            ${isOwn ? '<p><a href="/settings.php" class="btn btn-ghost btn-sm">Edit profile</a></p>' : ''}
        </div>

        ${page.posts.length ? '' : '<div class="sidebar-card"><p class="muted">No posts yet.</p></div>'}

        ${cards}

        ${loadMore}
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}

export function notFoundPage(viewer, csrf) {
  return (
    pageStart({ title: 'Not found', bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    '<main class="page-shell"><div class="auth-card"><h1>User not found</h1></div></main>' +
    pageEnd()
  );
}
