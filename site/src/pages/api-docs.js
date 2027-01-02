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
    ['GET', '/api/v1/users/{username}', 'One profile with its post and follow counts.'],
    ['GET', '/api/v1/users/{username}/followers', 'People who follow an account. Query: limit.'],
    ['GET', '/api/v1/users/{username}/following', 'Accounts an account follows. Query: limit.'],
    ['POST', '/api/v1/users/{username}/follow', 'Follow an account. Needs a token.'],
    ['DELETE', '/api/v1/users/{username}/follow', 'Unfollow an account. Needs a token.'],
    ['POST', '/api/v1/users/{username}/block', 'Block an account. Needs a token.'],
    ['DELETE', '/api/v1/users/{username}/block', 'Unblock an account. Needs a token.'],
    ['POST', '/api/v1/users/{username}/mute', 'Mute an account. Needs a token.'],
    ['DELETE', '/api/v1/users/{username}/mute', 'Unmute an account. Needs a token.'],
    ['GET', '/api/v1/search', 'Search people and posts. Query: q, type, limit, cursor.'],
    ['GET', '/api/v1/trends', 'Trending hashtags and topics from the last 7 days. Query: limit.'],
    ['GET', '/api/v1/posts', 'Newest posts. Query: username, limit, cursor.'],
    ['POST', '/api/v1/posts', 'Create a post or quote post. Needs a token.'],
    ['GET', '/api/v1/posts/{id}', 'One post.'],
    ['DELETE', '/api/v1/posts/{id}', 'Delete a post you own. Needs a token.'],
    ['DELETE', '/api/v1/comments/{id}', 'Delete a comment you own. Needs a token.'],
    ['GET', '/api/v1/posts/{id}/comments', 'Comments on a post, oldest first.'],
    ['POST', '/api/v1/posts/{id}/comments', 'Add a comment. Needs a token.'],
    ['POST', '/api/v1/posts/{id}/like', 'Like a post. Needs a token.'],
    ['DELETE', '/api/v1/posts/{id}/like', 'Remove your like. Needs a token.'],
    ['POST', '/api/v1/posts/{id}/repost', 'Repost a post. Needs a token.'],
    ['DELETE', '/api/v1/posts/{id}/repost', 'Remove your repost. Needs a token.'],
    ['GET', '/api/v1/notifications', 'Notifications for new posts by people you follow, likes and comments. Needs a token. Query: after, limit.'],
    ['POST', '/api/v1/notifications/read', 'Mark notifications read. Needs a token. Body: up_to (optional).'],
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
            <p>Reading the feed, comments and search needs no token. Writing needs a personal token.</p>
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
            <p>New posts have their own limits: 40 posts an hour for one account, and a site-wide daily limit that holds new-post notifications to half of the daily database write allowance. Over a post limit the API answers <code>429</code> with <code>Retry-After</code> and the same <code>rate_limited</code> code.</p>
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
        "role": "user",
        "verified": false,
        "verified_badge": null,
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
            <h2>Search</h2>
            <p>Find people and posts. Reading needs no token.</p>
            ${code(`curl "${base}/api/v1/search?q=hello&type=all&limit=20"`)}
            <p>Answer:</p>
            ${code(`{
  "ok": true,
  "query": "hello",
  "users": [
    {
      "username": "alice",
      "display_name": "Alice",
      "bio": "",
      "avatar_url": "/assets/img/default-avatar.svg",
      "banner_url": null,
      "role": "user",
      "verified": false,
      "verified_badge": null,
      "followers": 2,
      "following": 3,
      "is_following": false,
      "created_at": "2026-12-13T11:58:51.293Z",
      "profile_url": "${base}/profile.php?u=alice"
    }
  ],
  "posts": [
    {
      "id": 682,
      "content": "hello from my script",
      "image_url": null,
      "created_at": "2026-12-13T11:58:51.293Z",
      "url": "${base}/post.php?id=682",
      "author": {
        "username": "alice",
        "display_name": "Alice",
        "role": "user",
        "verified": false,
        "verified_badge": null,
        "avatar_url": "/assets/img/default-avatar.svg",
        "profile_url": "${base}/profile.php?u=alice"
      },
      "likes": 0,
      "comments": 0,
      "liked": false
    }
  ],
  "next_cursor": null
}`)}
            <p><code>q</code> is required and holds up to 100 characters. Search is not case sensitive. Marks like <code>%</code> and <code>_</code> are plain text.</p>
            <p><code>type</code> is <code>all</code> (default), <code>users</code>, <code>posts</code> or <code>media</code> (posts with a photo). <code>users</code> returns people only. <code>limit</code> is 1 to 100 (default 20).</p>
            <p>Posts use <code>cursor</code> and <code>next_cursor</code> the same way as <code>/api/v1/posts</code>. Pass <code>next_cursor</code> back as <code>cursor</code> to get older matches.</p>
        </div>

        <div class="profile-card">
            <h2>Follows</h2>
            <p>Follow accounts to get a notification when they make a new post. Reading needs no token. Follow and unfollow need a token.</p>
            ${code(`curl -X POST "${base}/api/v1/users/luma/follow" -H "Authorization: Bearer $AA_TOKEN"
curl -X DELETE "${base}/api/v1/users/luma/follow" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p>Answer: <code>{"ok":true,"following":true,"followers":12}</code>. <code>POST</code> follows and <code>DELETE</code> unfollows. You can send each one more than once without a change. You cannot follow yourself: the answer is <code>400</code>.</p>
            ${code(`curl "${base}/api/v1/users/luma/followers?limit=20"
curl "${base}/api/v1/users/luma/following?limit=20"`)}
            <p>The answer holds a <code>users</code> list of user objects: <code>{"ok":true,"users":[...]}</code>. <code>limit</code> is 1 to 100 (default 20).</p>
            <p>Every user object, on these paths and on search, has <code>followers</code> and <code>following</code> counts. It also has <code>is_following</code>: <code>true</code> when the token's account follows that person. Without a token it is <code>false</code>.</p>
        </div>

        <div class="profile-card">
            <h2>Blocks and mutes</h2>
            <p>Block an account to stop follows and replies between you. A block removes follows both ways. Neither account can follow or reply to the other while the block stays. Posts and comments stay hidden from both accounts.</p>
            <p>Mute an account to hide their posts and comments from you only. A mute does not remove follows, and it does not tell the other account.</p>
            ${code(`curl -X POST "${base}/api/v1/users/luma/block" -H "Authorization: Bearer $AA_TOKEN"
curl -X DELETE "${base}/api/v1/users/luma/block" -H "Authorization: Bearer $AA_TOKEN"
curl -X POST "${base}/api/v1/users/luma/mute" -H "Authorization: Bearer $AA_TOKEN"
curl -X DELETE "${base}/api/v1/users/luma/mute" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p><code>POST</code> blocks or mutes, and <code>DELETE</code> removes it. The answer is <code>{"ok":true,"blocked":true}</code> or <code>{"ok":true,"muted":true}</code>. You cannot block or mute yourself: the answer is <code>400</code>. A follow request between blocked accounts answers <code>403</code> with code <code>blocked</code>.</p>
        </div>

        <div class="profile-card">
            <h2>Verified checkmarks</h2>
            <p>User objects, post authors, comment authors and notification actors have a <code>verified_badge</code> field. It tells you which checkmark to show next to the name:</p>
            <table class="api-table">
                <thead><tr><th>Value</th><th>Checkmark</th></tr></thead>
                <tbody>
                    <tr><td><code>"verified"</code></td><td>Blue checkmark. An admin gave the account the verified flag.</td></tr>
                    <tr><td><code>"staff"</code></td><td>Purple staff badge. The account has the <code>admin</code> role.</td></tr>
                    <tr><td><code>null</code></td><td>No checkmark.</td></tr>
                </tbody>
            </table>
            <p><code>verified</code> is <code>true</code> when an admin gave the blue checkmark. Admins show the purple staff badge even when <code>verified</code> is <code>false</code>. <code>role</code> stays <code>admin</code>, <code>moderator</code> or <code>user</code>.</p>
        </div>

        <div class="profile-card">
            <h2>Trends</h2>
            <p>See what people talk about now. Reading needs no token.</p>
            ${code(`curl "${base}/api/v1/trends?limit=10"`)}
            <p>Answer:</p>
            ${code(`{
  "ok": true,
  "window_days": 7,
  "trends": [
    {
      "label": "Electric buses",
      "query": "electric buses",
      "kind": "topic",
      "posts": 2,
      "likes": 1,
      "comments": 0,
      "url": "${base}/search?q=electric%20buses",
      "last_used_at": "2026-12-16T20:41:45.448Z"
    }
  ]
}`)}
            <p>A trend is a hashtag, a word or a short phrase from posts in the last 7 days. Hashtags need one post. Words and phrases need at least 2 posts. More posts, likes and comments move a trend up. A phrase hides its single words.</p>
            <p><code>limit</code> is 1 to 50 (default 10). <code>url</code> opens the search page for the trend. Hashtags in posts on the site link to the same search.</p>
        </div>

        <div class="profile-card">
            <h2>Notifications</h2>
            <p>Get a notification when another person makes a new post, likes your post or comments on your post. Reading needs a token. Each account sees its own list.</p>
            ${code(`curl "${base}/api/v1/notifications?limit=20" \\\n  -H "Authorization: Bearer $AA_TOKEN"`)}
            <p>Answer:</p>
            ${code(`{
  "ok": true,
  "unread": 1,
  "latest_id": 14,
  "notifications": [
    {
      "id": 14,
      "kind": "new_post",
      "post_id": 682,
      "comment": null,
      "created_at": "2026-12-22T17:05:00.000Z",
      "read": false,
      "actor": {
        "username": "luma",
        "display_name": "Luma",
        "role": "user",
        "verified": false,
        "verified_badge": null,
        "avatar_url": "/assets/img/default-avatar.svg",
        "profile_url": "${base}/profile.php?u=luma"
      },
      "post": {
        "id": 682,
        "content": "Hello from my script",
        "image_url": null,
        "created_at": "2026-12-22T17:05:00.000Z",
        "url": "${base}/home#post-682"
      }
    }
  ]
}`)}
            <p>A new post makes one notification for each active follower of the author, except the author. A like or a comment makes one notification for the post author, unless they did it themselves. <code>kind</code> is <code>new_post</code>, <code>like</code> or <code>comment</code>. A comment notification has a <code>comment</code> object with <code>id</code> and <code>content</code>; otherwise <code>comment</code> is <code>null</code>. When a post is deleted, its notifications are deleted too. Removing a like removes its notification, and deleting a comment removes the comment notification.</p>
            <p>For live updates, save <code>latest_id</code> and send it as <code>after</code>. The answer then holds only notifications with a higher id. <code>limit</code> is 1 to 50 (default 20).</p>
            <p>Mark notifications as read with <code>up_to</code> (an id), or with no body to mark all:</p>
            ${code(`curl -X POST "${base}/api/v1/notifications/read" \\\n  -H "Authorization: Bearer $AA_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '{"up_to":14}'`)}
            <p>The answer has the new unread count: <code>{"ok":true,"unread":0}</code>.</p>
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
            <p>Add <code>quote_post_id</code> to quote an existing post. The post needs text, a photo, or a quote:</p>
            ${code(`curl -X POST "${base}/api/v1/posts" \\
  -H "Authorization: Bearer $AA_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"My take","quote_post_id":682}'`)}
            <p>A new post answers <code>201</code> and the post object. A quote post has a <code>quote</code> object with the quoted post.</p>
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
            <p>Comments are up to 500 characters. A like or comment on another person's post tells the post author in their notifications.</p>
        </div>

        <div class="profile-card">
            <h2>Repost a post</h2>
            ${code(`curl -X POST "${base}/api/v1/posts/682/repost" -H "Authorization: Bearer $AA_TOKEN"
curl -X DELETE "${base}/api/v1/posts/682/repost" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p><code>POST</code> adds one repost for your account and <code>DELETE</code> removes it. The answer has <code>reposted</code> and <code>reposts</code>.</p>
            <p>Post lists show your repost as the original post with a <code>reposted_by</code> object. Post objects have <code>reposts</code> and <code>reposted</code> fields.</p>
        </div>

        <div class="profile-card">
            <h2>Delete a post</h2>
            ${code(`curl -X DELETE "${base}/api/v1/posts/682" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p>You can delete your own posts. Moderators and admins can delete any post.</p>
        </div>

        <div class="profile-card">
            <h2>Delete a comment</h2>
            ${code(`curl -X DELETE "${base}/api/v1/comments/12" -H "Authorization: Bearer $AA_TOKEN"`)}
            <p>You can delete your own comments. Moderators and admins can delete any comment.</p>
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
                    <tr><td>403</td><td>The token may not do this, for example delete another person's post or comment, or follow a blocked account.</td></tr>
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
                <li>Users, post authors, comment authors and notification actors have <code>role</code>, <code>verified</code> and <code>verified_badge</code> fields. <code>verified</code> is <code>true</code> when an admin gave the account a blue checkmark. <code>verified_badge</code> is <code>"verified"</code> for the blue checkmark, <code>"staff"</code> for the purple staff badge (all admins), or <code>null</code> for no checkmark. User objects also have <code>followers</code>, <code>following</code> and <code>is_following</code>.</li>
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
