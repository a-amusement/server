// Trending topics: hashtags and repeated words from posts in the last days.
// The search page, the trends page and the public API share this code.

import { e, nl2br } from './util.js';
import { hiddenUsersSql, hiddenUsersParams } from './relations.js';

export const TREND_WINDOW_DAYS = 7;
const TREND_SCAN_LIMIT = 2000;
const MAX_TAG_LENGTH = 50;
const HASHTAG_PATTERN = /(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_]{1,50})/gu;
const WORD_PATTERN = /[\p{L}][\p{L}\p{N}]{3,}/gu;

// Small words and common site words do not make a useful trend.
const STOP_WORDS = new Set(
  (
    'a about above after again against all also am an and any anything are as at back be because been before ' +
    'being between both but by can come could did doing done dont down during each even ever every everyone few ' +
    'for from get go going good got great had has have having he hello her here hers herself hi him himself his ' +
    'how i id if ill im in into is it its itself ive just know lets like look lol made make many me more most ' +
    'much must my myself need never new nice no nor not now of off on once one only or other our ours ourselves ' +
    'out over own people please post posted posting posts really same see she should so some something still ' +
    'such thanks thank that thats the their theirs them themselves then there these they thing things this ' +
    'those through time to today too under until up very want was we well were weve what whats when where which ' +
    'while who whom why will with would yesterday you your youre yours yourself yourselves https http www com ' +
    'amp amusement freebuff'
  ).split(' ')
);

function normalizeTag(raw) {
  const tag = String(raw || '').toLowerCase();
  if (tag.length < 1 || tag.length > MAX_TAG_LENGTH) return '';
  if (!/^[\p{L}\p{N}_]+$/u.test(tag)) return '';
  if (!/\p{L}/u.test(tag)) return '';
  return tag;
}

/** The hashtags in a post, lower case and without repeats. */
export function extractHashtags(text) {
  const raw = String(text ?? '');
  const found = new Set();
  const re = new RegExp(HASHTAG_PATTERN.source, HASHTAG_PATTERN.flags);
  let match;
  while ((match = re.exec(raw))) {
    const tag = normalizeTag(match[2]);
    if (tag) found.add(tag);
  }
  return [...found];
}

