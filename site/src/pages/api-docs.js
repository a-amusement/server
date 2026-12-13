// API documentation page for custom clients.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e } from '../util.js';

function code(text) {
  return `<pre class="api-code"><code>${e(text)}</code></pre>`;
}

export function apiDocsPage(user, csrf, origin) {
  const base = origin || 'https://app.a-amu.uk';
  const signedIn = Boolean(user);

  const endpoints = [
    ['GET', '/api/v1', 'Describe the API.'],
    ['GET', '/api/v1/me', 'Your account. Needs a token.'],
    ['GET', '/api/v1/users/{username}', 'One profile and its post count.'],
    ['GET', '/api/v1/posts', 'Newest posts. Query: username, limit, cursor.'],
    ['POST', '/api/v1/posts', 'Create a post. Needs a token.'],
    ['GET', '/api/v1/posts/{id}', 'One post.'],
    ['DELETE', '/api/v1/posts/{id}', 'Delete a post you own. Needs a token.'],
    ['GET', '/api/v1/posts/{id}/comments', 'Comments on a post, oldest first.'],
    ['POST', '/api/v1/posts/{id}/comments', 'Add a comment. Needs a token.'],
    ['POST', '/api/v1/posts/{id}/like', 'Like a post. Needs a token.'],
    ['DELETE', '/api/v1/posts/{id}/like', 'Remove your like. Needs a token.'],
  ]
    .map(
      ([method, path, note]) =>
        `<tr><td><span class="api-method api-method-${method.toLowerCase()}">${method}</span></td><td><code>${e(
          path
        )}</code></td><td>${e(note)}</td></tr>`
    )
    .join('\n                ');

  return (
    pageStart({ title: 'API', bodyClass: signedIn ? 'app' : '', user, csrf }) +
    (signedIn ? appHeader(user) : '') +
    `
<main class="page-shell api-docs">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <div class="profile-card">
            <h1>API</h1>
            <p class="muted">Read and write a-amusement from your own app, script or bot. The API speaks JSON over HTTPS and needs no browser.</p>
            <p><strong>Base URL:</strong> <code>${e(base)}/api/v1</code></p>
        </div>

        <div class="profile-card">
            <h2>Tokens</h2>
            <p>Reading the feed and comments needs no token. Writing needs a personal token.</p>
            <ol>
                <li>Open <a href="/settings.php">Settings</a> and make a token.</li>
                <li>Copy it. The site shows it one time only.</li>
                <li>Send it on every write request:</li>
            </ol>
            ${code('Authorization: Bearer aa_0123456789abcdef0123456789abcdef01234567')}
            <p class="muted">Each token belongs to one account. Revoke it in Settings at any time. A token gives the same rights as a password, so keep it out of public code.</p>
        </div>

        <div class="profile-card">
            <h2>Rate limit</h2>
            <p>One client can send <strong>60 requests a minute</strong>. A token and an IP address each get their own count, so a script with a token does not use the count of the address.</p>
            <p>After 60 requests the API answers <code>429</code> until the minute ends. The answer has a <code>Retry-After</code> header with the number of seconds to wait:</p>
            ${code(`{
  "ok": false,
  "error": "Too many requests. Try again in 12 seconds.",
  "code": "rate_limited"
}`)}
            <p>Every answer also has these headers:</p>
            <table class="api-table">
                <thead><tr><th>Header</th><th>Meaning</th></tr></thead>
                <tbody>
                    <tr><td><code>X-RateLimit-Limit</code></td><td>Requests allowed in one minute. It is 60.</td></tr>
                    <tr><td><code>X-RateLimit-Remaining</code></td><td>Requests left in this minute.</td></tr>
                    <tr><td><code>X-RateLimit-Reset</code></td><td>When the count starts again, as a Unix time in seconds.</td></tr>
                </tbody>
            </table>
            <p class="muted">Slow down when <code>X-RateLimit-Remaining</code> is low. Read the header and wait. Do not retry at once.</p>
        </div>

        <div class="profile-card">
            <h2>Endpoints</h2>
            <div class="api-table-wrap">
                <table class="api-table">
                    <thead><tr><th>Method</th><th>Path</th><th>What it does</th></tr></thead>
                    <tbody>
                ${endpoints}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="profile-card">
            <h2>Read posts</h2>
            ${code(`curl "${base}/api/v1/posts?limit=5"`)}
            <p>Answer:</p>
            ${code(`{
  "ok": true,
  "posts": [
    {
      "id": 682,
      "content": "a-amusement on freebuff lets go",
      "image_url": null,
      "created_at": "2026-12-13T11:58:51.293Z",
      "url": "${base}/post.php?id=682",
      "author": {
        "username": "goodguy1080",
        "display_name": "goodguy",
        "avatar_url": "/assets/img/default-avatar.svg",
        "profile_url": "${base}/profile.php?u=goodguy1080"
      },
      "likes": 3,
      "comments": 1,
      "liked": false
    }
  ],
  "next_cursor": "2026-12-13T11:58:51.293Z|682"
}`)}
            <p>Paging: pass <code>next_cursor</code> back as <code>cursor</code>. It is <code>null</code> on the last page.</p>
            <p>Filters: <code>username</code> gives one person's posts. <code>limit</code> is 1 to 100 (default 20).</p>
            ${code(`curl "${base}/api/v1/posts?username=luma&limit=20&cursor=2026-11-13T20:00:00.000Z|674"`)}
        </div>

        <div class="profile-card">
            <h2>Write a post</h2>
            ${code(`curl -X POST "${base}/api/v1/posts" \\
  -H "Authorization: Bearer $AA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Hello from my script"}'`)}
            <p>With a photo, send the same request as <code>multipart/form-data</code> with a field named <code>image</code>:</p>
            ${code(`curl -X POST "${base}/api/v1/posts" \\
  -H "Authorization: Bearer $AA_TOKEN" \\
  -F "content=Look at this" \\
  -F "image=@photo.jpg"`)}
            <p>Images are JPEG, PNG, GIF or WebP, up to 5 MB. Text is up to 2000 characters.</p>
            <p>A new post answers <code>201</code> and the post object.</p>
        </div>

        <div class="profile-card">
            <h2>Likes and comments</h2>
            ${code(`curl -X POST "${base}/api/v1/posts/682/like" -H "Authorization: Bearer $AA_TOKEN"
curl -X DELETE "${base}/api/v1/posts/682/like" -H "Authorization: Bearer $AA_TOKEN"
curl "${base}/api/v1/posts/682/comments"
curl -X POST "${base}/api/v1/posts/682/comments" \\
  -H "Authorization: Bearer $AA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Nice post"}'`)}
            <p>Comments are up to 500 characters.</p>
        </div>

        <div class="profile-card">
            <h2>Delete a post</h2>
            ${code(`curl -X DELETE "${base}/api/v1/posts/682" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p>You can delete your own posts. Moderators and admins can delete any post.</p>
        </div>

        <div class="profile-card">
            <h2>Answers and errors</h2>
            <p>Every answer is JSON. A success has <code>"ok": true</code>. A failure has <code>"ok": false</code>, an <code>error</code> text in plain words, and a status code:</p>
            <table class="api-table">
                <thead><tr><th>Status</th><th>When</th></tr></thead>
                <tbody>
                    <tr><td>200</td><td>The request worked.</td></tr>
                    <tr><td>201</td><td>The post or comment was created.</td></tr>
                    <tr><td>400</td><td>Bad input, for example an empty post or a long text.</td></tr>
                    <tr><td>401</td><td>No token, or a token that is wrong or revoked.</td></tr>
                    <tr><td>403</td><td>The token may not do this, for example delete another person's post.</td></tr>
                    <tr><td>404</td><td>No such post, user or path.</td></tr>
                    <tr><td>405</td><td>Wrong method for this path.</td></tr>
                    <tr><td>429</td><td>Too many requests. Wait for the seconds in <code>Retry-After</code>.</td></tr>
                </tbody>
            </table>
        </div>

        <div class="profile-card">
            <h2>Other rules</h2>
            <ul>
                <li>Dates are ISO 8601 in UTC, for example <code>2026-12-13T11:58:51.293Z</code>.</li>
                <li>Any origin may call the API. The site sends CORS headers, so browser apps work too.</li>
                <li>Be gentle: the site is small. The limit is 60 requests a minute for each token or address.</li>
                <li>Posts and comments follow the same rules as the site. Spam is removed.</li>
            </ul>
        </div>

        <p class="muted">Note: this page covers version 1 only. Later versions get a new path, <code>/api/v2</code>, so version 1 keeps working.</p>
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}
