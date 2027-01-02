# a-amusement on Freebuff Sites

This folder is the same app as the PHP server in the repository root, written for
Freebuff Sites. Freebuff Sites runs JavaScript Workers on Cloudflare, so it cannot run PHP.
The Worker keeps the same pages, the same URLs and the same look.

| PHP server | Sites version |
| --- | --- |
| PostgreSQL | D1 (SQLite), binding `DB` |
| Local `uploads/` folder | R2 bucket, binding `FILES` |
| PHP sessions in a cookie | `sessions` table in D1, cookie `aa_sid` |
| `password_hash()` (bcrypt) | PBKDF2-SHA256, 100000 iterations |

The tables are created on the first request, so a new database needs no setup step.

## Local development

    npm install
    npm run dev

Then open <http://127.0.0.1:8787>. The dev server uses a local D1 database and a local
R2 bucket in `.wrangler/state`.

### A fresh clone has no data file

A fresh clone has no `src/seed.json` file and no `import/` folder. The build reads
`src/seed.json`, so the build stops without it. To build and run the site:

1. Run `npm install`.
2. Make `src/seed.json` with empty lists:
   `{"marker":"empty","users":[],"posts":[],"likes":[]}`
3. Run `npm run dev`.

To load the old accounts and posts, put the PostgreSQL dumps in `import/` and run
`node import/build-seed.mjs`. That writes `src/seed.json`. Both items hold real email
addresses and password hashes, so they stay out of git on purpose. Set `SEED_IMPORT=off`
to skip the import.

## Tests

    node test/e2e.mjs      # pages, posts, post pages, uploads, likes, comments, theme, settings, banners, paging
    node test/admin.mjs    # admin roles, verification, moderation, appeals and the signup switch (local database only)

`e2e.mjs` works against any copy of the app:

    BASE_URL=https://your-site.freebuff.site node test/e2e.mjs

## Deploy

    npm run build

This writes `dist/worker.js` and `dist/manifest.json`. Deploy the manifest to the site.
Add D1 storage as `DB` and R2 storage as `FILES` for each environment before the first deploy.

The Publish button runs `npm run build` in the repository root. The root `package.json`
calls `site/publish-build.mjs`, which installs `site/node_modules` when it is missing and
runs the build in `site/`. The root `wrangler.jsonc` points at `site/dist/worker.js` and
keeps the `DB` and `FILES` bindings. Local development still uses `site/wrangler.jsonc`.

## Make yourself an admin

Every new account starts as `user`. After you register, run this once in the site's D1 console:

    UPDATE users SET role = 'admin' WHERE username = 'your-name';

## API for custom clients

The JSON API lives under `/api/v1`. Its documentation page is `/api-docs` (source:
`src/pages/api-docs.js`), reachable from Settings and from `/api-docs` on the site.

- Reads are open. Writes need a personal token: create one in Settings, send it as
  `Authorization: Bearer aa_...`.
- Search: `GET /api/v1/search?q=...` finds people and posts (types: all, users, posts, media).
- Trends: `GET /api/v1/trends?limit=10` lists hashtags and topics from the last 7 days.
- Notifications: `GET /api/v1/notifications?after=&limit=20` and `POST /api/v1/notifications/read`
  need a token. New posts by people you follow, likes and comments make notifications; see Live notifications.
- Follows: user objects include `followers`, `following` and `is_following`.
  `POST` and `DELETE /api/v1/users/{username}/follow` follow and unfollow. The lists are
  `GET /api/v1/users/{username}/followers` and `GET /api/v1/users/{username}/following`.
- Verified checkmarks: user objects, post authors, comment authors and notification actors
  include `verified_badge` (`verified`, `staff` or `null`).
- Only the SHA-256 hash of a token is stored, in the `api_tokens` table.
- Code: `src/api-v1.js`. CORS is open, so browser apps can call it.
- Rate limit: 60 requests a minute for each token or client address, counted in the `api_rate`
  table. The limit is stepped in D1, so every isolate sees the same count. Over the limit the
  API answers `429` with `Retry-After`, and every answer carries `X-RateLimit-*` headers.

## Reposts and quote posts

- A repost shares an existing post. It is stored as a row in `posts` with `repost_of_id` set and
  no text or image. One user can repost a post once. The repost shows on the home feed and on the
  reposter's profile with a "reposted" note. `POST /api/repost.php` toggles it; the public API has
  `POST` and `DELETE /api/v1/posts/{id}/repost`.
