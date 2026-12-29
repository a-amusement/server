// Search page: people cards and post cards, with tabs like Twitter.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, avatarHtml, verifiedBadge } from '../util.js';
import { renderPostCard } from '../feed.js';
import { renderTrendsCard, trendRowsHtml } from '../trends.js';

const TABS = [
  ['top', 'Top'],
  ['latest', 'Latest'],
  ['people', 'People'],
  ['media', 'Media'],
];

function tabUrl(query, tab) {
  return `/search?q=${encodeURIComponent(query)}&tab=${tab}`;
}

function userCard(user) {
  const name = user.display_name || user.username;
  return `<article class="user-card">
    <a href="/profile.php?u=${e(user.username)}" class="user-card-avatar" aria-hidden="true" tabindex="-1">
        ${avatarHtml(user)}
    </a>
    <div class="user-card-body">
        <a href="/profile.php?u=${e(user.username)}" class="user-card-name">
            <strong>${e(name)}</strong>${verifiedBadge(user)}
            <span class="muted">@${e(user.username)}</span>
        </a>
        ${user.bio ? `<p class="user-card-bio">${e(user.bio)}</p>` : ''}
        ${user.role && user.role !== 'user' ? `<span class="role-badge ${e(user.role)}">${e(user.role)}</span>` : ''}
    </div>
    <a href="/profile.php?u=${e(user.username)}" class="btn btn-ghost btn-sm user-card-action">View profile</a>
</article>`;
}

function resultsHtml({ query, tab, users, posts, viewer, trends }) {
  if (query === '') {
    const trendList = trends.length
      ? `${trendRowsHtml(trends, { limit: 10 })}
    <p class="trends-all-link"><a href="/trends">See all trends</a></p>`
      : '<div class="search-empty"><p class="muted">No trends yet. Add a hashtag or a topic to a post to start one.</p></div>';
    return `<div class="search-empty">
        <h2>Search a-amusement</h2>
        <p class="muted">Find people by name, username or bio. Find posts by text or author. Use #hashtags to join a trend.</p>
    </div>
    <h2 class="search-section-title">Trends</h2>
    ${trendList}`;
  }

  if (!users.length && !posts.length) {
    return `<div class="search-empty">
        <h2>No results for “${e(query)}”</h2>
        <p class="muted">Try different words or check the spelling.</p>
    </div>`;
  }

  const people = users.length
    ? `<h2 class="search-section-title">People</h2>\n${users.map(userCard).join('\n')}`
    : '';
  const postCards = posts.map((post) => renderPostCard(post, viewer)).join('\n');

  if (tab === 'people') {
    return `<h2 class="search-section-title">People</h2>\n${users.map(userCard).join('\n')}`;
  }
  if (tab === 'top') {
    return [people, posts.length ? `<h2 class="search-section-title">Posts</h2>\n${postCards}` : '']
      .filter(Boolean)
      .join('\n');
  }
  return postCards;
}

export function searchPage(
  viewer,
  csrf,
  { query = '', tab = 'top', users = [], posts = [], error = '', trends = [] } = {}
) {
  const activeTab = TABS.some(([key]) => key === tab) ? tab : 'top';
  const tabs =
    query !== ''
      ? `<nav class="search-tabs" aria-label="Search result types">
${TABS.map(
  ([key, label]) =>
    `    <a href="${tabUrl(query, key)}" class="search-tab${key === activeTab ? ' active' : ''}"${
      key === activeTab ? ' aria-current="page"' : ''
    }>${label}</a>`
).join('\n')}
</nav>`
      : '';

  return (
    pageStart({ title: 'Search', bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <header class="timeline-head search-head">
            <form class="search-form" action="/search" method="get" role="search">
                <input type="search" name="q" value="${e(query)}" placeholder="Search a-amusement" aria-label="Search a-amusement" maxlength="100" autocomplete="off">
                <button type="submit" class="btn btn-primary btn-sm">Search</button>
            </form>
        </header>
        ${tabs}
        ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        ${resultsHtml({ query, tab: activeTab, users, posts, viewer, trends })}
    </section>
    <aside class="sidebar sidebar-right">
        ${query === '' ? '' : renderTrendsCard(trends)}
    </aside>
</main>
` +
    pageEnd()
  );
}
