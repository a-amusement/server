// Checks the admin page and moderator delete against local D1.
// Run after test/e2e.mjs, with `npm run dev` running.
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

function sql(statement) {
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'a-amusement', '--local', '--config', 'wrangler.jsonc', '--command', statement],
    { stdio: 'pipe' }
  );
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

async function main() {
  sql("UPDATE users SET role = 'admin' WHERE username = 'alice'");
  const loggedIn = await login('alice@example.com');
  check('admin can log in', loggedIn.status === 302 && loggedIn.location === '/home', `${loggedIn.status}`);

  const admin = await req('/admin.php');
  check('admin page is 200 for an admin', admin.status === 200, String(admin.status));
  check('admin page lists users', admin.text.includes('@alice') && admin.text.includes('@bob'));
  check('admin page lists recent posts', admin.text.includes('bulk post'));
  const token = csrf(admin.text);

  const bobRow = admin.text.match(/name="user_id" value="(\d+)"/g) || [];
  check('admin page has role forms', bobRow.length >= 2, String(bobRow.length));

  // Promote bob to moderator
  const bobId = admin.text.match(/@bob[\s\S]*?name="user_id" value="(\d+)"/);
  check('found bob id', Boolean(bobId));

  const promoteForm = new URLSearchParams({ action: 'set_role', user_id: bobId ? bobId[1] : '0', role: 'moderator', _csrf: token });
  const promoted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: promoteForm.toString(),
  });
  check('role can be changed', promoted.status === 200 && promoted.text.includes('Role updated.'), promoted.text.slice(0, 160));
  check('bob is shown as moderator', promoted.text.includes('<option value="moderator" selected>moderator</option>'));

  // Admin deletes a post from the admin page
  const postId = (promoted.text.match(/name="post_id" value="(\d+)"/) || [])[1];
  const deleteForm = new URLSearchParams({ action: 'delete_post', post_id: postId || '0', _csrf: csrf(promoted.text) });
  const deleted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: deleteForm.toString(),
  });
  check('admin can delete a post', deleted.status === 200 && deleted.text.includes('Post deleted.'), deleted.text.slice(0, 160));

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
  const ownRow = page.text.match(/@alice[\s\S]*?name="user_id" value="(\d+)"/);
  const demote = new URLSearchParams({ action: 'set_role', user_id: ownRow ? ownRow[1] : '0', role: 'user', _csrf: csrf(page.text) });
  const demoted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: demote.toString(),
  });
  check('admin cannot demote himself', demoted.text.includes('You cannot remove your own admin role.'));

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
