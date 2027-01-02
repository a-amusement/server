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

async function login(email, password = 'secret123') {
  jar.clear();
  const page = await req('/login.php');
  const form = new URLSearchParams({ email, password, _csrf: csrf(page.text) });
  return req('/login.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
}

async function createToken() {
  const page = await req('/settings.php');
  const form = new URLSearchParams({ action: 'create_token', name: 'e2e-notify', _csrf: csrf(page.text) });
  const res = await req('/settings.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const m = res.text.match(/<pre class="api-code"><code>(aa_[0-9a-f]+)<\/code><\/pre>/);
  return m ? m[1] : '';
}

async function main() {
  // Unique names, so the test can run again against the same database.
  const RUN = Date.now().toString(36).slice(-5);
  const ALICE = 'alice' + RUN;
  const BOB = 'bob' + RUN;
  const CAROL = 'carol' + RUN;
  const DAVE = 'dave' + RUN;
  const EVA = 'eva' + RUN;

  const landing = await req('/');
  check('landing page is 200', landing.status === 200, String(landing.status));
  check('landing has hero svg', landing.text.includes('<svg') && landing.text.includes('hero-logo'));
  check('landing has css + js', landing.text.includes('/assets/css/main.css') && landing.text.includes('/assets/js/theme.js'));
  check('landing footer has year', landing.text.includes(String(new Date().getUTCFullYear())));

  const about = await req('/about.php');
  check('about page is 200', about.status === 200);
  check('about has association text', about.text.includes('The OneLyte Association'));

  const apiDocs = await req('/api-docs');
  check(
    'api docs explain verified checkmarks',
    apiDocs.status === 200 && apiDocs.text.includes('Verified checkmarks') && apiDocs.text.includes('verified_badge'),
    apiDocs.text.slice(0, 120)
  );

  const homeGuest = await req('/home');
  check('guest feed redirects to login', homeGuest.status === 302 && homeGuest.location === '/login.php', `${homeGuest.status} ${homeGuest.location}`);

  const terminatedGuest = await req('/terminated');
  check('guest terminated page redirects to login', terminatedGuest.status === 302 && terminatedGuest.location === '/login.php', `${terminatedGuest.status} ${terminatedGuest.location}`);

  const profileGuest = await req('/profile.php?u=nobody');
  check('unknown profile is 404', profileGuest.status === 404, String(profileGuest.status));

  const guestLike = await req('/api/like.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"post_id":1}' });
  check('guest like is 401', guestLike.status === 401, String(guestLike.status));
  const guestFollow = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'alice' }) });
  check('guest follow is 401', guestFollow.status === 401, String(guestFollow.status));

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
  check('feed post links to its page', feedAfter.text.includes(`href="/post.php?id=${p1json.post_id}"`), feedAfter.text.slice(0, 200));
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
  check('comment reply has author', c1json.comment && c1json.comment.username === ALICE && c1json.comment.role === 'user' && c1json.comment.time_ago === 'just now', c1.text.slice(0, 200));
  const list = await req(`/api/comments.php?post_id=${p1json.post_id}`);
  const listJson = JSON.parse(list.text);
  check('comment list works', list.status === 200 && listJson.comments.length === 1 && listJson.comments[0].content === 'First comment');

  const postPage = await req(`/post.php?id=${p1json.post_id}`);
  check('post page is 200', postPage.status === 200, String(postPage.status));
  check(
    'post page shows the post and its comments',
    postPage.text.includes('Hello from the Worker') &&
      postPage.text.includes(`class="post-card" data-post-id="${p1json.post_id}" id="post-${p1json.post_id}"`) &&
      postPage.text.includes('First comment') &&
      postPage.text.includes(`class="comment-form" data-post-id="${p1json.post_id}"`),
    postPage.text.slice(0, 200)
  );
  const missingPostPage = await req('/post.php?id=99999999');
  check('missing post page is 404', missingPostPage.status === 404 && missingPostPage.text.includes('Post not found'), String(missingPostPage.status));
  const badPostPage = await req('/post.php?id=abc');
  check('bad post id is 404', badPostPage.status === 404, String(badPostPage.status));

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
  settingsForm.set('banner', new File([pngBytes], 'banner.png', { type: 'image/png' }));
  const saved = await req('/settings.php', { method: 'POST', body: settingsForm });
  check('settings save with avatar', saved.status === 200 && saved.text.includes('Profile updated.'), saved.text.slice(0, 200));

  const profile = await req('/profile.php?u=' + ALICE);
  check('profile page is 200', profile.status === 200, String(profile.status));
  check('profile shows display name and bio', profile.text.includes('Alice A') && profile.text.includes('Line one'));
  check('avatar is stored and shown', /\/uploads\/avatars\/[0-9a-f]+\.png/.test(profile.text));
  const bannerMatch = profile.text.match(/\/uploads\/banners\/[0-9a-f]+\.png/);
  check(
    'banner is stored and shown on the profile',
    Boolean(bannerMatch) && profile.text.includes('class="profile-banner has-banner"'),
    profile.text.slice(0, 200)
  );
  if (bannerMatch) {
    const bannerImg = await req(bannerMatch[0]);
    check('banner image is served from R2', bannerImg.status === 200 && bannerImg.type.startsWith('image/png'), `${bannerImg.status} ${bannerImg.type}`);
  }

  const settingsWithBanner = await req('/settings.php');
  check(
    'settings shows a remove banner option',
    settingsWithBanner.text.includes('name="remove_banner"') && settingsWithBanner.text.includes('Remove banner'),
    settingsWithBanner.text.slice(0, 200)
  );
  const removeForm = new FormData();
  removeForm.set('display_name', 'Alice A');
  removeForm.set('bio', 'Line one\nLine two');
  removeForm.set('theme', 'light');
  removeForm.set('remove_banner', '1');
  removeForm.set('_csrf', csrf(settingsWithBanner.text));
  const removed = await req('/settings.php', { method: 'POST', body: removeForm });
  check(
    'banner can be removed in settings',
    removed.status === 200 && removed.text.includes('Profile updated.') && !removed.text.includes('name="remove_banner"'),
    removed.text.slice(0, 200)
  );
  const profileNoBanner = await req('/profile.php?u=' + ALICE);
  check(
    'profile shows the default banner after removal',
    !profileNoBanner.text.includes('profile-banner has-banner') &&
      !profileNoBanner.text.includes('/uploads/banners/') &&
      profileNoBanner.text.includes('class="profile-banner"'),
    profileNoBanner.text.slice(0, 200)
  );

  const bob = await register(BOB, BOB + '@example.com');
  check('register bob works', bob.res.status === 302);
  const bobHome = await req('/home');
  let bobToken = csrf(bobHome.text);

  // --- Follows ---
  const bobOwnProfile = await req('/profile.php?u=' + BOB);
  check(
    'own profile has edit profile and no follow button',
    bobOwnProfile.status === 200 && bobOwnProfile.text.includes('Edit profile') && !bobOwnProfile.text.includes('follow-btn'),
    bobOwnProfile.text.slice(0, 200)
  );

  const followNoCsrf = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ALICE }) });
  check('follow without csrf is 419', followNoCsrf.status === 419, String(followNoCsrf.status));
  const selfFollow = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ username: BOB }) });
  check('cannot follow yourself', selfFollow.status === 400 && JSON.parse(selfFollow.text).error.includes('cannot follow yourself'), selfFollow.text.slice(0, 120));
  const followMissing = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ username: 'nobody' + RUN }) });
  check('follow of a missing user is 404', followMissing.status === 404, String(followMissing.status));

  const follow1 = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ username: ALICE }) });
  const follow1Json = JSON.parse(follow1.text);
  check('bob can follow alice', follow1.status === 200 && follow1Json.following === true && follow1Json.followers === 1, follow1.text.slice(0, 120));

  const aliceProfileFollowed = await req('/profile.php?u=' + ALICE);
  check(
    'profile shows the following button and follower count',
    aliceProfileFollowed.text.includes('follow-btn btn-ghost is-following') &&
      aliceProfileFollowed.text.includes('data-username="' + ALICE + '"') &&
      aliceProfileFollowed.text.includes('aria-pressed="true"') &&
      aliceProfileFollowed.text.includes('>Following</button>') &&
      aliceProfileFollowed.text.includes('data-followers-count>1</strong> Followers'),
    aliceProfileFollowed.text.slice(0, 240)
  );
  const bobProfileFollowed = await req('/profile.php?u=' + BOB);
  check('following count goes up on the follower profile', bobProfileFollowed.text.includes('data-following-count>1</strong> Following'), bobProfileFollowed.text.slice(0, 240));

  const aliceFollowersPage = await req('/followers?u=' + ALICE);
  check(
    'followers page lists the follower',
    aliceFollowersPage.status === 200 && aliceFollowersPage.text.includes('<h1>Followers</h1>') && aliceFollowersPage.text.includes('@' + BOB),
    aliceFollowersPage.text.slice(0, 200)
  );
  const bobFollowingPage = await req('/following?u=' + BOB);
  check(
    'following page lists the followed account',
    bobFollowingPage.status === 200 && bobFollowingPage.text.includes('<h1>Following</h1>') && bobFollowingPage.text.includes('@' + ALICE),
    bobFollowingPage.text.slice(0, 200)
  );
  const missingFollowersPage = await req('/followers?u=nobody' + RUN);
  check('followers page for a missing user is 404', missingFollowersPage.status === 404, String(missingFollowersPage.status));

  const unfollow1 = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ username: ALICE }) });
  const unfollow1Json = JSON.parse(unfollow1.text);
  check('follow button toggles to unfollow', unfollow1.status === 200 && unfollow1Json.following === false && unfollow1Json.followers === 0, unfollow1.text.slice(0, 120));
  const follow2 = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken }, body: JSON.stringify({ username: ALICE }) });
  const follow2Json = JSON.parse(follow2.text);
  check('bob can follow alice again', follow2.status === 200 && follow2Json.following === true && follow2Json.followers === 1, follow2.text.slice(0, 120));

  await login(ALICE + '@example.com');
  const aliceFollowHome = await req('/home');
  const aliceFollowToken = csrf(aliceFollowHome.text);
  const aliceFollowsBob = await req('/api/follow.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceFollowToken }, body: JSON.stringify({ username: BOB }) });
  const aliceFollowsBobJson = JSON.parse(aliceFollowsBob.text);
  check('alice can follow bob', aliceFollowsBob.status === 200 && aliceFollowsBobJson.following === true && aliceFollowsBobJson.followers === 1, aliceFollowsBob.text.slice(0, 120));
  const bobProfileAsAlice = await req('/profile.php?u=' + BOB);
  check(
    'bob profile shows alice follows him',
    bobProfileAsAlice.text.includes('data-followers-count>1</strong> Followers') && bobProfileAsAlice.text.includes('follow-btn btn-ghost is-following'),
    bobProfileAsAlice.text.slice(0, 240)
  );

  await login(BOB + '@example.com');
  const bobHomeAgain = await req('/home');
  bobToken = csrf(bobHomeAgain.text);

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
  const guestPostPage = await req(`/post.php?id=${p1json.post_id}`);
  check(
    'guest can open a post page',
    guestPostPage.status === 200 && guestPostPage.text.includes('Hello from the Worker') && !guestPostPage.text.includes('delete-post'),
    `${guestPostPage.status}`
  );

  const guestPost = await req('/api/posts.php', { method: 'POST', body: new FormData() });
  check('guest cannot post', guestPost.status === 401, String(guestPost.status));

  const guestProfileView = await req('/profile.php?u=' + ALICE);
  check(
    'guest sees a log in link instead of the follow button',
    guestProfileView.status === 200 && guestProfileView.text.includes('Log in to follow') && !guestProfileView.text.includes('follow-btn'),
    guestProfileView.text.slice(0, 240)
  );

  // --- Service worker ---
  const sw = await req('/sw.js');
  check('service worker is served from the root', sw.status === 200 && /javascript/.test(sw.type || ''), `${sw.status} ${sw.type}`);
  check('service worker handles push and clicks', sw.text.includes("addEventListener('push'") && sw.text.includes("addEventListener('notificationclick'") && sw.text.includes('showNotification'));

  // --- Notifications for new posts ---
  const guestNotifs = await req('/api/notifications.php');
  check('guest notifications api is 401', guestNotifs.status === 401, String(guestNotifs.status));

  const carol = await register(CAROL, CAROL + '@example.com');
  check('register carol works', carol.res.status === 302, String(carol.res.status));

  const aliceLogin2 = await login(ALICE + '@example.com');
  check('alice can log in again', aliceLogin2.status === 302, `${aliceLogin2.status} ${aliceLogin2.location}`);
  const aliceHome2 = await req('/home');
  check('bell is shown to signed-in users', aliceHome2.text.includes('notif-bell'));
  const aliceToken2 = csrf(aliceHome2.text);
  const notifyPost = await makePost(aliceToken2, 'notification target post from alice');
  const notifyPostId = JSON.parse(notifyPost.text).post_id;
  check('notification target post is created', notifyPost.status === 200 && notifyPostId > 0, notifyPost.text.slice(0, 120));

  const aliceNotifs = JSON.parse((await req('/api/notifications.php')).text);
  const ownNotif = (aliceNotifs.notifications || []).find((n) => n.post_id === notifyPostId);
  check('author gets no notification for own post', !ownNotif, JSON.stringify(ownNotif || {}));
  check('author sees unread notifications from other people', aliceNotifs.unread >= 1, String(aliceNotifs.unread));

  await login(CAROL + '@example.com');
  const carolNotifs = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'a user who does not follow gets no new-post notification',
    !(carolNotifs.notifications || []).some((n) => n.kind === 'new_post' && n.actor.username === ALICE),
    JSON.stringify(carolNotifs.notifications || []).slice(0, 300)
  );

  await login(BOB + '@example.com');
  const bobHome2 = await req('/home');
  const bobToken2 = csrf(bobHome2.text);
  const bobNotifs = JSON.parse((await req('/api/notifications.php')).text);
  const bobNotif = (bobNotifs.notifications || []).find((n) => n.post_id === notifyPostId);
  check('follower gets a notification for the new post', Boolean(bobNotif) && bobNotif.kind === 'new_post' && bobNotif.read === false, JSON.stringify(bobNotif || bobNotifs).slice(0, 300));
  check('notification names the author and post', Boolean(bobNotif) && bobNotif.actor.username === ALICE && bobNotif.actor.role === 'user' && bobNotif.post.content === 'notification target post from alice' && bobNotif.post.url === `/home#post-${notifyPostId}`, JSON.stringify(bobNotif || {}).slice(0, 300));
  check('notification list has an unread count and latest id', bobNotifs.unread >= 1 && bobNotifs.latest_id >= (bobNotif ? bobNotif.id : 0), `${bobNotifs.unread} ${bobNotifs.latest_id}`);

  const markRes = await req('/api/notifications.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken2 },
    body: JSON.stringify({ action: 'mark_read', id: bobNotif ? bobNotif.id : 0 }),
  });
  const markJson = JSON.parse(markRes.text);
  check('notification can be marked read', markRes.status === 200 && markJson.ok === true && markJson.unread === 0, markRes.text.slice(0, 120));
  const afterRead = JSON.parse((await req('/api/notifications.php')).text);
  check('read flag is saved', (afterRead.notifications || []).some((n) => n.id === (bobNotif ? bobNotif.id : -1) && n.read === true), JSON.stringify(afterRead).slice(0, 200));
  const noCsrfMark = await req('/api/notifications.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mark_all' }),
  });
  check('mark read without csrf is 419', noCsrfMark.status === 419, String(noCsrfMark.status));

  const bobApiToken = await createToken();
  check('bob made an api token', bobApiToken.startsWith('aa_'), bobApiToken.slice(0, 5));
  const v1NoAuth = await req('/api/v1/notifications');
  check('api v1 notifications need a token', v1NoAuth.status === 401, String(v1NoAuth.status));
  const v1List = await req('/api/v1/notifications?limit=5', { headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1Json = JSON.parse(v1List.text);
  const v1Notif = (v1Json.notifications || []).find((n) => n.post_id === notifyPostId);
  check('api v1 returns notifications', v1List.status === 200 && v1Json.ok === true && Boolean(v1Notif) && v1Notif.id === (bobNotif ? bobNotif.id : -1) && v1Notif.read === true, v1List.text.slice(0, 300));
  check('api v1 notification has absolute urls', Boolean(v1Notif) && v1Notif.post.url.endsWith(`/home#post-${notifyPostId}`) && v1Notif.actor.profile_url.endsWith(`/profile.php?u=${ALICE}`) && v1Notif.actor.role === 'user' && v1Notif.actor.verified_badge === null, JSON.stringify(v1Notif || {}).slice(0, 300));

  const aliceLogin3 = await login(ALICE + '@example.com');
  check('alice can log in for the second post', aliceLogin3.status === 302, String(aliceLogin3.status));
  const aliceHome3 = await req('/home');
  const aliceToken3 = csrf(aliceHome3.text);
  const secondPost = await makePost(aliceToken3, 'second notification post from alice');
  const secondPostId = JSON.parse(secondPost.text).post_id;
  check('second notification post is created', secondPost.status === 200 && secondPostId > 0, secondPost.text.slice(0, 120));

  const v1After = await req(`/api/v1/notifications?after=${v1Json.latest_id}`, { headers: { Authorization: 'Bearer ' + bobApiToken } });
  const afterJson = JSON.parse(v1After.text);
  check('api v1 after returns only newer notifications', v1After.status === 200 && (afterJson.notifications || []).length === 1 && afterJson.notifications[0].post_id === secondPostId && afterJson.notifications[0].id > v1Json.latest_id, v1After.text.slice(0, 300));
  check('api v1 reports one unread', afterJson.unread === 1, String(afterJson.unread));
  const newId = afterJson.notifications && afterJson.notifications[0] ? afterJson.notifications[0].id : 0;
  const v1Read = await req('/api/v1/notifications/read', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bobApiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ up_to: newId }),
  });
  const v1ReadJson = JSON.parse(v1Read.text);
  check('api v1 can mark notifications read', v1Read.status === 200 && v1ReadJson.ok === true && v1ReadJson.unread === 0, v1Read.text.slice(0, 120));
  const v1AfterRead = JSON.parse((await req('/api/v1/notifications?after=' + newId, { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check('api v1 after on the newest id is empty', (v1AfterRead.notifications || []).length === 0 && v1AfterRead.latest_id === newId, JSON.stringify(v1AfterRead).slice(0, 200));

  const delNotifyPost = await req('/api/delete-post.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken3 },
    body: JSON.stringify({ post_id: secondPostId }),
  });
  check('alice can delete the notification post', delNotifyPost.status === 200, delNotifyPost.text.slice(0, 120));
  const v1AfterDelete = JSON.parse((await req('/api/v1/notifications?limit=50', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check('deleted post removes its notifications', !(v1AfterDelete.notifications || []).some((n) => n.post_id === secondPostId), JSON.stringify(v1AfterDelete.notifications || []).slice(0, 200));

  // --- Follows in the public API ---
  const v1AliceAsBob = await req('/api/v1/users/' + ALICE, { headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1AliceAsBobJson = JSON.parse(v1AliceAsBob.text);
  check(
    'api v1 user has follow counts and is_following',
    v1AliceAsBob.status === 200 &&
      Boolean(v1AliceAsBobJson.user) &&
      v1AliceAsBobJson.user.followers === 1 &&
      v1AliceAsBobJson.user.following === 1 &&
      v1AliceAsBobJson.user.is_following === true &&
      v1AliceAsBobJson.user.verified_badge === null,
    v1AliceAsBob.text.slice(0, 300)
  );
  const v1AliceGuest = JSON.parse((await req('/api/v1/users/' + ALICE)).text);
  check(
    'api v1 guest sees is_following false',
    Boolean(v1AliceGuest.user) && v1AliceGuest.user.followers === 1 && v1AliceGuest.user.is_following === false,
    JSON.stringify(v1AliceGuest.user || {}).slice(0, 240)
  );
  const v1Me = JSON.parse((await req('/api/v1/me', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check(
    'api v1 me has follow counts',
    Boolean(v1Me.user) && v1Me.user.followers === 1 && v1Me.user.following === 1 && v1Me.user.is_following === false,
    JSON.stringify(v1Me.user || {}).slice(0, 240)
  );
  const v1SearchCarol = JSON.parse((await req('/api/v1/search?q=' + encodeURIComponent(CAROL) + '&type=users')).text);
  const carolSearchUser = (v1SearchCarol.users || []).find((u) => u.username === CAROL);
  check(
    'api v1 search users have follow fields and a verified_badge field',
    Boolean(carolSearchUser) && carolSearchUser.followers === 0 && carolSearchUser.following === 0 && carolSearchUser.is_following === false && carolSearchUser.verified_badge === null,
    JSON.stringify(carolSearchUser || {}).slice(0, 240)
  );

  const v1FollowNoToken = await req('/api/v1/users/' + CAROL + '/follow', { method: 'POST' });
  check('api v1 follow needs a token', v1FollowNoToken.status === 401, String(v1FollowNoToken.status));
  const v1FollowSelf = await req('/api/v1/users/' + BOB + '/follow', { method: 'POST', headers: { Authorization: 'Bearer ' + bobApiToken } });
  check('api v1 cannot follow yourself', v1FollowSelf.status === 400, v1FollowSelf.text.slice(0, 120));
  const v1FollowMissing = await req('/api/v1/users/nobody' + RUN + '/follow', { method: 'POST', headers: { Authorization: 'Bearer ' + bobApiToken } });
  check('api v1 follow of a missing user is 404', v1FollowMissing.status === 404, String(v1FollowMissing.status));
  const v1FollowCarol = await req('/api/v1/users/' + CAROL + '/follow', { method: 'POST', headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1FollowCarolJson = JSON.parse(v1FollowCarol.text);
  check('api v1 follow works', v1FollowCarol.status === 200 && v1FollowCarolJson.following === true && v1FollowCarolJson.followers === 1, v1FollowCarol.text.slice(0, 120));
  const v1FollowCarolAgain = await req('/api/v1/users/' + CAROL + '/follow', { method: 'POST', headers: { Authorization: 'Bearer ' + bobApiToken } });
  check('api v1 follow twice keeps one follow', v1FollowCarolAgain.status === 200 && JSON.parse(v1FollowCarolAgain.text).followers === 1, v1FollowCarolAgain.text.slice(0, 120));

  const v1CarolFollowers = JSON.parse((await req('/api/v1/users/' + CAROL + '/followers', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check(
    'api v1 followers list has the follower',
    (v1CarolFollowers.users || []).some((u) => u.username === BOB && u.is_following === false && u.followers === 1),
    JSON.stringify(v1CarolFollowers).slice(0, 300)
  );
  const v1BobFollowing = JSON.parse((await req('/api/v1/users/' + BOB + '/following', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check(
    'api v1 following list has follow state',
    (v1BobFollowing.users || []).some((u) => u.username === ALICE && u.is_following === true) &&
      (v1BobFollowing.users || []).some((u) => u.username === CAROL && u.is_following === true),
    JSON.stringify(v1BobFollowing).slice(0, 300)
  );
  const v1UnfollowCarol = await req('/api/v1/users/' + CAROL + '/follow', { method: 'DELETE', headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1UnfollowCarolJson = JSON.parse(v1UnfollowCarol.text);
  check('api v1 unfollow works', v1UnfollowCarol.status === 200 && v1UnfollowCarolJson.following === false && v1UnfollowCarolJson.followers === 0, v1UnfollowCarol.text.slice(0, 120));
  const v1UnfollowAlice = await req('/api/v1/users/' + ALICE + '/follow', { method: 'DELETE', headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1UnfollowAliceJson = JSON.parse(v1UnfollowAlice.text);
  check('bob can unfollow alice through api v1', v1UnfollowAlice.status === 200 && v1UnfollowAliceJson.following === false && v1UnfollowAliceJson.followers === 0, v1UnfollowAlice.text.slice(0, 120));

  // --- New-post notifications stop after an unfollow ---
  const unfollowedPost = await makePost(aliceToken3, 'post after unfollow');
  const unfollowedPostId = JSON.parse(unfollowedPost.text).post_id;
  check('post after unfollow is created', unfollowedPost.status === 200 && unfollowedPostId > 0, unfollowedPost.text.slice(0, 120));
  const afterUnfollowNotifs = JSON.parse((await req('/api/v1/notifications?limit=50', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check(
    'unfollowed user gets no new-post notification',
    !(afterUnfollowNotifs.notifications || []).some((n) => n.kind === 'new_post' && n.post_id === unfollowedPostId),
    JSON.stringify(afterUnfollowNotifs.notifications || []).slice(0, 300)
  );
  const aliceProfileAfterUnfollow = await req('/profile.php?u=' + ALICE);
  check('alice follower count drops after unfollow', aliceProfileAfterUnfollow.text.includes('data-followers-count>0</strong> Followers'), aliceProfileAfterUnfollow.text.slice(0, 240));

  // --- Notifications for likes and comments ---
  const bobLikeV1 = await req(`/api/v1/posts/${notifyPostId}/like`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bobApiToken },
  });
  check('bob can like through api v1', bobLikeV1.status === 200 && JSON.parse(bobLikeV1.text).liked === true, bobLikeV1.text.slice(0, 120));

  const afterBobLike = JSON.parse((await req('/api/notifications.php')).text);
  const likeNotif = (afterBobLike.notifications || []).find((n) => n.post_id === notifyPostId && n.kind === 'like');
  check(
    'post author gets a notification for a like',
    Boolean(likeNotif) && likeNotif.actor.username === BOB && likeNotif.read === false && likeNotif.comment === null,
    JSON.stringify(likeNotif || afterBobLike).slice(0, 300)
  );
  check(
    'like notification points at the post',
    Boolean(likeNotif) &&
      likeNotif.post.id === notifyPostId &&
      likeNotif.post.content === 'notification target post from alice' &&
      likeNotif.post.url === `/home#post-${notifyPostId}`,
    JSON.stringify(likeNotif || {}).slice(0, 300)
  );

  const aliceSelfLike = await req('/api/like.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken3 },
    body: JSON.stringify({ post_id: notifyPostId }),
  });
  check('author can like own post', aliceSelfLike.status === 200 && JSON.parse(aliceSelfLike.text).liked === true, aliceSelfLike.text.slice(0, 120));
  const afterSelfLike = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'author gets no like notification for own like',
    !(afterSelfLike.notifications || []).some(
      (n) => n.post_id === notifyPostId && n.kind === 'like' && n.actor.username === ALICE
    ),
    JSON.stringify(afterSelfLike.notifications || []).slice(0, 300)
  );
  await req('/api/like.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken3 },
    body: JSON.stringify({ post_id: notifyPostId }),
  });

  const bobUnlikeV1 = await req(`/api/v1/posts/${notifyPostId}/like`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + bobApiToken },
  });
  check('bob can unlike through api v1', bobUnlikeV1.status === 200 && JSON.parse(bobUnlikeV1.text).liked === false, bobUnlikeV1.text.slice(0, 120));
  const afterUnlike = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'removing a like removes its notification',
    !(afterUnlike.notifications || []).some((n) => n.post_id === notifyPostId && n.kind === 'like'),
    JSON.stringify(afterUnlike.notifications || []).slice(0, 300)
  );

  await login(BOB + '@example.com');
  const bobWebHome = await req('/home');
  const bobToken3 = csrf(bobWebHome.text);
  const bobWebLike = await req('/api/like.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken3 },
    body: JSON.stringify({ post_id: notifyPostId }),
  });
  check('bob can like through the web api', bobWebLike.status === 200 && JSON.parse(bobWebLike.text).liked === true, bobWebLike.text.slice(0, 120));

  await login(ALICE + '@example.com');
  const aliceHome4 = await req('/home');
  const aliceToken4 = csrf(aliceHome4.text);
  const afterWebLike = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'web like also tells the post author',
    (afterWebLike.notifications || []).some((n) => n.post_id === notifyPostId && n.kind === 'like' && n.actor.username === BOB),
    JSON.stringify(afterWebLike.notifications || []).slice(0, 300)
  );

  const bobCommentV1 = await req(`/api/v1/posts/${notifyPostId}/comments`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bobApiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'nice post from bob api' }),
  });
  const bobCommentV1Json = JSON.parse(bobCommentV1.text);
  const bobCommentV1Id = bobCommentV1Json.comment && bobCommentV1Json.comment.id;
  check('bob can comment through api v1', bobCommentV1.status === 201 && bobCommentV1Id > 0 && bobCommentV1Json.comment.author.role === 'user' && bobCommentV1Json.comment.author.verified_badge === null, bobCommentV1.text.slice(0, 160));

  const afterBobComment = JSON.parse((await req('/api/notifications.php')).text);
  const commentNotif = (afterBobComment.notifications || []).find(
    (n) => n.kind === 'comment' && n.comment && n.comment.id === bobCommentV1Id
  );
  check(
    'post author gets a notification for a comment',
    Boolean(commentNotif) &&
      commentNotif.post_id === notifyPostId &&
      commentNotif.actor.username === BOB &&
      commentNotif.comment.content === 'nice post from bob api' &&
      commentNotif.read === false,
    JSON.stringify(commentNotif || afterBobComment).slice(0, 320)
  );
  check(
    'comment notification links to the post',
    Boolean(commentNotif) && commentNotif.post.id === notifyPostId && commentNotif.post.url === `/home#post-${notifyPostId}`,
    JSON.stringify(commentNotif || {}).slice(0, 300)
  );

  const aliceOwnComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken4 },
    body: JSON.stringify({ post_id: notifyPostId, content: 'alice own comment' }),
  });
  check('author can comment on own post', aliceOwnComment.status === 200 && JSON.parse(aliceOwnComment.text).ok === true, aliceOwnComment.text.slice(0, 120));
  const afterOwnComment = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'author gets no comment notification for own comment',
    !(afterOwnComment.notifications || []).some((n) => n.kind === 'comment' && n.actor.username === ALICE),
    JSON.stringify(afterOwnComment.notifications || []).slice(0, 300)
  );

  const bobDeleteCommentV1 = await req(`/api/v1/comments/${bobCommentV1Id}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + bobApiToken },
  });
  check('bob can delete his comment through api v1', bobDeleteCommentV1.status === 200, bobDeleteCommentV1.text.slice(0, 120));
  const afterCommentDelete = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'deleting a comment removes its notification',
    !(afterCommentDelete.notifications || []).some((n) => n.kind === 'comment' && n.comment && n.comment.id === bobCommentV1Id),
    JSON.stringify(afterCommentDelete.notifications || []).slice(0, 300)
  );

  await login(BOB + '@example.com');
  const bobWebHome2 = await req('/home');
  const bobToken4 = csrf(bobWebHome2.text);
  const bobWebComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken4 },
    body: JSON.stringify({ post_id: notifyPostId, content: 'nice post from bob web' }),
  });
  const bobWebCommentJson = JSON.parse(bobWebComment.text);
  const bobWebCommentId = bobWebCommentJson.comment && bobWebCommentJson.comment.id;
  check('bob can comment through the web api', bobWebComment.status === 200 && bobWebCommentId > 0, bobWebComment.text.slice(0, 160));

  await login(ALICE + '@example.com');
  const aliceHome5 = await req('/home');
  const aliceToken5 = csrf(aliceHome5.text);
  const afterWebComment = JSON.parse((await req('/api/notifications.php')).text);
  const webCommentNotif = (afterWebComment.notifications || []).find(
    (n) => n.kind === 'comment' && n.comment && n.comment.id === bobWebCommentId
  );
  check(
    'web comment also tells the post author',
    Boolean(webCommentNotif) && webCommentNotif.actor.username === BOB && webCommentNotif.comment.content === 'nice post from bob web',
    JSON.stringify(webCommentNotif || afterWebComment).slice(0, 320)
  );
  const aliceApiToken = await createToken();
  check('alice made an api token', aliceApiToken.startsWith('aa_'), aliceApiToken.slice(0, 5));
  const aliceV1Notifs = JSON.parse(
    (await req('/api/v1/notifications?limit=50', { headers: { Authorization: 'Bearer ' + aliceApiToken } })).text
  );
  const v1CommentNotif = (aliceV1Notifs.notifications || []).find(
    (n) => n.kind === 'comment' && n.comment && n.comment.id === bobWebCommentId
  );
  check(
    'api v1 returns a comment notification with its comment',
    Boolean(v1CommentNotif) && v1CommentNotif.comment.content === 'nice post from bob web' && v1CommentNotif.post.url.endsWith(`/home#post-${notifyPostId}`),
    JSON.stringify(v1CommentNotif || aliceV1Notifs).slice(0, 320)
  );

  await login(BOB + '@example.com');
  const bobCleanDeleteHome = await req('/home');
  const bobToken5 = csrf(bobCleanDeleteHome.text);
  const bobDeleteCommentWeb = await req('/api/delete-comment.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobToken5 },
    body: JSON.stringify({ comment_id: bobWebCommentId }),
  });
  check('bob can delete his comment through the web api', bobDeleteCommentWeb.status === 200, bobDeleteCommentWeb.text.slice(0, 120));
  await login(ALICE + '@example.com');
  await req('/home');
  const afterWebCommentDelete = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'web comment delete removes its notification',
    !(afterWebCommentDelete.notifications || []).some((n) => n.kind === 'comment' && n.comment && n.comment.id === bobWebCommentId),
    JSON.stringify(afterWebCommentDelete.notifications || []).slice(0, 300)
  );

  // --- Reposts and quote posts ---
  await login(ALICE + '@example.com');
  const rh = await req('/home');
  const rToken = csrf(rh.text);
  const srcRes = await makePost(rToken, 'quote source text for reposts');
  const srcId = JSON.parse(srcRes.text).post_id;
  check('quote source post is created', srcRes.status === 200 && srcId > 0, srcRes.text.slice(0, 120));

  const quoteOnlyForm = new FormData();
  quoteOnlyForm.set('quote_post_id', String(srcId));
  const quoteOnlyRes = await req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': rToken }, body: quoteOnlyForm });
  const quoteOnlyJson = JSON.parse(quoteOnlyRes.text);
  check('post that only quotes is created', quoteOnlyRes.status === 200 && quoteOnlyJson.post_id > 0, quoteOnlyRes.text.slice(0, 120));

  const quoteWithForm = new FormData();
  quoteWithForm.set('content', 'my quote take');
  quoteWithForm.set('quote_post_id', String(srcId));
  const quoteWithRes = await req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': rToken }, body: quoteWithForm });
  const quoteWithJson = JSON.parse(quoteWithRes.text);
  check('quote post with text is created', quoteWithRes.status === 200 && quoteWithJson.post_id > 0, quoteWithRes.text.slice(0, 120));

  const badQuoteForm = new FormData();
  badQuoteForm.set('content', 'bad quote');
  badQuoteForm.set('quote_post_id', '99999999');
  const badQuoteRes = await req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': rToken }, body: badQuoteForm });
  check('quote of a missing post is rejected', badQuoteRes.status === 404, badQuoteRes.text.slice(0, 120));

  const quoteHome = await req('/home?quote=' + srcId);
  check('home shows the composer quote preview', quoteHome.status === 200 && quoteHome.text.includes('id="compose-quote"') && quoteHome.text.includes(`name="quote_post_id" value="${srcId}"`) && quoteHome.text.includes('quote source text for reposts'), quoteHome.text.slice(0, 200));

  const feedQuotesHtml = JSON.parse((await req('/api/feed.php')).text).html || '';
  check('feed renders quote cards', feedQuotesHtml.includes('class="quote-card"') && feedQuotesHtml.includes('my quote take') && feedQuotesHtml.includes('quote source text for reposts'), feedQuotesHtml.slice(0, 200));

  const quoteSearch = await req('/search?q=' + encodeURIComponent('my quote take'));
  check('search finds a quote post and keeps its quote', quoteSearch.status === 200 && quoteSearch.text.includes('class="quote-card"'), quoteSearch.text.slice(0, 200));

  await login(BOB + '@example.com');
  const bobRHome = await req('/home');
  const bobRToken = csrf(bobRHome.text);
  check('post card has repost and quote buttons', bobRHome.text.includes('class="action-btn repost-btn') && bobRHome.text.includes('href="/home?quote=' + srcId + '"'), bobRHome.text.slice(0, 200));

  const noCsrfRepost = await req('/api/repost.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ post_id: srcId }) });
  check('repost without csrf is 419', noCsrfRepost.status === 419, String(noCsrfRepost.status));

  const repost1 = await req('/api/repost.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobRToken }, body: JSON.stringify({ post_id: srcId }) });
  const repost1Json = JSON.parse(repost1.text);
  check('repost works', repost1.status === 200 && repost1Json.reposted === true && repost1Json.reposts === 1, repost1.text.slice(0, 120));

  const feedRepostHtml = JSON.parse((await req('/api/feed.php')).text).html || '';
  check('feed shows the repost with the original post', feedRepostHtml.includes('class="repost-note"') && feedRepostHtml.includes('quote source text for reposts'), feedRepostHtml.slice(0, 200));
  const bobProfile = await req('/profile.php?u=' + BOB);
  check('repost shows on the reposter profile', bobProfile.status === 200 && bobProfile.text.includes('class="repost-note"') && bobProfile.text.includes('quote source text for reposts'), bobProfile.text.slice(0, 200));

  const repostMissing = await req('/api/repost.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobRToken }, body: JSON.stringify({ post_id: 99999999 }) });
  check('repost of a missing post is 404', repostMissing.status === 404, String(repostMissing.status));

  const repost2 = await req('/api/repost.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': bobRToken }, body: JSON.stringify({ post_id: srcId }) });
  const repost2Json = JSON.parse(repost2.text);
  check('repost again removes it', repost2.status === 200 && repost2Json.reposted === false && repost2Json.reposts === 0, repost2.text.slice(0, 120));

  jar.clear();
  const guestRepost = await req('/api/repost.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ post_id: srcId }) });
  check('guest cannot repost', guestRepost.status === 401, String(guestRepost.status));

  const v1Repost = await req(`/api/v1/posts/${srcId}/repost`, { method: 'POST', headers: { Authorization: 'Bearer ' + bobApiToken } });
  const v1RepostJson = JSON.parse(v1Repost.text);
  check('api v1 repost works', v1Repost.status === 200 && v1RepostJson.reposted === true && v1RepostJson.reposts === 1, v1Repost.text.slice(0, 120));
  const v1ListRepost = JSON.parse((await req('/api/v1/posts?limit=100', { headers: { Authorization: 'Bearer ' + bobApiToken } })).text);
  check('api v1 lists a repost with reposted_by', (v1ListRepost.posts || []).some((p) => p.id === srcId && p.reposted_by && p.reposted_by.username === BOB), JSON.stringify(v1ListRepost.posts || []).slice(0, 300));
  const v1UnRepost = await req(`/api/v1/posts/${srcId}/repost`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + bobApiToken } });
  check('api v1 removes a repost', v1UnRepost.status === 200 && JSON.parse(v1UnRepost.text).reposted === false, v1UnRepost.text.slice(0, 120));
  const v1Quote = await req('/api/v1/posts', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + bobApiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'api v1 quote', quote_post_id: srcId }),
  });
  const v1QuoteJson = JSON.parse(v1Quote.text);
  check('api v1 creates a quote post', v1Quote.status === 201 && v1QuoteJson.post && v1QuoteJson.post.quote && v1QuoteJson.post.quote.id === srcId, v1Quote.text.slice(0, 200));

  await login(ALICE + '@example.com');
  const cleanHome = await req('/home');
  const cleanToken = csrf(cleanHome.text);
  const tempSrcRes = await makePost(cleanToken, 'temp source for delete');
  const tempSrcId = JSON.parse(tempSrcRes.text).post_id;
  const tempQuoteForm = new FormData();
  tempQuoteForm.set('content', 'temp quote stays');
  tempQuoteForm.set('quote_post_id', String(tempSrcId));
  const tempQuoteRes = await req('/api/posts.php', { method: 'POST', headers: { 'X-CSRF-Token': cleanToken }, body: tempQuoteForm });
  const tempQuoteId = JSON.parse(tempQuoteRes.text).post_id;
  await login(BOB + '@example.com');
  const bobCleanHome = await req('/home');
  const tempRepost = await req('/api/repost.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(bobCleanHome.text) },
    body: JSON.stringify({ post_id: tempSrcId }),
  });
  check('temp repost is made', tempRepost.status === 200 && JSON.parse(tempRepost.text).reposted === true, tempRepost.text.slice(0, 120));
  await login(ALICE + '@example.com');
  const aliceCleanHome = await req('/home');
  const deleteSrc = await req('/api/delete-post.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(aliceCleanHome.text) },
    body: JSON.stringify({ post_id: tempSrcId }),
  });
  check('source post with repost and quote deletes', deleteSrc.status === 200, deleteSrc.text.slice(0, 120));
  const feedAfterTreeHtml = JSON.parse((await req('/api/feed.php')).text).html || '';
  check('deleted post and its reposts leave the feed', !feedAfterTreeHtml.includes('temp source for delete') && !feedAfterTreeHtml.includes(`data-post-id="${tempSrcId}"`), feedAfterTreeHtml.slice(0, 200));
  check('quote post stays after the quoted post is deleted', feedAfterTreeHtml.includes('temp quote stays') && feedAfterTreeHtml.includes(`data-post-id="${tempQuoteId}"`), feedAfterTreeHtml.slice(0, 200));
  const keptQuoteArticle = (
    feedAfterTreeHtml.split('<article class="post-card"').find((part) => part.startsWith(` data-post-id="${tempQuoteId}"`)) || ''
  ).split('</article>')[0];
  check('quote box is gone from the kept quote post', keptQuoteArticle.includes('temp quote stays') && !keptQuoteArticle.includes('class="quote-card"') && !keptQuoteArticle.includes('temp source for delete'), keptQuoteArticle.slice(0, 300));

  // --- Blocks and mutes ---
  const docsRelations = await req('/api-docs');
  check('api docs explain blocks and mutes', docsRelations.status === 200 && docsRelations.text.includes('Blocks and mutes') && docsRelations.text.includes('/block'), docsRelations.text.slice(0, 120));
  jar.clear();
  const guestBlock = await req('/api/block.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ALICE }) });
  check('guest block is 401', guestBlock.status === 401, String(guestBlock.status));
  const guestMute = await req('/api/mute.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: ALICE }) });
  check('guest mute is 401', guestMute.status === 401, String(guestMute.status));

  await register(DAVE, DAVE + '@example.com');
  const daveHome = await req('/home');
  const daveRelToken = csrf(daveHome.text);
  const daveRelPost = await makePost(daveRelToken, 'dave block test post');
  const daveRelPostId = JSON.parse(daveRelPost.text).post_id;
  check('dave relation post is created', daveRelPost.status === 200 && daveRelPostId > 0, daveRelPost.text.slice(0, 120));

  await register(EVA, EVA + '@example.com');
  const evaHome = await req('/home');
  const evaRelToken = csrf(evaHome.text);
  const evaRelPost = await makePost(evaRelToken, 'eva block test post');
  const evaRelPostId = JSON.parse(evaRelPost.text).post_id;
  check('eva relation post is created', evaRelPost.status === 200 && evaRelPostId > 0, evaRelPost.text.slice(0, 120));
  const evaCommentBefore = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': evaRelToken },
    body: JSON.stringify({ post_id: daveRelPostId, content: 'eva block test comment' }),
  });
  check('eva can comment before any block', evaCommentBefore.status === 200 && JSON.parse(evaCommentBefore.text).ok === true, evaCommentBefore.text.slice(0, 120));
  const evaFollowsDave = await req('/api/follow.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': evaRelToken },
    body: JSON.stringify({ username: DAVE }),
  });
  check('eva follows dave before block or mute', evaFollowsDave.status === 200 && JSON.parse(evaFollowsDave.text).following === true, evaFollowsDave.text.slice(0, 120));
  const evaRelApiToken = await createToken();
  check('eva made a relation test token', evaRelApiToken.startsWith('aa_'), evaRelApiToken.slice(0, 5));

  await login(DAVE + '@example.com');
  const daveHomeRel = await req('/home');
  let daveRelToken2 = csrf(daveHomeRel.text);
  const daveFollowsEva = await req('/api/follow.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveRelToken2 },
    body: JSON.stringify({ username: EVA }),
  });
  check('dave follows eva before block or mute', daveFollowsEva.status === 200 && JSON.parse(daveFollowsEva.text).following === true, daveFollowsEva.text.slice(0, 120));
  const daveRelApiToken = await createToken();
  check('dave made a relation test token', daveRelApiToken.startsWith('aa_'), daveRelApiToken.slice(0, 5));
  const evaBeforeMute = JSON.parse((await req('/api/v1/users/' + EVA)).text);
  check(
    'both accounts follow each other before mute',
    Boolean(evaBeforeMute.user) && evaBeforeMute.user.followers === 1 && evaBeforeMute.user.following === 1,
    JSON.stringify(evaBeforeMute.user || {}).slice(0, 240)
  );

  // Dave mutes Eva.
  const mute1 = await req('/api/mute.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveRelToken2 },
    body: JSON.stringify({ username: EVA }),
  });
  const mute1Json = JSON.parse(mute1.text);
  check('dave can mute eva', mute1.status === 200 && mute1Json.ok === true && mute1Json.muted === true, mute1.text.slice(0, 120));
  const daveHomeMuted = await req('/home');
  check('muted account post is hidden from the feed', !daveHomeMuted.text.includes('eva block test post') && daveHomeMuted.text.includes('dave block test post'), daveHomeMuted.text.slice(0, 200));
  const daveFeedMuted = JSON.parse((await req('/api/feed.php')).text);
  check('muted account post is hidden from the feed api', !daveFeedMuted.html.includes('eva block test post'), daveFeedMuted.html.slice(0, 200));
  const davePostPageMuted = await req('/post.php?id=' + daveRelPostId);
  check('muted account comment is hidden on the post page', davePostPageMuted.status === 200 && davePostPageMuted.text.includes('dave block test post') && !davePostPageMuted.text.includes('eva block test comment'), davePostPageMuted.text.slice(0, 240));
  const daveSearchMuted = await req('/search?q=' + encodeURIComponent(EVA) + '&tab=people');
  check('muted account is hidden from search', daveSearchMuted.status === 200 && !daveSearchMuted.text.includes('@' + EVA), daveSearchMuted.text.slice(0, 240));
  const evaProfileAsDaveMuted = await req('/profile.php?u=' + EVA);
  check(
    'muted profile hides posts and shows unmute',
    evaProfileAsDaveMuted.status === 200 &&
      evaProfileAsDaveMuted.text.includes('You muted @' + EVA) &&
      !evaProfileAsDaveMuted.text.includes('eva block test post') &&
      evaProfileAsDaveMuted.text.includes('mute-btn is-muted') &&
      evaProfileAsDaveMuted.text.includes('>Unmute</button>'),
    evaProfileAsDaveMuted.text.slice(0, 260)
  );
  const daveSettingsMuted = await req('/settings.php');
  check(
    'settings lists muted accounts with unmute',
    daveSettingsMuted.status === 200 &&
      daveSettingsMuted.text.includes('id="blocked-muted"') &&
      daveSettingsMuted.text.includes('data-username="' + EVA + '"') &&
      daveSettingsMuted.text.includes('>Unmute</button>'),
    daveSettingsMuted.text.slice(0, 260)
  );

  await login(EVA + '@example.com');
  const evaHomeWhileMuted = await req('/home');
  check('mute hides content only from the muter', evaHomeWhileMuted.text.includes('dave block test post'), evaHomeWhileMuted.text.slice(0, 240));
  const evaTokenWhileMuted = csrf(evaHomeWhileMuted.text);
  const evaCommentWhileMuted = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': evaTokenWhileMuted },
    body: JSON.stringify({ post_id: daveRelPostId, content: 'eva muted reply' }),
  });
  check('mute does not stop eva replying', evaCommentWhileMuted.status === 200 && JSON.parse(evaCommentWhileMuted.text).ok === true, evaCommentWhileMuted.text.slice(0, 120));

  await login(DAVE + '@example.com');
  const daveNotifsMuted = JSON.parse((await req('/api/notifications.php')).text);
  check(
    'muted account does not show in notifications',
    !(daveNotifsMuted.notifications || []).some((n) => n.actor && n.actor.username === EVA),
    JSON.stringify(daveNotifsMuted.notifications || []).slice(0, 260)
  );
  const daveHomeBeforeUnmute = await req('/home');
  const daveRelToken3 = csrf(daveHomeBeforeUnmute.text);
  const unmute1 = await req('/api/mute.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveRelToken3 },
    body: JSON.stringify({ username: EVA }),
  });
  check('dave can unmute eva', unmute1.status === 200 && JSON.parse(unmute1.text).muted === false, unmute1.text.slice(0, 120));
  const daveHomeAfterUnmute = await req('/home');
  check('unmuted account post returns to the feed', daveHomeAfterUnmute.text.includes('eva block test post'), daveHomeAfterUnmute.text.slice(0, 240));
  const davePostPageAfterUnmute = await req('/post.php?id=' + daveRelPostId);
  check('unmuted comments return on the post page', davePostPageAfterUnmute.text.includes('eva block test comment') && davePostPageAfterUnmute.text.includes('eva muted reply'), davePostPageAfterUnmute.text.slice(0, 240));

  // Dave blocks Eva. Both follows go, and both accounts hide each other.
  const daveRelToken4 = csrf(daveHomeAfterUnmute.text);
  const block1 = await req('/api/block.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveRelToken4 },
    body: JSON.stringify({ username: EVA }),
  });
  const block1Json = JSON.parse(block1.text);
  check('dave can block eva', block1.status === 200 && block1Json.ok === true && block1Json.blocked === true, block1.text.slice(0, 120));
  const evaAfterBlock = JSON.parse((await req('/api/v1/users/' + EVA)).text);
  check(
    'block removes follows both ways',
    Boolean(evaAfterBlock.user) && evaAfterBlock.user.followers === 0 && evaAfterBlock.user.following === 0,
    JSON.stringify(evaAfterBlock.user || {}).slice(0, 240)
  );
  const daveHomeBlocked = await req('/home');
  check('blocked account post is hidden from the blocker feed', !daveHomeBlocked.text.includes('eva block test post') && !daveHomeBlocked.text.includes('eva block test comment'), daveHomeBlocked.text.slice(0, 220));
  const evaProfileAsDaveBlocked = await req('/profile.php?u=' + EVA);
  check(
    'blocked profile hides posts and shows unblock',
    evaProfileAsDaveBlocked.status === 200 &&
      evaProfileAsDaveBlocked.text.includes('You blocked @' + EVA) &&
      !evaProfileAsDaveBlocked.text.includes('follow-btn') &&
      evaProfileAsDaveBlocked.text.includes('block-btn is-blocking') &&
      evaProfileAsDaveBlocked.text.includes('>Unblock</button>'),
    evaProfileAsDaveBlocked.text.slice(0, 260)
  );
  const daveSettingsBlocked = await req('/settings.php');
  check(
    'settings lists blocked accounts with unblock',
    daveSettingsBlocked.status === 200 &&
      daveSettingsBlocked.text.includes('id="blocked-muted"') &&
      daveSettingsBlocked.text.includes('data-username="' + EVA + '"') &&
      daveSettingsBlocked.text.includes('>Unblock</button>'),
    daveSettingsBlocked.text.slice(0, 260)
  );
  const davePostByIdForEva = await req('/api/v1/posts/' + daveRelPostId, { headers: { Authorization: 'Bearer ' + evaRelApiToken } });
  check('api v1 hides a blocked account post', davePostByIdForEva.status === 404, String(davePostByIdForEva.status));
  const evaPostByIdForDave = await req('/api/v1/posts/' + evaRelPostId, { headers: { Authorization: 'Bearer ' + daveRelApiToken } });
  check('api v1 hides the blocker post from the blocked account', evaPostByIdForDave.status === 404, String(evaPostByIdForDave.status));

  await login(EVA + '@example.com');
  const evaHomeBlocked = await req('/home');
  const evaBlockedToken = csrf(evaHomeBlocked.text);
  const evaFollowBlocked = await req('/api/follow.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': evaBlockedToken },
    body: JSON.stringify({ username: DAVE }),
  });
  check('a blocked account cannot follow the blocker', evaFollowBlocked.status === 403 && JSON.parse(evaFollowBlocked.text).error.includes('cannot follow'), evaFollowBlocked.text.slice(0, 140));
  const evaReplyBlocked = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': evaBlockedToken },
    body: JSON.stringify({ post_id: daveRelPostId, content: 'eva blocked reply' }),
  });
  check('a blocked account cannot reply to the blocker', evaReplyBlocked.status === 403 && JSON.parse(evaReplyBlocked.text).error.includes('cannot reply'), evaReplyBlocked.text.slice(0, 140));
  const evaV1FollowBlocked = await req('/api/v1/users/' + DAVE + '/follow', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + evaRelApiToken },
  });
  check('api v1 blocks follow with a blocked error', evaV1FollowBlocked.status === 403 && JSON.parse(evaV1FollowBlocked.text).code === 'blocked', evaV1FollowBlocked.text.slice(0, 140));
  const evaV1ReplyBlocked = await req(`/api/v1/posts/${daveRelPostId}/comments`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + evaRelApiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'eva blocked api reply' }),
  });
  check('api v1 stops a blocked account replying', evaV1ReplyBlocked.status === 404, evaV1ReplyBlocked.text.slice(0, 140));
  const evaPostPageBlocked = await req('/post.php?id=' + daveRelPostId);
  check('post page is hidden from the blocked account', evaPostPageBlocked.status === 404, String(evaPostPageBlocked.status));
  const daveProfileAsEvaBlocked = await req('/profile.php?u=' + DAVE);
  check(
    'blocked account sees the blocker profile hidden',
    daveProfileAsEvaBlocked.status === 200 &&
      daveProfileAsEvaBlocked.text.includes('@' + DAVE + ' blocked you') &&
      !daveProfileAsEvaBlocked.text.includes('dave block test post') &&
      daveProfileAsEvaBlocked.text.includes('disabled>Blocked</button>') &&
      !daveProfileAsEvaBlocked.text.includes('follow-btn'),
    daveProfileAsEvaBlocked.text.slice(0, 260)
  );
  const evaSearchBlocked = await req('/search?q=' + encodeURIComponent(DAVE) + '&tab=people');
  check('blocked account is hidden from search', evaSearchBlocked.status === 200 && !evaSearchBlocked.text.includes('@' + DAVE), evaSearchBlocked.text.slice(0, 220));
  const evaV1PostsBlocked = JSON.parse((await req('/api/v1/posts?username=' + DAVE + '&limit=5', { headers: { Authorization: 'Bearer ' + evaRelApiToken } })).text);
  check('api v1 hides blocked account posts from lists', Array.isArray(evaV1PostsBlocked.posts) && evaV1PostsBlocked.posts.length === 0, JSON.stringify(evaV1PostsBlocked).slice(0, 200));

  await login(DAVE + '@example.com');
  const daveHomeUnblock = await req('/home');
  const daveRelToken5 = csrf(daveHomeUnblock.text);
  const unblock1 = await req('/api/block.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveRelToken5 },
    body: JSON.stringify({ username: EVA }),
  });
  check('dave can unblock eva', unblock1.status === 200 && JSON.parse(unblock1.text).blocked === false, unblock1.text.slice(0, 120));
  const daveHomeAfterUnblock = await req('/home');
  check('unblocked account post returns to the feed', daveHomeAfterUnblock.text.includes('eva block test post'), daveHomeAfterUnblock.text.slice(0, 220));
  const evaProfileAfterUnblock = await req('/profile.php?u=' + EVA);
  check(
    'unblocked profile shows follow and mute controls again',
    evaProfileAfterUnblock.status === 200 &&
      !evaProfileAfterUnblock.text.includes('You blocked @' + EVA) &&
      evaProfileAfterUnblock.text.includes('follow-btn') &&
      evaProfileAfterUnblock.text.includes('mute-btn'),
    evaProfileAfterUnblock.text.slice(0, 240)
  );
  const daveSettingsAfterUnblock = await req('/settings.php');
  check(
    'settings removes the unblocked account',
    daveSettingsAfterUnblock.status === 200 && !daveSettingsAfterUnblock.text.includes('data-username="' + EVA + '"'),
    daveSettingsAfterUnblock.text.slice(0, 240)
  );

  // Public API block and mute controls.
  await login(EVA + '@example.com');
  await req('/home');
  const evaV1Block = await req('/api/v1/users/' + DAVE + '/block', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + evaRelApiToken },
  });
  check('api v1 block works', evaV1Block.status === 200 && JSON.parse(evaV1Block.text).blocked === true, evaV1Block.text.slice(0, 120));
  const evaV1Mute = await req('/api/v1/users/' + DAVE + '/mute', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + evaRelApiToken },
  });
  check('api v1 mute works', evaV1Mute.status === 200 && JSON.parse(evaV1Mute.text).muted === true, evaV1Mute.text.slice(0, 120));
  const evaV1PostsHidden = JSON.parse((await req('/api/v1/posts?username=' + DAVE + '&limit=5', { headers: { Authorization: 'Bearer ' + evaRelApiToken } })).text);
  check('api v1 hides muted and blocked account posts from lists', Array.isArray(evaV1PostsHidden.posts) && evaV1PostsHidden.posts.length === 0, JSON.stringify(evaV1PostsHidden).slice(0, 200));
  const evaV1Unblock = await req('/api/v1/users/' + DAVE + '/block', {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + evaRelApiToken },
  });
  check('api v1 unblock works', evaV1Unblock.status === 200 && JSON.parse(evaV1Unblock.text).blocked === false, evaV1Unblock.text.slice(0, 120));
  const evaV1PostsStillMuted = JSON.parse((await req('/api/v1/posts?username=' + DAVE + '&limit=5', { headers: { Authorization: 'Bearer ' + evaRelApiToken } })).text);
  check('api v1 still hides a muted account after unblock', Array.isArray(evaV1PostsStillMuted.posts) && evaV1PostsStillMuted.posts.length === 0, JSON.stringify(evaV1PostsStillMuted).slice(0, 200));
  const evaV1Unmute = await req('/api/v1/users/' + DAVE + '/mute', {
    method: 'DELETE',
    headers: { Authorization: 'Bearer ' + evaRelApiToken },
  });
  check('api v1 unmute works', evaV1Unmute.status === 200 && JSON.parse(evaV1Unmute.text).muted === false, evaV1Unmute.text.slice(0, 120));
  const evaV1PostsVisible = JSON.parse((await req('/api/v1/posts?username=' + DAVE + '&limit=5', { headers: { Authorization: 'Bearer ' + evaRelApiToken } })).text);
  check('api v1 shows posts again after unmute', Array.isArray(evaV1PostsVisible.posts) && evaV1PostsVisible.posts.length === 1, JSON.stringify(evaV1PostsVisible).slice(0, 200));
  const evaFollowAgain = await req('/api/follow.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf((await req('/home')).text) },
    body: JSON.stringify({ username: DAVE }),
  });
  check('eva can follow dave again after unblock', evaFollowAgain.status === 200 && JSON.parse(evaFollowAgain.text).following === true, evaFollowAgain.text.slice(0, 120));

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