- A quote post is a new post with `quote_post_id` set. It can have its own text, a photo, or both,
  and shows the quoted post inside a box. The Quote button opens the home composer with the quoted
  post attached (`/home?quote={id}`). Empty posts are allowed only when they quote a post.
- When a post is deleted, its reposts go too, open reports close, and quote posts stay up with the
  quote link cleared. Terminating an account does the same for its posts.

## Post pages and profile banners

- A click on a post card opens `/post.php?id={id}`. The page shows the post, its comments and a reply form.
  A repost opens the original post. A missing or deleted post answers `404`. A click on a quoted post
  opens the quoted post. The public API already uses this URL for post links.
- A profile can have a banner image. Upload it in Settings. The image goes to R2 under `uploads/banners/`,
  and the `users` table keeps its path in `banner_path`. The profile page shows it at the top when set.
- To go back to the default banner, tick "Remove banner (use the default)" in Settings and save.
  The API then returns `banner_url: null`.

## Terminated accounts and appeals

- An admin terminates an account with a reason. The reason is stored in `users.status_reason`.
  When the user logs in again, the site opens `/terminated` (also `/terminated.php`). It shows the
  caption "This account terminates here", the reason and an appeal form. That session only opens
  this screen: every other page sends the user back to `/terminated`, and `/logout.php` signs out.
- Appeals live in the `appeals` table with `message`, `status` (`open`, `accepted` or `denied`),
  `resolved_by` and `resolved_at`. A user can have one open appeal. After a denial, a new appeal
  is possible 24 hours later.
- Admins see open appeals in `/admin.php`. Accept restores the account to `active` and clears the
  reason. Deny closes the appeal and keeps the account terminated.

## Verified accounts

- An admin can give an account a blue checkmark with Verify in the Users table on `/admin.php`.
  The flag lives in `users.verified` (0 or 1). Unverify clears it. Moderators cannot change it.
  Terminated accounts cannot be verified.
- Admins (`users.role = 'admin'`) always show a purple staff badge, with or without the verified
  flag. It has the class `verified-badge verified-badge-staff`.
- The badge shows next to the name on the profile page, on post cards and quote posts, on
  comments, on search person cards, in the admin user table and in the home account card. The
  public API adds `verified`, `verified_badge` and `role` to user objects, post authors, comment
  authors and notification actors. `verified_badge` is `verified` for the blue checkmark, `staff`
  for the purple staff badge, or `null` for no checkmark. The web comment and notification API
  also sends `role` and `verified_badge`. Code: `verifiedBadge()` and `verifiedBadgeType()` in
  `src/util.js`, browser copies in `assets/js/app.js`, styles in `assets/css/main.css`.

## Follows

- A signed-in user can follow another account from its profile page. The button shows Follow or
  Following. Guests see "Log in to follow". Profiles show follower and following counts, with
  links to `/followers?u={username}` and `/following?u={username}`. Those pages list accounts.
- Follows live in the `follows` table: one row for each follower and followed pair, with a unique
  key on the pair and a check that stops self-follows. Terminating an account deletes its follows.
- A block removes follows both ways and stops new follows between the two accounts. See Blocks and mutes.
- Web API: `POST /api/follow.php` with `{ "username": "name" }` toggles the follow and answers
  `{ "ok": true, "following": true, "followers": 12 }`. It needs the session cookie and CSRF.
- Public API: user objects include `followers`, `following` and `is_following` (for the token's
  account). `POST` and `DELETE /api/v1/users/{username}/follow` follow and unfollow. The lists
  are `GET /api/v1/users/{username}/followers` and `/following`. See `/api-docs`.
- Code: `src/follows.js`, routes in `src/index.js`, `src/api.js` and `src/api-v1.js`.

## Blocks and mutes

- A signed-in user can block or mute another account from its profile page. The profile shows
  Block/Mute buttons, or Unblock/Unmute when the state is on. Settings also lists blocked and
  muted accounts with buttons to undo each one.
- A block removes follows both ways. While the block stays, neither account can follow or reply to
  the other. Posts, comments, search results, trends and notifications stay hidden from both
  accounts. Existing comments are kept but hidden.
- A mute hides posts, comments, search results, trends and notifications from the muter only. The
  muted account is not told, and can still follow and reply. The muter does not see those replies.
- Web API: `POST /api/block.php` and `POST /api/mute.php` toggle the state with
  `{ "username": "name" }`. They need the session cookie and CSRF, and answer
  `{ "ok": true, "blocked": true }` or `{ "ok": true, "muted": true }`. The same call turns it off.