/** Post text as safe HTML, with line breaks and links for hashtags. */
export function linkifyContent(text) {
  const raw = String(text ?? '');
  const re = new RegExp(HASHTAG_PATTERN.source, HASHTAG_PATTERN.flags);
  let out = '';
  let last = 0;
  let match;
  while ((match = re.exec(raw))) {
    const tag = normalizeTag(match[2]);
    if (!tag) continue;
    const start = match.index + match[1].length;
    out += nl2br(raw.slice(last, start));
    out += `<a class="hashtag" href="/search?q=${encodeURIComponent('#' + tag)}">#${e(match[2])}</a>`;
    last = start + 1 + match[2].length;
  }
  out += nl2br(raw.slice(last));
  return out;
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function trendWords(text) {
  const cleaned = String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/www\.\S+/gi, ' ')
    .replace(/[@#][\p{L}\p{N}_]+/gu, ' ');
  const tokens = [];
  const re = new RegExp(WORD_PATTERN.source, WORD_PATTERN.flags);
  let match;
  while ((match = re.exec(cleaned))) {
    const word = match[0].toLowerCase();
    if (STOP_WORDS.has(word)) continue;
    tokens.push({ word, start: match.index, end: match.index + match[0].length });
  }
  return { cleaned, tokens };
}

/**
 * Hashtags and topics from posts in the last `days` days.
 * Hashtags need one post. Words and phrases need two posts.
 * A trend with more posts, likes and comments comes first.
 */
export async function getTrends(env, { limit = 10, days = TREND_WINDOW_DAYS, viewerId = null } = {}) {
  const size = Math.max(1, Math.min(50, Math.trunc(Number(limit)) || 10));
  const windowDays = Math.max(1, Math.min(90, Math.trunc(Number(days)) || TREND_WINDOW_DAYS));
  const since = new Date(Date.now() - windowDays * 86400 * 1000).toISOString();
  const params = [since];
  let hiddenClause = '';
  if (viewerId) {
    hiddenClause = ` AND ${hiddenUsersSql('p.user_id')}`;
    params.push(...hiddenUsersParams(viewerId));
  }

  const { results } = await env.DB.prepare(
    `SELECT p.id, p.content, p.created_at,
            (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id) AS likes,
            (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comments
     FROM posts p
     WHERE p.created_at >= ?${hiddenClause}
     ORDER BY p.created_at DESC
     LIMIT ${TREND_SCAN_LIMIT}`
  )
    .bind(...params)
    .all();

  const stats = new Map();

  function add(key, kind, label, query, words, post) {
    let item = stats.get(key);
    if (!item) {
      item = {
        key,
        kind,
        label,
        query,
        words,
        posts: 0,
        likes: 0,
        comments: 0,
        last_used_at: post.created_at,
      };
      stats.set(key, item);
    }
    item.posts += 1;
    item.likes += Number(post.likes) || 0;
    item.comments += Number(post.comments) || 0;
    if (post.created_at > item.last_used_at) item.last_used_at = post.created_at;
  }

  for (const post of results || []) {
    const text = String(post.content || '');

    for (const tag of extractHashtags(text)) {
      add('tag:' + tag, 'hashtag', '#' + tag, '#' + tag, [tag], post);
    }

    const { cleaned, tokens } = trendWords(text);
    const seen = new Set();

    for (const token of tokens) {
      const key = 'w:' + token.word;
      if (seen.has(key)) continue;
      seen.add(key);
      add(key, 'topic', capitalise(token.word), token.word, [token.word], post);
    }

    for (let i = 0; i + 1 < tokens.length; i++) {
      const first = tokens[i];
      const second = tokens[i + 1];
      if (!/^[ \t]+$/.test(cleaned.slice(first.end, second.start))) continue;
      const phrase = first.word + ' ' + second.word;
      const key = 'p:' + phrase;
      if (seen.has(key)) continue;
      seen.add(key);
      add(key, 'topic', capitalise(phrase), phrase, [first.word, second.word], post);
    }
  }

  const all = [...stats.values()];
  for (const item of all) {
    item.score = item.posts * 3 + item.likes + item.comments * 2;
  }

  const rank = (a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.posts !== a.posts) return b.posts - a.posts;
    if (b.words.length !== a.words.length) return b.words.length - a.words.length;
    if (b.last_used_at !== a.last_used_at) return a.last_used_at < b.last_used_at ? 1 : -1;
    return a.label.localeCompare(b.label);
  };

  const candidates = all.filter((item) => item.kind === 'hashtag' || item.posts >= 2).sort(rank);
  const chosen = [];
  const usedWords = new Set();

  for (const item of candidates) {
    if (chosen.length >= size) break;
    if (item.kind === 'topic') {
      // A phrase hides its single words, so "electric buses" does not also
      // show as "Electric" and "Buses".
      if (item.words.some((word) => usedWords.has(word))) continue;
      for (const word of item.words) usedWords.add(word);
    }
    chosen.push(item);
  }

  return chosen.map((item) => ({
    label: item.label,
    query: item.query,
    kind: item.kind,
    posts: item.posts,
    likes: item.likes,
    comments: item.comments,
    last_used_at: item.last_used_at,
  }));
}

/** A small Trends box for the right sidebar. */
export function renderTrendsCard(trends = [], { limit = 5, more = true } = {}) {
  const items = trends.slice(0, limit);
  const rows = items.length
    ? `<ol class="trend-list">
${items
  .map(
    (trend) => `    <li><a class="trend-item" href="/search?q=${encodeURIComponent(trend.query)}">
        <span class="trend-label">${e(trend.label)}</span>
        <span class="trend-meta">${Number(trend.posts)} ${Number(trend.posts) === 1 ? 'post' : 'posts'}</span>
    </a></li>`
  )
  .join('\n')}
</ol>`
    : '<p class="muted trends-empty">No trends yet. Add a hashtag or a topic to a post to start one.</p>';

  return `<div class="sidebar-card trends-card">
    <div class="trends-head">
        <h2>Trends</h2>
        ${more ? '<a href="/trends" class="trends-more">See all</a>' : ''}
    </div>
    ${rows}
</div>`;
}

/** Numbered trend rows for the search page and the trends page. */
export function trendRowsHtml(trends = [], { limit = 10, detailed = false } = {}) {
  const items = trends.slice(0, limit);
  if (!items.length) return '';

  return `<ol class="trends-page-list">
${items
  .map((trend, index) => {
    const href = `/search?q=${encodeURIComponent(trend.query)}`;
    const posts = `${Number(trend.posts)} ${Number(trend.posts) === 1 ? 'post' : 'posts'}`;
    const likes = `${Number(trend.likes)} ${Number(trend.likes) === 1 ? 'like' : 'likes'}`;
    const comments = `${Number(trend.comments)} ${Number(trend.comments) === 1 ? 'comment' : 'comments'}`;
    const meta = detailed
      ? `${trend.kind === 'hashtag' ? 'Hashtag' : 'Topic'} · ${posts} · ${likes} · ${comments}`
      : posts;
    return `    <li class="trend-row">
        <span class="trend-row-rank" aria-hidden="true">${index + 1}</span>
        <div class="trend-row-body">
            <a class="trend-row-label" href="${href}">${e(trend.label)}</a>
            <span class="trend-row-meta">${meta}</span>
        </div>
        <a class="btn btn-ghost btn-sm" href="${href}">View posts</a>
    </li>`;
  })
  .join('\n')}
</ol>`;
}
