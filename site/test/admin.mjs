// Checks the admin page and moderator delete against local D1.
// Run with `npm run dev` running. It works after test/e2e.mjs, or alone on a fresh database:
// it makes its own plain alice and bob accounts and its own posts when they are missing.
import { execFileSync } from 'node:child_process';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
let pass = 0;
const fails = [];

function check(name, ok, detail = '') {
  if (ok) {
    pass++;
    console.log('PASS  ' + name);
  } else {
    fails.push(name + (detail ? ' :: ' + detail : ''));
    console.log('FAIL  ' + name + (detail ? ' :: ' + detail : ''));
  }
}

function wrangler(statement, json = false) {
  const args = ['wrangler', 'd1', 'execute', 'a-amusement', '--local', '--config', 'wrangler.jsonc'];
  if (json) args.push('--json');
  args.push('--command', statement);
  return execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function sql(statement) {
  wrangler(statement);
}

function sqlOne(statement) {
  let out;
  try {
    out = wrangler(statement, true);
  } catch {
    return null; // No table yet, so no row yet.
  }
  const start = out.indexOf('[');
  if (start < 0) return null;
  const data = JSON.parse(out.slice(start));
  const first = Array.isArray(data) ? data[0] : data;
  return (first.results || [])[0] || null;
}

function userId(username) {
  const safe = username.replace(/'/g, "''");
  const row = sqlOne(`SELECT id FROM users WHERE username = '${safe}'`);
  return row ? Number(row.id) : 0;
}

const jar = new Map();
const cookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

async function req(path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, Object.assign({}, options, { headers, redirect: 'manual' }));
  for (const sc of res.headers.getSetCookie()) {
    const pair = sc.split(';')[0];
    const eq = pair.indexOf('=');
    const value = pair.slice(eq + 1);
    if (value === '' || /Max-Age=0/i.test(sc)) jar.delete(pair.slice(0, eq));
    else jar.set(pair.slice(0, eq), value);
  }
  const text = await res.text();
  return { status: res.status, location: res.headers.get('Location'), text };
}

const csrf = (html) => (html.match(/name="csrf-token" content="([^"]+)"/) || [, ''])[1];

async function login(email) {
  jar.clear();
  const page = await req('/login.php');
  const form = new URLSearchParams({ email, password: 'secret123', _csrf: csrf(page.text) });
  const res = await req('/login.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  return res;
}

async function register(username, email) {
  jar.clear();
  const page = await req('/register.php');
  const form = new URLSearchParams({ username, email, password: 'secret123', display_name: username, _csrf: csrf(page.text) });
  return req('/register.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
}

async function ensureAccount(username, email) {
  let id = userId(username);
  if (!id) {
    const res = await register(username, email);
    if (res.status !== 302) throw new Error(`could not register ${username}: ${res.status} ${res.text.slice(0, 120)}`);
    id = userId(username);
  }
  if (!id) throw new Error(`no database row for ${username}`);
  return id;
}

function userRow(html, username) {
  return html.split('<tr>').find((row) => row.includes(`<strong>@${username}</strong>`)) || '';
}

function postFormId(html, text) {
  const rows = html.split('<div class="admin-post-row">');
  const row = rows.find((r) => r.includes(text)) || '';
  const m = row.match(/name="post_id" value="(\d+)"/);
  return m ? m[1] : '';
}

async function makePost(csrfToken, content) {
  const form = new FormData();
  form.set('content', content);
  return req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, body: form });
}

async function main() {
  // Make or find plain alice and bob, so the test does not depend on test/e2e.mjs.
  const aliceId = await ensureAccount('alice', 'alice@example.com');
  await ensureAccount('bob', 'bob@example.com');
  sql("UPDATE users SET role = 'admin' WHERE username = 'alice'");

  const loggedIn = await login('alice@example.com');
  check('admin can log in', loggedIn.status === 302 && loggedIn.location === '/home', `${loggedIn.status}`);

  // Alice needs one post for the moderator to delete and one for the admin page to delete.
  const aliceHome = await req('/home');
  const aliceToken = csrf(aliceHome.text);
  const modTarget = await makePost(aliceToken, 'moderation target post');
  check('alice can make a moderation target post', modTarget.status === 200, modTarget.text.slice(0, 120));
  const adminTarget = await makePost(aliceToken, 'admin delete target post');
  check('alice can make an admin delete target post', adminTarget.status === 200, adminTarget.text.slice(0, 120));

  const admin = await req('/admin.php');
  check('admin page is 200 for an admin', admin.status === 200, String(admin.status));
  check('admin page lists users', admin.text.includes('@alice') && admin.text.includes('@bob'));
  check('admin page lists recent posts', admin.text.includes('admin delete target post'));
  const token = csrf(admin.text);

  const roleForms = admin.text.match(/name="user_id" value="(\d+)"/g) || [];
  check('admin page has role forms', roleForms.length >= 2, String(roleForms.length));

  // Promote bob to moderator
  const bobId = userId('bob');
  check('found bob id', bobId > 0, String(bobId));

  const promoteForm = new URLSearchParams({ action: 'set_role', user_id: String(bobId), role: 'moderator', _csrf: token });
  const promoted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: promoteForm.toString(),
  });
  check('role can be changed', promoted.status === 200 && promoted.text.includes('Role updated.'), promoted.text.slice(0, 160));
  check('bob is shown as moderator', userRow(promoted.text, 'bob').includes('<option value="moderator" selected>moderator</option>'));

  // Admin deletes a post from the admin page
  const postId = postFormId(promoted.text, 'admin delete target post');
  const deleteForm = new URLSearchParams({ action: 'delete_post', post_id: postId || '0', _csrf: csrf(promoted.text) });
  const deleted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: deleteForm.toString(),
  });
  check('admin can delete a post', deleted.status === 200 && deleted.text.includes('Post deleted.') && !deleted.text.includes('admin delete target post'), deleted.text.slice(0, 160));

  // Moderator can delete another user's post
  const bobLogin = await login('bob@example.com');
  check('moderator can log in', bobLogin.status === 302);
  const feed = await req('/home');
  const aliceFeed = await req('/api/feed.php?user=alice');
  const aliceHtml = JSON.parse(aliceFeed.text).html || '';
  const victimId = (aliceHtml.match(/class="post-card" data-post-id="(\d+)"/) || [])[1];
  check('alice still has a post to moderate', Boolean(victimId), aliceFeed.text.slice(0, 120));

  const modDelete = await req('/api/delete-post.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(feed.text) },
    body: JSON.stringify({ post_id: Number(victimId) }),
  });
  check('moderator can delete another user post', modDelete.status === 200, modDelete.text.slice(0, 120));

  // Admin role cannot be removed by the admin himself
  const aliceLogin = await login('alice@example.com');
  check('admin logs back in', aliceLogin.status === 302);
  const page = await req('/admin.php');
  const demote = new URLSearchParams({ action: 'set_role', user_id: String(aliceId), role: 'user', _csrf: csrf(page.text) });
  const demoted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: demote.toString(),
  });
  check('admin cannot demote himself', demoted.text.includes('You cannot remove your own admin role.'));
  check('alice is still an admin', userRow(demoted.text, 'alice').includes('<option value="admin" selected>admin</option>'));

  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) {
    fails.forEach((f) => console.log(' - ' + f));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test run crashed:', err);
  process.exit(1);
});
