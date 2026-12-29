// Profile page, copied from profile.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, nl2br, avatarHtml, bannerUrl, verifiedBadge } from '../util.js';
import { renderPostCard } from '../feed.js';
import { renderTrendsCard } from '../trends.js';
import { userCard } from '../user-card.js';

export function profilePage(viewer, csrf, profile, page, trends = [], follow = {}) {
  const name = profile.display_name || profile.username;
  const isOwn = viewer && Number(viewer.id) === Number(profile.id);
  const banner = bannerUrl(profile);
  const cards = page.posts.map((post) => renderPostCard(post, viewer)).join('\n');
  const loadMore = page.hasMore
    ? `<div class="load-more-wrap">
            <button type="button" class="btn btn-ghost" id="load-more" data-cursor="${e(page.cursor)}" data-user="${e(profile.username)}">Load older posts</button>
        </div>`
    : '';
  const followers = Number(follow.followers || 0);
  const following = Number(follow.following || 0);
  const isFollowing = Boolean(follow.isFollowing);
  const profileUrl = `/profile.php?u=${encodeURIComponent(profile.username)}`;
  const followAction = isOwn
    ? '<a href="/settings.php" class="btn btn-ghost btn-sm">Edit profile</a>'
    : viewer
      ? `<button type="button" class="btn btn-sm follow-btn${
          isFollowing ? ' btn-ghost is-following' : ' btn-primary'
        }" data-username="${e(profile.username)}" data-following="${isFollowing ? '1' : '0'}" aria-pressed="${
          isFollowing ? 'true' : 'false'
        }">${isFollowing ? 'Following' : 'Follow'}</button>`
      : '<a href="/login.php" class="btn btn-primary btn-sm">Log in to follow</a>';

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
                ${followAction}
            </div>
            <div class="profile-identity">
                <h1>${e(name)}${verifiedBadge(profile)}</h1>
                <p class="muted">@${e(profile.username)}</p>
                ${profile.role !== 'user' ? `<span class="role-badge ${e(profile.role)}">${e(profile.role)}</span>` : ''}
            </div>
            ${profile.bio ? `<p class="profile-bio">${nl2br(profile.bio)}</p>` : ''}
            <p class="profile-counts">
                <a href="/followers?u=${encodeURIComponent(profile.username)}"><strong data-followers-count>${followers}</strong> Followers</a>
                <a href="/following?u=${encodeURIComponent(profile.username)}"><strong data-following-count>${following}</strong> Following</a>
            </p>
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

export function followListPage(viewer, csrf, profile, kind, users = []) {
  const isFollowers = kind === 'followers';
  const title = isFollowers ? 'Followers' : 'Following';
  const empty = isFollowers ? 'No followers yet.' : 'Not following anyone yet.';
  const list = users.length
    ? users.map(userCard).join('\n')
    : `<div class="empty-state"><p class="muted">${empty}</p></div>`;

  return (
    pageStart({ title: `${title} · @${profile.username}`, bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <header class="timeline-head follow-list-head">
            <div>
                <a class="muted follow-back" href="/profile.php?u=${encodeURIComponent(profile.username)}">← @${e(profile.username)}</a>
                <h1>${title}</h1>
            </div>
        </header>
        ${list}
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
    '<main class="auth-page"><div class="auth-card"><h1>User not found</h1><p class="muted">Check the username and try again.</p></div></main>' +
    pageEnd()
  );
}
