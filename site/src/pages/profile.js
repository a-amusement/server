// Profile page, copied from profile.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, nl2br, avatarHtml, bannerUrl, verifiedBadge } from '../util.js';
import { renderPostCard } from '../feed.js';
import { renderTrendsCard } from '../trends.js';

export function profilePage(viewer, csrf, profile, page, trends = []) {
  const name = profile.display_name || profile.username;
  const isOwn = viewer && Number(viewer.id) === Number(profile.id);
  const banner = bannerUrl(profile);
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
        <div class="profile-card profile-header-card">
            ${
              banner
                ? `<div class="profile-banner has-banner"><img src="${e(banner)}" alt="" onerror="this.parentNode.classList.remove('has-banner'); this.remove();"></div>`
                : '<div class="profile-banner" aria-hidden="true"></div>'
            }
            <div class="profile-top">
                <div class="profile-avatar">${avatarHtml(profile)}</div>
                ${isOwn ? '<a href="/settings.php" class="btn btn-ghost btn-sm">Edit profile</a>' : ''}
            </div>
            <div class="profile-identity">
                <h1>${e(name)}${verifiedBadge(profile)}</h1>
                <p class="muted">@${e(profile.username)}</p>
                ${profile.role !== 'user' ? `<span class="role-badge ${e(profile.role)}">${e(profile.role)}</span>` : ''}
            </div>
            ${profile.bio ? `<p class="profile-bio">${nl2br(profile.bio)}</p>` : ''}
        </div>

        ${page.posts.length ? '' : '<div class="empty-state"><p class="muted">No posts yet.</p></div>'}

        ${cards}

        ${loadMore}
    </section>
    <aside class="sidebar sidebar-right">
        ${trends.length ? renderTrendsCard(trends) : ''}
    </aside>
</main>
` +
    pageEnd()
  );
}

export function notFoundPage(viewer, csrf) {
  return (
    pageStart({ title: 'Not found', bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    '<main class="auth-page"><div class="auth-card"><h1>User not found</h1><p class="muted">Check the username and try again.</p></div></main>' +
    pageEnd()
  );
}
