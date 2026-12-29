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

async function localFetch(url, options) {
  try {
    return await fetch(url, options);
  } catch (err) {
    // wrangler dev can close an idle keep-alive socket while a D1 command runs.
    if (err && err.cause && err.cause.code === 'EPIPE') return fetch(url, options);
    throw err;
  }
}

async function req(path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const cookie = cookieHeader();
  if (cookie) headers.Cookie = cookie;
  const res = await localFetch(BASE + path, Object.assign({}, options, { headers, redirect: 'manual' }));
  for (const sc of res.headers.getSetCookie()) {
    const pair = sc.split(';')[0];
    const eq = pair.indexOf('=');
    const value = pair.slice(eq + 1);
    if (value === '' || /Max-Age=0/i.test(sc)) jar.delete(pair.slice(0, eq));
    else jar.set(pair.slice(0, eq), value);
  }
  const text = await res.text();
  return { status: res.status, location: res.headers.get('Location'), retryAfter: res.headers.get('Retry-After'), text };
}

async function reqWith(cookie, path, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  if (cookie) headers.Cookie = cookie;
  const res = await localFetch(BASE + path, Object.assign({}, options, { headers, redirect: 'manual' }));
  const text = await res.text();
  return { status: res.status, location: res.headers.get('Location'), text };
}

const csrf = (html) => (html.match(/name="csrf-token" content="([^"]+)"/) || [, ''])[1];