- Public API: `POST` and `DELETE /api/v1/users/{username}/block` and `/mute`. A follow between
  blocked accounts answers `403` with `code: "blocked"`. Content lists hide blocked and muted
  accounts for the token's user. See `/api-docs`.
- Code: `src/relations.js`, tables `blocks` and `mutes` in `src/db.js`. Terminating an account
  deletes its blocks and mutes. The follow, feed, comment, search, trend and notification
  queries apply the rules from `src/relations.js`.

## Smooth page loading

- Page changes fade out and in with cross-document view transitions (`@view-transition` in
  `assets/css/main.css`). Browsers without this support load pages as before.
- `assets/js/nav.js` shows a thin loading bar at the top when a page load takes a moment. It
  loads on every page and hides the bar when the load fails or the page comes back from cache.
- The Post button and the Reply button show "Posting…" with a spinner while the post is sent.
  If sending fails, the buttons return to normal. Users who prefer reduced motion get no
  animations.

## Trends and landing cards

- `/trends` lists hashtags and topics from posts in the last 7 days. Hashtags in posts open a search for the tag.
- `/admin.php` has a Cards section for the feature cards on the landing page. The cards live in the
  `cards` table and start with the default list.

## Live notifications

- A new post makes a notification for each active follower of the author, except the author.
  A like or a comment makes one notification for the post author, unless they did it themselves. Each row has a
  `kind`: `new_post`, `like` or `comment`. Blocked and muted accounts do not make notifications. The rows live in the `notifications` table. When a post
  is deleted, its notifications go too. Removing a like removes its notification, and deleting a
  comment removes the comment notification.
- Signed-in pages show a bell with an unread count. The page checks `/api/notifications.php` every
  15 seconds while it is open. A new post shows a toast, and a browser Notification when the user
  turns alerts on in the bell panel. Alerts work while the site is open in a tab.
- Clicking the toast, a bell item or the browser alert marks that notification read and opens
  the post. When the post is on an older feed page, `/home` loads older pages until it shows.
  When the post is newer than the loaded feed, the page reloads to show it.
- `/api/notifications.php` needs the session cookie, and CSRF for `mark_read` / `mark_all`.
- Code: `src/notifications.js`, the bell in `src/layout.js`, and the client code in `assets/js/app.js`.
- Service worker: `assets/js/sw.js` is served at `/sw.js` and registered on signed-in pages.
  It does not cache pages. It shows a notification for each push message and opens the post when
  the user clicks it. Push messages are JSON: `{ title, body, url, tag, icon }`.
  The server does not send push messages yet (that needs push keys and saved subscriptions).

## Moderation

- Signed-in users can report a post or a comment. Reports go to the `reports` table.
  `/admin.php` opens for admins and moderators. Moderators see the signup switch and open reports;
  admins also see users, cards and recent posts. Both can delete a reported post or comment, or dismiss the report.
- Moderators and admins can close signup for a while with the switch on `/admin.php`. The value is
  stored as `signup_closed` in the `settings` table. While signup is closed, `/register.php` shows a
  message, the signup form answers `403`, and Freebuff linking cannot make a new account. Existing
  users can still log in and link an account.
- Comment authors, moderators and admins can delete a comment from the feed. The JSON API has
  `DELETE /api/v1/comments/{id}`.
- `/admin.php` can suspend or terminate a user. A suspended user is signed out at once and cannot
  sign in again until an admin restores the account. A terminated account is closed for good:
  its posts, comments, likes, follows, tokens and links are deleted. A terminated profile answers 404.

## Notes

- The login form blocks an account after 10 wrong passwords in 15 minutes, and an address after
  30 wrong passwords in 15 minutes. Over the limit it answers `429` with `Retry-After`.
- The signup form allows 10 new accounts from one address in an hour. Both form limits use the
  `api_rate` table, like the public API limit. Code: `src/limits.js`.
- New posts are limited to 40 per account in an hour. All accounts together can make new posts
  only while their notifications stay under 10,000 rows in a UTC day. Each new post writes one
  notification row for each active follower of the author, so the daily database write allowance
  of 20,000 rows cannot be used up by a burst. Over a limit the web API answers `429` with
  `Retry-After`, and the public API answers `429` with `code: "rate_limited"`. Code: `src/limits.js`.
- Session and CSRF handling match the PHP app: a session row holds the CSRF token, and every
  form and JSON write checks it.
- Uploaded images are checked by their first bytes, not by the file name, and are limited to 5 MB.
- Workers reject PBKDF2 iteration counts above 100000. That is why the number is lower than
  the 210000 you may see in other projects.
