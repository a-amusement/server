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

    node test/e2e.mjs      # pages, posts, uploads, likes, comments, theme, settings, paging
    node test/admin.mjs    # admin roles and moderator delete (local database only)

`e2e.mjs` works against any copy of the app:

    BASE_URL=https://your-site.freebuff.site node test/e2e.mjs

## Deploy

    npm run build

This writes `dist/worker.js` and `dist/manifest.json`. Deploy the manifest to the site.
Add D1 storage as `DB` and R2 storage as `FILES` for each environment before the first deploy.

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
- Only the SHA-256 hash of a token is stored, in the `api_tokens` table.
- Code: `src/api-v1.js`. CORS is open, so browser apps can call it.
- Rate limit: 60 requests a minute for each token or client address, counted in the `api_rate`
  table. The limit is stepped in D1, so every isolate sees the same count. Over the limit the
  API answers `429` with `Retry-After`, and every answer carries `X-RateLimit-*` headers.

## Trends and landing cards

- `/trends` lists hashtags and topics from posts in the last 7 days. Hashtags in posts open a search for the tag.
- `/admin.php` has a Cards section for the feature cards on the landing page. The cards live in the
  `cards` table and start with the default list.

## Notes

- Session and CSRF handling match the PHP app: a session row holds the CSRF token, and every
  form and JSON write checks it.
- Uploaded images are checked by their first bytes, not by the file name, and are limited to 5 MB.
- Workers reject PBKDF2 iteration counts above 100000. That is why the number is lower than
  the 210000 you may see in other projects.