async function login(email, password = 'secret123') {
  jar.clear();
  const page = await req('/login.php');
  const form = new URLSearchParams({ email, password, _csrf: csrf(page.text) });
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
  sql("UPDATE users SET verified = 0 WHERE username IN ('alice', 'bob')");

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

  // --- Staff badge for admins ---
  const aliceRowStaff = userRow(admin.text, 'alice');
  check(
    'admin row shows the purple staff badge without the verified flag',
    aliceRowStaff.includes('verified-badge verified-badge-staff') &&
      aliceRowStaff.includes('fill="#8b5cf6"') &&
      aliceRowStaff.includes('aria-label="Verified staff account"'),
    aliceRowStaff.slice(0, 300)
  );
  const staffProfile = await req('/profile.php?u=alice');
  check(
    'admin profile shows the purple staff badge automatically',
    staffProfile.status === 200 && staffProfile.text.includes('aria-label="Verified staff account"') && staffProfile.text.includes('fill="#8b5cf6"'),
    staffProfile.text.slice(0, 240)
  );
  const staffGuestProfile = await reqWith('', '/profile.php?u=alice');
  check(
    'guest sees the staff badge on an admin profile',
    staffGuestProfile.status === 200 && staffGuestProfile.text.includes('aria-label="Verified staff account"'),
    staffGuestProfile.text.slice(0, 240)
  );
  const staffPostsApi = JSON.parse((await req('/api/v1/posts?username=alice&limit=1')).text);
  check(
    'api v1 author has role, verified flag and staff badge',
    Boolean(staffPostsApi.posts) &&
      staffPostsApi.posts.length > 0 &&
      staffPostsApi.posts[0].author.role === 'admin' &&
      staffPostsApi.posts[0].author.verified === false &&
      staffPostsApi.posts[0].author.verified_badge === 'staff',
    JSON.stringify((staffPostsApi.posts && staffPostsApi.posts[0] && staffPostsApi.posts[0].author) || {}).slice(0, 240)
  );
  const aliceApiUser = JSON.parse((await req('/api/v1/users/alice')).text);
  check(
    'api v1 admin user has verified_badge staff',
    Boolean(aliceApiUser.user) && aliceApiUser.user.verified === false && aliceApiUser.user.verified_badge === 'staff',
    JSON.stringify(aliceApiUser.user || {}).slice(0, 240)
  );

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

  // --- Verified accounts ---
  check('admin page has verify buttons', promoted.text.includes('name="action" value="set_verified"') && userRow(promoted.text, 'bob').includes('>Verify<'), userRow(promoted.text, 'bob').slice(0, 260));

  const verifyBob = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_verified', user_id: String(bobId), verified: '1', _csrf: token }).toString(),
  });
  check('admin can verify a user', verifyBob.status === 200 && verifyBob.text.includes('User verified.'), verifyBob.text.slice(0, 160));
  const bobRowVerified = userRow(verifyBob.text, 'bob');
  check('verified user row has the blue checkmark', bobRowVerified.includes('class="verified-badge"') && bobRowVerified.includes('>Unverify<'), bobRowVerified.slice(0, 300));
  check('verified flag is saved', (sqlOne(`SELECT verified FROM users WHERE id = ${bobId}`) || {}).verified === 1);

  const bobVerifiedProfile = await req('/profile.php?u=bob');
  check('verified profile shows the blue checkmark, not the staff badge', bobVerifiedProfile.status === 200 && bobVerifiedProfile.text.includes('aria-label="Verified account"') && !bobVerifiedProfile.text.includes('verified-badge-staff'), bobVerifiedProfile.text.slice(0, 200));
  const bobGuestProfile = await reqWith('', '/profile.php?u=bob');
  check('guest sees the checkmark on a verified profile', bobGuestProfile.status === 200 && bobGuestProfile.text.includes('aria-label="Verified account"'), bobGuestProfile.text.slice(0, 200));
  const bobVerifiedSearch = await reqWith('', '/search?q=bob&tab=people');
  check('search person card shows the checkmark', bobVerifiedSearch.status === 200 && bobVerifiedSearch.text.includes('aria-label="Verified account"'), bobVerifiedSearch.text.slice(0, 200));
  const bobApiUser = await req('/api/v1/users/bob');
  const bobApiUserJson = JSON.parse(bobApiUser.text);
  check('api v1 user has verified true', bobApiUser.status === 200 && Boolean(bobApiUserJson.user) && bobApiUserJson.user.verified === true, bobApiUser.text.slice(0, 240));
  check('api v1 verified user has verified_badge verified', bobApiUser.status === 200 && Boolean(bobApiUserJson.user) && bobApiUserJson.user.verified_badge === 'verified', bobApiUser.text.slice(0, 240));

  // Verify alice too, so her posts and comments show the checkmark.
  const verifyAlice = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_verified', user_id: String(aliceId), verified: '1', _csrf: csrf(verifyBob.text) }).toString(),
  });
  check('admin can verify himself', verifyAlice.status === 200 && verifyAlice.text.includes('User verified.'), verifyAlice.text.slice(0, 160));
  const verifiedFeed = await req('/api/feed.php?user=alice');
  const verifiedFeedHtml = JSON.parse(verifiedFeed.text).html || '';
  check(
    'admin post card shows the purple staff badge',
    verifiedFeedHtml.includes('verified-badge-staff') && verifiedFeedHtml.includes('fill="#8b5cf6"'),
    verifiedFeedHtml.slice(0, 260)
  );
  const verifiedPostsApi = await req('/api/v1/posts?username=alice&limit=5');
  const verifiedPostsJson = JSON.parse(verifiedPostsApi.text);
  check('api v1 post author has verified true', verifiedPostsApi.status === 200 && Array.isArray(verifiedPostsJson.posts) && verifiedPostsJson.posts.length > 0 && verifiedPostsJson.posts.every((p) => p.author.verified === true), verifiedPostsApi.text.slice(0, 260));
  check('api v1 admin post author has verified_badge staff', verifiedPostsApi.status === 200 && Array.isArray(verifiedPostsJson.posts) && verifiedPostsJson.posts.length > 0 && verifiedPostsJson.posts.every((p) => p.author.verified_badge === 'staff'), verifiedPostsApi.text.slice(0, 260));

  const badgePost = await makePost(csrf(verifyAlice.text), 'verified badge post');
  const badgePostId = JSON.parse(badgePost.text).post_id;
  const badgeComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(verifyAlice.text) },
    body: JSON.stringify({ post_id: badgePostId, content: 'verified badge comment' }),
  });
  const badgeCommentJson = JSON.parse(badgeComment.text);
  check(
    'new comment by an admin has verified true, role admin and staff badge',
    badgeComment.status === 200 &&
      Boolean(badgeCommentJson.comment) &&
      badgeCommentJson.comment.verified === true &&
      badgeCommentJson.comment.role === 'admin' &&
      badgeCommentJson.comment.verified_badge === 'staff',
    badgeComment.text.slice(0, 240)
  );
  const adminCommentList = JSON.parse((await req(`/api/comments.php?post_id=${badgePostId}`)).text);
  check(
    'web api comment list has verified_badge staff for an admin',
    (adminCommentList.comments || []).some((c) => c.username === 'alice' && c.verified_badge === 'staff'),
    JSON.stringify(adminCommentList.comments || []).slice(0, 240)
  );
  const badgePostPage = await req(`/post.php?id=${badgePostId}`);
  check(
    'admin comment shows the purple staff badge on the post page',
    badgePostPage.status === 200 &&
      badgePostPage.text.includes('verified badge comment') &&
      badgePostPage.text.includes('verified-badge-staff') &&
      badgePostPage.text.includes('fill="#8b5cf6"'),
    badgePostPage.text.slice(0, 240)
  );

  const unverifyBob = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_verified', user_id: String(bobId), verified: '0', _csrf: csrf(verifyAlice.text) }).toString(),
  });
  check('admin can remove verification', unverifyBob.status === 200 && unverifyBob.text.includes('Verification removed.'), unverifyBob.text.slice(0, 160));
  const bobRowPlain = userRow(unverifyBob.text, 'bob');
  check('unverified row has no checkmark', !bobRowPlain.includes('verified-badge') && bobRowPlain.includes('>Verify<'), bobRowPlain.slice(0, 300));
  check('verified flag is cleared', (sqlOne(`SELECT verified FROM users WHERE id = ${bobId}`) || {}).verified === 0);
  const bobPlainProfile = await req('/profile.php?u=bob');
  check('unverified profile has no checkmark', bobPlainProfile.status === 200 && !bobPlainProfile.text.includes('aria-label="Verified account"'), bobPlainProfile.text.slice(0, 200));
  const bobPlainApi = JSON.parse((await req('/api/v1/users/bob')).text);
  check('api v1 user has verified false', Boolean(bobPlainApi.user) && bobPlainApi.user.verified === false, JSON.stringify(bobPlainApi.user || {}).slice(0, 200));
  check('api v1 unverified user has verified_badge null', Boolean(bobPlainApi.user) && bobPlainApi.user.verified_badge === null, JSON.stringify(bobPlainApi.user || {}).slice(0, 200));

  // Put alice back to unverified so the rest of the test sees plain accounts.
  const unverifyAlice = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_verified', user_id: String(aliceId), verified: '0', _csrf: csrf(unverifyBob.text) }).toString(),
  });
  check('verification can be removed from the admin himself', unverifyAlice.status === 200 && unverifyAlice.text.includes('Verification removed.'), unverifyAlice.text.slice(0, 160));
  const aliceStaffStill = await req('/profile.php?u=alice');
  check(
    'admin keeps the purple staff badge after unverify',
    aliceStaffStill.status === 200 && aliceStaffStill.text.includes('aria-label="Verified staff account"') && !aliceStaffStill.text.includes('aria-label="Verified account"'),
    aliceStaffStill.text.slice(0, 240)
  );
  const aliceStaffApi = JSON.parse((await req('/api/v1/users/alice')).text);
  check(
    'api v1 admin keeps role admin with verified false',
    Boolean(aliceStaffApi.user) && aliceStaffApi.user.role === 'admin' && aliceStaffApi.user.verified === false,
    JSON.stringify(aliceStaffApi.user || {}).slice(0, 240)
  );
  check(
    'api v1 admin keeps verified_badge staff after unverify',
    Boolean(aliceStaffApi.user) && aliceStaffApi.user.verified_badge === 'staff',
    JSON.stringify(aliceStaffApi.user || {}).slice(0, 240)
  );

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

  // --- Reports and comment delete ---
  const aliceHome2 = await req('/home');
  const aliceToken2 = csrf(aliceHome2.text);
  const reportPost = await makePost(aliceToken2, 'report target post');
  const reportPostId = JSON.parse(reportPost.text).post_id;
  check('alice can make a report target post', reportPost.status === 200 && reportPostId > 0, reportPost.text.slice(0, 120));

  const aliceComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken2 },
    body: JSON.stringify({ post_id: reportPostId, content: 'report target comment' }),
  });
  const aliceCommentJson = JSON.parse(aliceComment.text);
  const aliceCommentId = aliceCommentJson.comment && aliceCommentJson.comment.id;
  check('own comment has delete flag only', Boolean(aliceCommentId) && aliceCommentJson.comment.can_delete === true && aliceCommentJson.comment.can_report === false, aliceComment.text.slice(0, 200));

  const aliceList = JSON.parse((await req(`/api/comments.php?post_id=${reportPostId}`)).text);
  const ownComment = (aliceList.comments || []).find((c) => c.id === aliceCommentId);
  check('own comment in list can be deleted but not reported', Boolean(ownComment && ownComment.can_delete && !ownComment.can_report), JSON.stringify(ownComment));

  const selfReport = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': aliceToken2 },
    body: JSON.stringify({ post_id: reportPostId, reason: 'mine' }),
  });
  check('cannot report own post', selfReport.status === 400, selfReport.text.slice(0, 120));

  const noCsrfReport = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post_id: reportPostId }),
  });
  check('report without csrf is 419', noCsrfReport.status === 419, String(noCsrfReport.status));

  // A plain user cannot delete another person's comment.
  const RUN = Date.now().toString(36).slice(-5);
  const dave = 'dave' + RUN;
  const daveId = await ensureAccount(dave, dave + '@example.com');
  check('dave account exists', daveId > 0, String(daveId));
  const daveLogin = await login(dave + '@example.com');
  check('dave can log in', daveLogin.status === 302, String(daveLogin.status));
  const daveHome = await req('/home');
  const daveToken = csrf(daveHome.text);
  const daveDelete = await req('/api/delete-comment.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken },
    body: JSON.stringify({ comment_id: aliceCommentId }),
  });
  check('plain user cannot delete another comment', daveDelete.status === 403, daveDelete.text.slice(0, 120));

  // Dave reports the post and the comment.
  const reportPostRes = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken },
    body: JSON.stringify({ post_id: reportPostId, reason: 'spam test' }),
  });
  check('report post works', reportPostRes.status === 200 && JSON.parse(reportPostRes.text).ok === true, reportPostRes.text.slice(0, 120));
  const reportAgain = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken },
    body: JSON.stringify({ post_id: reportPostId, reason: 'spam test' }),
  });
  check('second report is not duplicated', JSON.parse(reportAgain.text).already === true, reportAgain.text.slice(0, 120));
  const reportCommentRes = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken },
    body: JSON.stringify({ comment_id: aliceCommentId, reason: 'rude test' }),
  });
  check('report comment works', reportCommentRes.status === 200 && JSON.parse(reportCommentRes.text).ok === true, reportCommentRes.text.slice(0, 120));

  // A guest cannot report.
  jar.clear();
  const guestReport = await req('/api/report.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post_id: reportPostId }),
  });
  check('guest cannot report', guestReport.status === 401, String(guestReport.status));

  // Dave can delete his own comment, and the comment count drops.
  await login(dave + '@example.com');
  const daveHome2 = await req('/home');
  const daveToken2 = csrf(daveHome2.text);
  const daveComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken2 },
    body: JSON.stringify({ post_id: reportPostId, content: 'dave own comment' }),
  });
  const daveCommentId = JSON.parse(daveComment.text).comment && JSON.parse(daveComment.text).comment.id;
  const daveOwnDelete = await req('/api/delete-comment.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken2 },
    body: JSON.stringify({ comment_id: daveCommentId }),
  });
  check('author can delete own comment', daveOwnDelete.status === 200 && JSON.parse(daveOwnDelete.text).ok === true, daveOwnDelete.text.slice(0, 120));
  const afterOwnDelete = JSON.parse((await req(`/api/comments.php?post_id=${reportPostId}`)).text).comments || [];
  check('own deleted comment is gone', !afterOwnDelete.some((c) => c.id === daveCommentId));
  const missingComment = await req('/api/delete-comment.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken2 },
    body: JSON.stringify({ comment_id: 99999999 }),
  });
  check('delete missing comment is 404', missingComment.status === 404, String(missingComment.status));

  // Admin page shows the reports and their actions.
  await login('alice@example.com');
  const adminReports = await req('/admin.php');
  check('admin page lists reports', adminReports.text.includes('id="reports"') && adminReports.text.includes('class="admin-report-row"'), adminReports.text.slice(0, 200));
  const postReportRow = adminReports.text.split('<div class="admin-report-row"').find((r) => r.includes('report target post')) || '';
  const commentReportRow = adminReports.text.split('<div class="admin-report-row"').find((r) => r.includes('report target comment')) || '';
  check('post report row has delete post action', postReportRow.includes('value="delete_post"') && postReportRow.includes('spam test'), postReportRow.slice(0, 300));
  check('comment report row has delete comment action', commentReportRow.includes('value="delete_comment"') && commentReportRow.includes('rude test'), commentReportRow.slice(0, 300));

  // Admin deletes the reported comment from the reports list.
  const commentTarget = (commentReportRow.match(/name="comment_id" value="(\d+)"/) || [])[1];
  const delComment = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'delete_comment', comment_id: commentTarget || '0', _csrf: csrf(adminReports.text) }).toString(),
  });
  check('admin can delete a comment', delComment.status === 200 && delComment.text.includes('Comment deleted.'), delComment.text.slice(0, 160));
  check('comment report closes with the comment', !delComment.text.split('<div class="admin-report-row"').some((r) => r.includes('report target comment')));
  const commentsAfterAdminDelete = JSON.parse((await req(`/api/comments.php?post_id=${reportPostId}`)).text).comments || [];
  check('reported comment is gone', !commentsAfterAdminDelete.some((c) => c.id === Number(commentTarget)), JSON.stringify(commentsAfterAdminDelete).slice(0, 160));

  // Admin dismisses the post report. The post stays up.
  const postReportId = (postReportRow.match(/data-report-id="(\d+)"/) || [])[1];
  const dismiss = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'dismiss_report', report_id: postReportId || '0', _csrf: csrf(delComment.text) }).toString(),
  });
  check('admin can dismiss a report', dismiss.status === 200 && dismiss.text.includes('Report dismissed.'), dismiss.text.slice(0, 160));
  check('dismissed report leaves the post up', (await req('/api/feed.php')).text.includes('report target post'));
  const cleanupPost = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'delete_post', post_id: String(reportPostId), _csrf: csrf(dismiss.text) }).toString(),
  });
  check('admin can delete the reported post', cleanupPost.status === 200 && cleanupPost.text.includes('Post deleted.'), cleanupPost.text.slice(0, 160));

  // A moderator can delete another user's comment.
  await login(dave + '@example.com');
  const daveHome3 = await req('/home');
  const daveToken3 = csrf(daveHome3.text);
  const davePostRes = await makePost(daveToken3, 'dave moderator comment target');
  const davePostId = JSON.parse(davePostRes.text).post_id;
  const daveCommentRes = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': daveToken3 },
    body: JSON.stringify({ post_id: davePostId, content: 'dave comment to moderate' }),
  });
  const daveCommentId2 = JSON.parse(daveCommentRes.text).comment && JSON.parse(daveCommentRes.text).comment.id;
  await login('bob@example.com');
  const bobHome = await req('/home');
  const bobModDelete = await req('/api/delete-comment.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(bobHome.text) },
    body: JSON.stringify({ comment_id: daveCommentId2 }),
  });
  check('moderator can delete another user comment', bobModDelete.status === 200 && JSON.parse(bobModDelete.text).ok === true, bobModDelete.text.slice(0, 120));
  const bobCommentList = JSON.parse((await req(`/api/comments.php?post_id=${davePostId}`)).text).comments || [];
  check('moderator delete removes the comment', !bobCommentList.some((c) => c.id === daveCommentId2), JSON.stringify(bobCommentList).slice(0, 160));

  // --- Moderator signup switch ---
  const modPage = await req('/admin.php');
  check('moderator can open the admin page', modPage.status === 200 && modPage.text.includes('id="signups"'), `${modPage.status} ${modPage.text.slice(0, 160)}`);
  check('moderator page hides admin-only parts', !modPage.text.includes('id="cards"') && !modPage.text.includes('name="set_role"') && !modPage.text.includes('name="set_verified"'), modPage.text.slice(0, 160));

  const closedRes = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'close_signup', _csrf: csrf(modPage.text) }).toString(),
  });
  check('moderator can close signup', closedRes.status === 200 && closedRes.text.includes('Signups closed.') && closedRes.text.includes('Signups are closed.'), `${closedRes.status} ${closedRes.text.slice(0, 160)}`);

  const closedPage = await req('/register.php');
  check('signup page shows the closed message', closedPage.status === 200 && closedPage.text.includes('Signups are closed for now.') && !closedPage.text.includes('name="username"'), closedPage.text.slice(0, 200));
  const lockedName = 'closed' + RUN;
  const lockedForm = new URLSearchParams({ username: lockedName, email: lockedName + '@example.com', password: 'secret123', display_name: lockedName, _csrf: csrf(closedPage.text) });
  const lockedReg = await req('/register.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: lockedForm.toString(),
  });
  check('signup is blocked while closed', lockedReg.status === 403 && lockedReg.text.includes('Signups are closed for now.'), `${lockedReg.status} ${lockedReg.text.slice(0, 160)}`);
  check('closed signup makes no account', userId(lockedName) === 0, String(userId(lockedName)));

  const modAdminAction = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_role', user_id: String(bobId), role: 'user', _csrf: csrf(closedRes.text) }).toString(),
  });
  check('moderator cannot change roles', modAdminAction.status === 403 && modAdminAction.text.includes('Only admins can do that.'), `${modAdminAction.status} ${modAdminAction.text.slice(0, 160)}`);
  const bobRoleRow = sqlOne(`SELECT role FROM users WHERE id = ${bobId}`);
  check('moderator role is unchanged', bobRoleRow && bobRoleRow.role === 'moderator', JSON.stringify(bobRoleRow));

  const modVerifyAction = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'set_verified', user_id: String(bobId), verified: '1', _csrf: csrf(modAdminAction.text) }).toString(),
  });
  check('moderator cannot verify accounts', modVerifyAction.status === 403 && modVerifyAction.text.includes('Only admins can do that.'), `${modVerifyAction.status} ${modVerifyAction.text.slice(0, 160)}`);
  check('moderator cannot verify himself', (sqlOne(`SELECT verified FROM users WHERE id = ${bobId}`) || {}).verified === 0);

  await login('alice@example.com');
  const signupAdminPage = await req('/admin.php');
  const reopened = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'open_signup', _csrf: csrf(signupAdminPage.text) }).toString(),
  });
  check('admin can open signup again', reopened.status === 200 && reopened.text.includes('Signups opened.') && reopened.text.includes('Signups are open.'), `${reopened.status} ${reopened.text.slice(0, 160)}`);
  const openPage = await req('/register.php');
  check('signup form is back', openPage.status === 200 && openPage.text.includes('name="username"') && !openPage.text.includes('Signups are closed for now.'), openPage.text.slice(0, 200));

  // --- Suspend and terminate ---
  await login('bob@example.com');
  await req('/home');
  const bobCookie = `aa_sid=${jar.get('aa_sid') || ''}`;

  await login('alice@example.com');
  const adminSuspendPage = await req('/admin.php');
  const suspended = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'suspend_user', user_id: String(bobId), _csrf: csrf(adminSuspendPage.text) }).toString(),
  });
  check('admin can suspend a user', suspended.status === 200 && suspended.text.includes('User suspended.'), suspended.text.slice(0, 160));
  check('suspended user has a status badge', userRow(suspended.text, 'bob').includes('status-badge suspended'), userRow(suspended.text, 'bob').slice(0, 200));

  const selfSuspend = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'suspend_user', user_id: String(aliceId), _csrf: csrf(suspended.text) }).toString(),
  });
  check('admin cannot suspend himself', selfSuspend.text.includes('You cannot suspend your own account.'));
  const selfTerminate = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'terminate_user', user_id: String(aliceId), _csrf: csrf(selfSuspend.text) }).toString(),
  });
  check('admin cannot terminate himself', selfTerminate.text.includes('You cannot terminate your own account.'));

  const bobOldHome = await reqWith(bobCookie, '/home');
  check('suspended user is signed out', bobOldHome.status === 302 && bobOldHome.location === '/login.php', `${bobOldHome.status} ${bobOldHome.location}`);
  const bobOldPost = await reqWith(bobCookie, '/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ post_id: davePostId, content: 'should not work' }),
  });
  check('suspended session cannot write', bobOldPost.status === 401, String(bobOldPost.status));
  const blockedLogin = await login('bob@example.com');
  check('suspended user cannot log in', blockedLogin.status === 403 && blockedLogin.text.includes('This account is suspended.'), `${blockedLogin.status} ${blockedLogin.text.slice(0, 160)}`);

  await login('alice@example.com');
  const restorePage = await req('/admin.php');
  const restored = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'activate_user', user_id: String(bobId), _csrf: csrf(restorePage.text) }).toString(),
  });
  check('admin can restore a user', restored.status === 200 && restored.text.includes('User restored.'), restored.text.slice(0, 160));
  const bobLoginAgain = await login('bob@example.com');
  check('restored user can log in again', bobLoginAgain.status === 302, String(bobLoginAgain.status));

  // Terminate a throwaway user: the account closes and its content goes.
  const erin = 'erin' + RUN;
  const erinId = await ensureAccount(erin, erin + '@example.com');
  check('terminate target exists', erinId > 0, String(erinId));
  const erinLogin = await login(erin + '@example.com');
  check('terminate target can log in', erinLogin.status === 302, String(erinLogin.status));
  const erinHome = await req('/home');
  const erinToken = csrf(erinHome.text);
  const erinPost = await makePost(erinToken, 'erin secret post');
  const erinPostId = JSON.parse(erinPost.text).post_id;
  check('terminate target can post', erinPost.status === 200 && erinPostId > 0, erinPost.text.slice(0, 120));
  const erinComment = await req('/api/comments.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': erinToken },
    body: JSON.stringify({ post_id: erinPostId, content: 'erin secret comment' }),
  });
  check('terminate target can comment', erinComment.status === 200, erinComment.text.slice(0, 120));

  await login('alice@example.com');
  const beforeTerminate = await req('/admin.php');
  const noReasonTerminate = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'terminate_user', user_id: String(erinId), _csrf: csrf(beforeTerminate.text) }).toString(),
  });
  check(
    'terminate needs a reason',
    noReasonTerminate.status === 200 && noReasonTerminate.text.includes('Enter a reason for the termination.') && !noReasonTerminate.text.includes('User terminated.'),
    noReasonTerminate.text.slice(0, 160)
  );
  const terminated = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'terminate_user', user_id: String(erinId), reason: 'Repeated spam and abuse.', _csrf: csrf(noReasonTerminate.text) }).toString(),
  });
  check('admin can terminate a user', terminated.status === 200 && terminated.text.includes('User terminated.'), terminated.text.slice(0, 160));
  const erinRow = userRow(terminated.text, erin);
  check('terminated user has a status badge', erinRow.includes('status-badge terminated'), erinRow.slice(0, 200));
  check('terminated user has no moderation buttons', !erinRow.includes('value="suspend_user"') && !erinRow.includes('value="terminate_user"'), erinRow.slice(0, 200));
  check('terminated user keeps the reason', (sqlOne(`SELECT status_reason FROM users WHERE id = ${erinId}`) || {}).status_reason === 'Repeated spam and abuse.');
  const feedAfterTerminate = await req('/api/feed.php');
  check('terminated user posts are deleted', !feedAfterTerminate.text.includes('erin secret post') && !feedAfterTerminate.text.includes(`data-post-id="${erinPostId}"`));
  const commentsAfterTerminate = JSON.parse((await req(`/api/comments.php?post_id=${erinPostId}`)).text).comments || [];
  check('terminated user comments are deleted', commentsAfterTerminate.length === 0, JSON.stringify(commentsAfterTerminate).slice(0, 160));
  const terminatedProfile = await req('/profile.php?u=' + erin);
  check('terminated profile is 404', terminatedProfile.status === 404, String(terminatedProfile.status));

  // The terminated user signs in and gets the terminated screen, not the feed.
  const erinBlocked = await login(erin + '@example.com');
  check('terminated user goes to the terminated screen', erinBlocked.status === 302 && erinBlocked.location === '/terminated', `${erinBlocked.status} ${erinBlocked.location}`);
  const erinCookie = `aa_sid=${jar.get('aa_sid') || ''}`;
  const erinTerminatedPage = await req('/terminated');
  check('terminated screen shows the caption', erinTerminatedPage.status === 200 && erinTerminatedPage.text.includes('This account terminates here'), `${erinTerminatedPage.status} ${erinTerminatedPage.text.slice(0, 160)}`);
  check('terminated screen shows the reason', erinTerminatedPage.text.includes('Repeated spam and abuse.') && erinTerminatedPage.text.includes('name="appeal"'), erinTerminatedPage.text.slice(0, 200));
  const erinHomeBlocked = await req('/home');
  check('terminated session cannot open the feed', erinHomeBlocked.status === 302 && erinHomeBlocked.location === '/terminated', `${erinHomeBlocked.status} ${erinHomeBlocked.location}`);

  const emptyAppeal = await req('/terminated.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ appeal: '   ', _csrf: csrf(erinTerminatedPage.text) }).toString(),
  });
  check('an empty appeal is rejected', emptyAppeal.status === 400 && emptyAppeal.text.includes('Write your appeal before you send it.'), `${emptyAppeal.status} ${emptyAppeal.text.slice(0, 160)}`);
  const sentAppeal = await req('/terminated.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ appeal: 'I am sorry for the spam. It will not happen again.', _csrf: csrf(erinTerminatedPage.text) }).toString(),
  });
  check('terminated user can send an appeal', sentAppeal.status === 200 && sentAppeal.text.includes('Your appeal was sent.') && sentAppeal.text.includes('Your appeal is under review'), `${sentAppeal.status} ${sentAppeal.text.slice(0, 200)}`);
  const appealAgain = await req('/terminated.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ appeal: 'A second appeal while the first is open.', _csrf: csrf(sentAppeal.text) }).toString(),
  });
  check('a second open appeal is blocked', appealAgain.status === 400 && appealAgain.text.includes('You already have an open appeal.'), `${appealAgain.status} ${appealAgain.text.slice(0, 160)}`);

  await login('alice@example.com');
  const beforeAppeal = await req('/admin.php');
  const appealRow =
    beforeAppeal.text
      .split('<div class="admin-report-row admin-appeal-row"')
      .find((row) => row.includes('data-appeal-id="') && row.includes(`<strong>@${erin}</strong>`)) || '';
  const erinAppealId = (appealRow.match(/data-appeal-id="(\d+)"/) || [])[1] || '';
  check(
    'admin page lists the appeal',
    beforeAppeal.status === 200 && Boolean(erinAppealId) && appealRow.includes('I am sorry for the spam. It will not happen again.') && appealRow.includes('Terminated for: Repeated spam and abuse.'),
    appealRow.slice(0, 240)
  );
  const denied = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'deny_appeal', appeal_id: erinAppealId, _csrf: csrf(beforeAppeal.text) }).toString(),
  });
  check('admin can deny an appeal', denied.status === 200 && denied.text.includes('Appeal denied.') && !denied.text.includes(`data-appeal-id="${erinAppealId}"`), denied.text.slice(0, 160));
  const erinDeniedPage = await reqWith(erinCookie, '/terminated');
  check('terminated screen shows a denied appeal', erinDeniedPage.status === 200 && erinDeniedPage.text.includes('Your appeal was denied') && !erinDeniedPage.text.includes('name="appeal"'), erinDeniedPage.text.slice(0, 200));
  const appealCooldown = await reqWith(erinCookie, '/terminated.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ appeal: 'Please look again.', _csrf: csrf(erinDeniedPage.text) }).toString(),
  });
  check('a new appeal waits 24 hours after a denial', appealCooldown.status === 400 && appealCooldown.text.includes('24 hours'), `${appealCooldown.status} ${appealCooldown.text.slice(0, 160)}`);

  // A second terminated user appeals, and an admin accepts it.
  const frank = 'frank' + RUN;
  const frankId = await ensureAccount(frank, frank + '@example.com');
  await login('alice@example.com');
  const beforeFrank = await req('/admin.php');
  const frankTerm = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'terminate_user', user_id: String(frankId), reason: 'Wrongful report.', _csrf: csrf(beforeFrank.text) }).toString(),
  });
  check('admin can terminate a second user', frankTerm.status === 200 && frankTerm.text.includes('User terminated.'), frankTerm.text.slice(0, 160));
  const frankBlocked = await login(frank + '@example.com');
  check('second terminated user goes to the terminated screen', frankBlocked.status === 302 && frankBlocked.location === '/terminated', `${frankBlocked.status} ${frankBlocked.location}`);
  const frankCookie = `aa_sid=${jar.get('aa_sid') || ''}`;
  const frankPage = await req('/terminated');
  const frankSent = await req('/terminated.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ appeal: 'This was a mistake. Please restore me.', _csrf: csrf(frankPage.text) }).toString(),
  });
  check('second terminated user can appeal', frankSent.status === 200 && frankSent.text.includes('Your appeal is under review'), `${frankSent.status} ${frankSent.text.slice(0, 160)}`);
  await login('alice@example.com');
  const beforeAccept = await req('/admin.php');
  const frankAppealRow =
    beforeAccept.text
      .split('<div class="admin-report-row admin-appeal-row"')
      .find((row) => row.includes('data-appeal-id="') && row.includes(`<strong>@${frank}</strong>`)) || '';
  const frankAppealId = (frankAppealRow.match(/data-appeal-id="(\d+)"/) || [])[1] || '';
  const accepted = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'accept_appeal', appeal_id: frankAppealId, _csrf: csrf(beforeAccept.text) }).toString(),
  });
  check('admin can accept an appeal', accepted.status === 200 && accepted.text.includes('Appeal accepted. Account restored.') && userRow(accepted.text, frank).includes('value="suspend_user"'), accepted.text.slice(0, 160));
  const frankRestored = sqlOne(`SELECT status, status_reason FROM users WHERE id = ${frankId}`) || {};
  check('an accepted appeal restores the account', frankRestored.status === 'active' && frankRestored.status_reason === '', JSON.stringify(frankRestored));
  const frankBackHome = await reqWith(frankCookie, '/terminated');
  check('restored user leaves the terminated screen', frankBackHome.status === 302 && frankBackHome.location === '/home', `${frankBackHome.status} ${frankBackHome.location}`);
  const frankLoginAgain = await login(frank + '@example.com');
  check('restored user from an appeal can log in', frankLoginAgain.status === 302 && frankLoginAgain.location === '/home', `${frankLoginAgain.status} ${frankLoginAgain.location}`);

  const restoreTerminatedPage = await login('alice@example.com');
  check('admin can log in before the restore check', restoreTerminatedPage.status === 302, String(restoreTerminatedPage.status));
  const restoreTerminated = await req('/admin.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'activate_user', user_id: String(erinId), _csrf: csrf((await req('/admin.php')).text) }).toString(),
  });
  check('terminated account cannot be restored', restoreTerminated.text.includes('A terminated account cannot be restored.'), restoreTerminated.text.slice(0, 160));

  // --- Rate limits on the login and signup forms ---
  sql("DELETE FROM api_rate WHERE key LIKE 'login-fail:%' OR key LIKE 'register:%'");

  // One account gets blocked after 10 wrong passwords.
  const lockUser = 'lock' + RUN;
  await ensureAccount(lockUser, lockUser + '@example.com');
  let wrongRes = null;
  for (let i = 0; i < 10; i++) {
    wrongRes = await login(lockUser + '@example.com', 'wrong-pass-' + i);
  }
  check('wrong password answers 401', wrongRes && wrongRes.status === 401, wrongRes ? String(wrongRes.status) : 'no response');
  const accountLocked = await login(lockUser + '@example.com');
  check(
    'account is blocked after 10 wrong passwords',
    accountLocked.status === 429 && accountLocked.text.includes('Too many wrong sign-in tries.') && Number(accountLocked.retryAfter) > 0,
    `${accountLocked.status} retry=${accountLocked.retryAfter} ${accountLocked.text.slice(0, 160)}`
  );
  check('blocked sign in shows the wait time', /Try again in \d+ minutes?\./.test(accountLocked.text), accountLocked.text.slice(0, 200));

  // Clear the lock; wrong tries are counted for the account, and a good password clears it.
  sql("DELETE FROM api_rate WHERE key LIKE 'login-fail:%'");
  for (let i = 0; i < 3; i++) {
    await login(lockUser + '@example.com', 'still-wrong-' + i);
  }
  const lockId = userId(lockUser);
  const failRow = sqlOne(`SELECT count FROM api_rate WHERE key = 'login-fail:user:${lockId}'`);
  check('wrong passwords are counted for the account', Boolean(failRow) && Number(failRow.count) === 3, JSON.stringify(failRow));
  const goodLogin = await login(lockUser + '@example.com');
  check('good password works under the limit', goodLogin.status === 302 && goodLogin.location === '/home', `${goodLogin.status} ${goodLogin.location}`);
  const clearedRow = sqlOne(`SELECT COUNT(*) AS n FROM api_rate WHERE key = 'login-fail:user:${lockId}'`);
  check('good password clears the account count', Number(clearedRow.n) === 0, JSON.stringify(clearedRow));

  // A wrong password for an unknown name counts for the address only.
  const beforeIp = sqlOne("SELECT SUM(count) AS n FROM api_rate WHERE key LIKE 'login-fail:ip:%'");
  const ghost = await login('nobody-' + RUN + '@example.com', 'wrong-pass');
  const afterIp = sqlOne("SELECT SUM(count) AS n FROM api_rate WHERE key LIKE 'login-fail:ip:%'");
  check('unknown name wrong password still answers 401', ghost.status === 401, String(ghost.status));
  check(
    'address failure count goes up',
    Number(afterIp && afterIp.n ? afterIp.n : 0) > Number(beforeIp && beforeIp.n ? beforeIp.n : 0),
    `${beforeIp && beforeIp.n} -> ${afterIp && afterIp.n}`
  );

  // Signup is counted per address and blocked after 10 new accounts in an hour.
  sql("DELETE FROM api_rate WHERE key LIKE 'register:%'");
  const regUser = 'reg' + RUN;
  const reg1 = await register(regUser, regUser + '@example.com');
  check('signup works under the limit', reg1.status === 302 && reg1.location === '/home', `${reg1.status} ${reg1.location}`);
  const regRow = sqlOne("SELECT key, count FROM api_rate WHERE key LIKE 'register:ip:%'");
  check('signup is counted for the address', Boolean(regRow) && Number(regRow.count) >= 1, JSON.stringify(regRow));
  if (regRow) {
    const nowSec = Math.floor(Date.now() / 1000);
    const windowStart = nowSec - (nowSec % 3600);
    const key = String(regRow.key).replace(/'/g, "''");
    sql(`UPDATE api_rate SET count = 10, window_start = ${windowStart} WHERE key = '${key}'`);
  }
  const regUser2 = 'reg' + RUN + 'b';
  const reg2 = await register(regUser2, regUser2 + '@example.com');
  check(
    'signup is blocked after the limit',
    reg2.status === 429 && reg2.text.includes('Too many new accounts from this address.') && Number(reg2.retryAfter) > 0,
    `${reg2.status} retry=${reg2.retryAfter} ${reg2.text.slice(0, 160)}`
  );
  const regCheck = sqlOne(`SELECT COUNT(*) AS n FROM users WHERE username = '${regUser2}'`);
  check('blocked signup makes no account', Number(regCheck.n) === 0, JSON.stringify(regCheck));
  sql("DELETE FROM api_rate WHERE key LIKE 'register:%'");

  // --- Rate limits on new posts ---
  sql("DELETE FROM api_rate WHERE key LIKE 'post:%'");
  await login('alice@example.com');
  const postLimitHome = await req('/home');
  const postLimitToken = csrf(postLimitHome.text);

  const rejectedPost = await makePost(postLimitToken, '   ');
  const rejectedCount = sqlOne("SELECT COUNT(*) AS n FROM api_rate WHERE key LIKE 'post:%'");
  check(
    'a rejected post does not count for the post limit',
    rejectedPost.status === 400 && Number(rejectedCount.n) === 0,
    `${rejectedPost.status} ${JSON.stringify(rejectedCount)}`
  );

  const countedPost = await makePost(postLimitToken, 'post limit counted post');
  const countedUser = sqlOne(`SELECT count FROM api_rate WHERE key = 'post:user:${aliceId}'`);
  const countedDay = sqlOne("SELECT count FROM api_rate WHERE key = 'post:day'");
  check(
    'a new post counts for the account and the day',
    countedPost.status === 200 && Number(countedUser && countedUser.count) === 1 && Number(countedDay && countedDay.count) === 1,
    `${countedPost.status} ${JSON.stringify(countedUser)} ${JSON.stringify(countedDay)}`
  );

  // Fill the account's hourly count, then the next post is blocked.
  const postNowSec = Math.floor(Date.now() / 1000);
  sql(`UPDATE api_rate SET count = 40, window_start = ${postNowSec - (postNowSec % 3600)} WHERE key = 'post:user:${aliceId}'`);
  const postsBeforeLimit = sqlOne('SELECT COUNT(*) AS n FROM posts');
  const blockedPost = await makePost(postLimitToken, 'post over the limit must not exist');
  const postsAfterLimit = sqlOne('SELECT COUNT(*) AS n FROM posts');
  check(
    'the next post is blocked after 40 posts in an hour',
    blockedPost.status === 429 && blockedPost.text.includes('You are posting too fast.') && Number(blockedPost.retryAfter) > 0,
    `${blockedPost.status} retry=${blockedPost.retryAfter} ${blockedPost.text.slice(0, 160)}`
  );
  check(
    'a blocked post writes no row',
    Number(postsBeforeLimit.n) === Number(postsAfterLimit.n),
    `${postsBeforeLimit.n} -> ${postsAfterLimit.n}`
  );

  // The public API checks the same limit for the same account.
  const tokenPage = await req('/settings.php');
  const tokenForm = new URLSearchParams({ action: 'create_token', name: 'post-limit-test', _csrf: csrf(tokenPage.text) });
  const tokenRes = await req('/settings.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenForm.toString(),
  });
  const tokenMatch = tokenRes.text.match(/<pre class="api-code"><code>(aa_[0-9a-f]+)<\/code><\/pre>/);
  const postLimitApiToken = tokenMatch ? tokenMatch[1] : '';
  const blockedV1 = await req('/api/v1/posts', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + postLimitApiToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'api post over the limit must not exist' }),
  });
  const blockedV1Json = JSON.parse(blockedV1.text);
  check(
    'the public API blocks the same account',
    blockedV1.status === 429 && blockedV1Json.code === 'rate_limited' && Number(blockedV1.retryAfter) > 0,
    `${blockedV1.status} retry=${blockedV1.retryAfter} ${blockedV1.text.slice(0, 160)}`
  );

  // Fill the site-wide day count, then even an account under its own limit is blocked.
  sql(`DELETE FROM api_rate WHERE key = 'post:user:${aliceId}'`);
  sql(`UPDATE api_rate SET count = 1000000, window_start = ${postNowSec - (postNowSec % 86400)} WHERE key = 'post:day'`);
  const postsBeforeDay = sqlOne('SELECT COUNT(*) AS n FROM posts');
  const blockedDay = await makePost(postLimitToken, 'post over the day limit must not exist');
  const postsAfterDay = sqlOne('SELECT COUNT(*) AS n FROM posts');
  check(
    'new posts stop when the day limit is reached',
    blockedDay.status === 429 && blockedDay.text.includes('limit of new posts for today') && Number(blockedDay.retryAfter) > 0,
    `${blockedDay.status} retry=${blockedDay.retryAfter} ${blockedDay.text.slice(0, 160)}`
  );
  check(
    'a post over the day limit writes no row',
    Number(postsBeforeDay.n) === Number(postsAfterDay.n),
    `${postsBeforeDay.n} -> ${postsAfterDay.n}`
  );
  sql("DELETE FROM api_rate WHERE key LIKE 'post:%'");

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
