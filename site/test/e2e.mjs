// End-to-end test of the Sites Worker against local D1 and R2 (wrangler dev).
// Run: node test/e2e.mjs   (with `npm run dev` in another terminal)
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

const jar = new Map();

function cookieHeader() {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function req(path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, Object.assign({}, options, { headers, redirect: 'manual' }));
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const sc of setCookies) {
    const pair = sc.split(';')[0];
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    if (value === '' || /Max-Age=0/i.test(sc)) jar.delete(name);
    else jar.set(name, value);
  }
  const text = await res.text();
  return { status: res.status, location: res.headers.get('Location'), text, type: res.headers.get('Content-Type') };
}

function csrf(html) {
  const m = html.match(/name="csrf-token" content="([^"]+)"/);
  return m ? m[1] : '';
}

function postIds(html) {
  return [...html.matchAll(/class="post-card" data-post-id="(\d+)"/g)].map((m) => Number(m[1]));
}

const pngBytes = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  )
);

async function register(username, email) {
  const page = await req('/register.php');
  const token = csrf(page.text);
  const form = new URLSearchParams({ username, email, password: 'secret123', display_name: username, _csrf: token });
  const res = await req('/register.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  return { res, token };
}

async function makePost(token, content, withImage = false) {
  const form = new FormData();
  form.set('content', content);
  if (withImage) form.set('image', new File([pngBytes], 'pixel.png', { type: 'image/png' }));
  return req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': token }, body: form });
}

async function main() {
  // Unique names, so the test can run again against the same database.
  const RUN = Date.now().toString(36).slice(-5);
  const ALICE = 'alice' + RUN;
  const BOB = 'bob' + RUN;

  const landing = await req('/');
  check('landing page is 200', landing.status === 200, String(landing.status));
  check('landing has hero svg', landing.text.includes('<svg') && landing.text.includes('hero-logo'));
  check('landing has css + js', landing.text.includes('/assets/css/main.css') && landing.text.includes('/assets/js/theme.js'));
  check('landing footer has year', landing.text.includes(String(new Date().getUTCFullYear())));

  const about = await req('/about.php');
  check('about page is 200', about.status === 200);
  check('about has association text', about.text.includes('The OneLyte Association'));

  const homeGuest = await req('/home');
  check('guest feed redirects to login', homeGuest.status === 302 && homeGuest.location === '/login.php', `${homeGuest.status} ${homeGuest.location}`);

  const profileGuest = await req('/profile.php?u=nobody');
  check('unknown profile is 404', profileGuest.status === 404, String(profileGuest.status));

  const guestLike = await req('/api/like.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"post_id":1}' });
  check('guest like is 401', guestLike.status === 401, String(guestLike.status));

  const alice = await register(ALICE, ALICE + '@example.com');
  check('register alice redirects to feed', alice.res.status === 302 && alice.res.location === '/home', `${alice.res.status} ${alice.res.location}`);
  check('register sets session cookie', jar.has('aa_sid'));

  const home = await req('/home');
  check('feed page is 200', home.status === 200, String(home.status));
  check('feed has compose form', home.text.includes('id="compose-form"'));
  const aliceToken = csrf(home.text);
  check('feed has csrf token', aliceToken.length > 20);

  const noCsrf = await req('/api/posts.php', { method: 'POST', body: new FormData() });
  check('post without csrf is 419', noCsrf.status === 419, String(noCsrf.status));

  const empty = await makePost(aliceToken, '   ');
  check('empty post is rejected', empty.status === 400, String(empty.status));

  const p1 = await makePost(aliceToken, 'Hello from the Worker');
  const p1json = JSON.parse(p1.text);
  check('text post is created', p1.status === 200 && p1json.ok && p1json.post_id > 0, p1.text.slice(0, 120));

  const p2 = await makePost(aliceToken, 'A picture', true);
  const p2json = JSON.parse(p2.text);
  check('image post is created', p2.status === 200 && p2json.ok, p2.text.slice(0, 120));

  const feedAfter = await req('/home');
  check('feed shows new post text', feedAfter.text.includes('Hello from the Worker'));
  const imageMatch = feedAfter.text.match(/\/uploads\/posts\/[0-9a-f]+\.png/);
  check('feed shows uploaded image path', Boolean(imageMatch), feedAfter.text.slice(0, 80));
  if (imageMatch) {
    const img = await req(imageMatch[0]);
    check('uploaded image is served from R2', img.status === 200 && img.type.startsWith('image/png'), `${img.status} ${img.type}`);
  }

  const badForm = new FormData();
  badForm.set('content', 'not an image');
  badForm.set('image', new File([new TextEncoder().encode('hello there, i am text')], 'x.png', { type: 'image/png' }));
  const bad = await req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': aliceToken }, body: badForm });
  check('fake image is rejected', bad.status === 400 && JSON.parse(bad.text).error.includes('Unsupported'), bad.text.slice(0, 120));

  const like1 = await req('/api/like.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ post_id: p1json.post_id }) });
  const like1json = JSON.parse(like1.text);
  check('like works', like1.status === 200 && like1json.liked === true && like1json.likes === 1, like1.text.slice(0, 120));
  const like2 = await req('/api/like.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ post_id: p1json.post_id }) });
  const like2json = JSON.parse(like2.text);
  check('unlike works', like2.status === 200 && like2json.liked === false && like2json.likes === 0, like2.text.slice(0, 120));

  const likeBadCsrf = await req('/api/like.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ post_id: p1json.post_id }) });
  check('like without csrf is 419', likeBadCsrf.status === 419, String(likeBadCsrf.status));

  const c1 = await req('/api/comments.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ post_id: p1json.post_id, content: 'First comment' }) });
  const c1json = JSON.parse(c1.text);
  check('comment is created', c1.status === 200 && c1json.ok && c1json.comments === 1, c1.text.slice(0, 120));
  check('comment reply has author', c1json.comment && c1json.comment.username === ALICE && c1json.comment.time_ago === 'just now', c1.text.slice(0, 200));
  const list = await req(`/api/comments.php?post_id=${p1json.post_id}`);
  const listJson = JSON.parse(list.text);
  check('comment list works', list.status === 200 && listJson.comments.length === 1 && listJson.comments[0].content === 'First comment');

  const longComment = await req('/api/comments.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ post_id: p1json.post_id, content: 'x'.repeat(501) }) });
  check('too long comment is rejected', longComment.status === 400, String(longComment.status));

  const theme = await req('/api/theme.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ theme: 'dark' }) });
  check('theme saves', theme.status === 200, theme.text.slice(0, 120));
  const homeDark = await req('/home');
  check('saved theme is used on the page', homeDark.text.includes('data-theme="dark"'));
  const badTheme = await req('/api/theme.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken }, body: JSON.stringify({ theme: 'neon' }) });
  check('bad theme is rejected', badTheme.status === 400, String(badTheme.status));

  const settings = await req('/settings.php');
  const settingsToken = csrf(settings.text);
  const settingsForm = new FormData();
  settingsForm.set('display_name', 'Alice A');
  settingsForm.set('bio', 'Line one\nLine two');
  settingsForm.set('theme', 'light');
  settingsForm.set('_csrf', settingsToken);
  settingsForm.set('avatar', new File([pngBytes], 'avatar.png', { type: 'image/png' }));
  const saved = await req('/settings.php', { method: 'POST', body: settingsForm });
  check('settings save with avatar', saved.status === 200 && saved.text.includes('Profile updated.'), saved.text.slice(0, 200));

  const profile = await req('/profile.php?u=' + ALICE);
  check('profile page is 200', profile.status === 200, String(profile.status));
  check('profile shows display name and bio', profile.text.includes('Alice A') && profile.text.includes('Line one'));
  check('avatar is stored and shown', /\/uploads\/avatars\/[0-9a-f]+\.png/.test(profile.text));

  const bob = await register(BOB, BOB + '@example.com');
  check('register bob works', bob.res.status === 302);
  const bobHome = await req('/home');
  const bobToken = csrf(bobHome.text);

  const bobDelete = await req('/api/delete-post.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ post_id: p1json.post_id }) });
  check('cannot delete another user post', bobDelete.status === 403, bobDelete.text.slice(0, 120));

  const bobPost = await makePost(bobToken, 'Bob was here');
  const bobPostId = JSON.parse(bobPost.text).post_id;
  const bobOwnDelete = await req('/api/delete-post.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ post_id: bobPostId }) });
  check('can delete own post', bobOwnDelete.status === 200, bobOwnDelete.text.slice(0, 120));
  const afterDelete = await req('/api/feed.php');
  check('deleted post is gone', !afterDelete.text.includes(`data-post-id="${bobPostId}"`));

  const missingDelete = await req('/api/delete-post.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ post_id: 999999 }) });
  check('delete missing post is 404', missingDelete.status === 404, String(missingDelete.status));

  const created = [];
  for (let i = 0; i < 33; i++) {
    const res = await makePost(bobToken, `bulk post ${i}`);
    const json = JSON.parse(res.text);
    if (json.ok) created.push(json.post_id);
  }
  check('33 bulk posts created', created.length === 33, String(created.length));

  const seen = [];
  let cursor = '';
  let pages = 0;
  let hasMore = true;
  while (hasMore && pages < 10) {
    const res = await req('/api/feed.php' + (cursor ? `?before=${encodeURIComponent(cursor)}` : ''));
    const json = JSON.parse(res.text);
    const ids = postIds(json.html);
    seen.push(...ids);
    pages++;
    hasMore = json.has_more;
    cursor = json.next_cursor;
    if (!ids.length) break;
  }
  const unique = new Set(seen);
  check('paging returns no repeats', unique.size === seen.length, `${seen.length} cards, ${unique.size} unique`);
  check('paging ends cleanly', hasMore === false, String(hasMore));
  const createdIds = [p1json.post_id, p2json.post_id, ...created];
  check('paging covered every post this run made', createdIds.every((id) => unique.has(id)), `${seen.length} cards in ${pages} pages`);
  check('first page holds 30', postIds(JSON.parse((await req('/api/feed.php')).text).html).length === 30);

  jar.clear();
  const guestFeed = await req('/api/feed.php');
  check('guest can read the feed api', guestFeed.status === 200 && JSON.parse(guestFeed.text).ok === true);
  check('guest feed has no delete buttons', !JSON.parse(guestFeed.text).html.includes('delete-post'));

  const guestPost = await req('/api/posts.php', { method: 'POST', body: new FormData() });
  check('guest cannot post', guestPost.status === 401, String(guestPost.status));

  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) {
    console.log('\nFailures:');
    fails.forEach((f) => console.log(' - ' + f));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test run crashed:', err);
  process.exit(1);
});
