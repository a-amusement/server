// Trends page: hashtags and topics from posts in the last days.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { TREND_WINDOW_DAYS, trendRowsHtml } from '../trends.js';

export function trendsPage(viewer, csrf, trends = []) {
  const content = trends.length
    ? trendRowsHtml(trends, { limit: 30, detailed: true })
    : `<div class="search-empty">
        <h2>No trends yet</h2>
        <p class="muted">Add a hashtag to a post, or post about the same thing with other people.</p>
    </div>`;

  return (
    pageStart({ title: 'Trends', bodyClass: 'app', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <header class="timeline-head"><h1>Trends</h1></header>
        <p class="trends-note muted">Hashtags and topics that people talk about in posts from the last ${TREND_WINDOW_DAYS} days. Open a trend to see its posts.</p>
        ${content}
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}
