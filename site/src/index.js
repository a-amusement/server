// Request router for the a-amusement Worker.

import { ensureSchema } from './db.js';
import { nowIso, redirect, randomHex } from './util.js';
import { handleApiV1, hashToken } from './api-v1.js';
import { isSameOriginRequest } from '@freebuff/auth';
import {
  loadSession,
  startSession,
  destroySession,
  csrfToken,
  csrfValid,
  hashPassword,
  verifyPassword,
  isAdmin,
  isModerator,
  noPasswordHash,
} from './auth.js';
import {
  freebuffAuth,
  siteOrigin,
  signInUrl,
  userIdForSub,
  subForUser,
  linkAccount,
  unlinkUser,
  unlinkSub,
} from './freebuff.js';
import { assets } from './layout.js';
import { fetchPostPage, fetchPostForQuote, fetchPostById, fetchPostComments, deletePostTree } from './feed.js';
import { saveUpload, serveUpload } from './uploads.js';
import { handleApi } from './api.js';
import { removeCommentNotification } from './notifications.js';
import { followState, listFollowers, listFollowing } from './follows.js';
import { relationState, listBlocked, listMuted } from './relations.js';
import { landingPage } from './pages/landing.js';
import { aboutPage } from './pages/about.js';
import { homePage } from './pages/home.js';
import { profilePage, followListPage, notFoundPage } from './pages/profile.js';
import { postPage, postNotFoundPage } from './pages/post.js';
import { terminatedPage } from './pages/terminated.js';
import { loginPage, registerPage } from './pages/auth-pages.js';
import { settingsPage, adminPage } from './pages/settings-admin.js';
import { linkPage } from './pages/link-page.js';
import { apiDocsPage } from './pages/api-docs.js';
import { searchPage } from './pages/search.js';
import { cleanQuery, searchUsers, searchPostPage } from './search.js';
import { trendsPage } from './pages/trends.js';
import { getTrends } from './trends.js';
import { listCards, defaultCards, cleanCardInput, rawCard } from './cards.js';
import {
  loginBlock,
  addLoginFailure,
  clearLoginFailures,
  registerBlock,
  addRegistration,
} from './limits.js';
import { isSignupClosed, setSetting } from './site-settings.js';

function withCookie(session, response) {
  if (!session.setCookie) return response;
  const headers = new Headers(response.headers);
  headers.append('Set-Cookie', session.setCookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function currentUserRow(env, id) {
  return env.DB.prepare(
    'SELECT id, username, email, display_name, bio, avatar_path, banner_path, verified, role, status, status_reason, theme, created_at FROM users WHERE id = ?'
  )
    .bind(id)
    .first();
}

function servedAsset(pathname) {
  const asset = assets[pathname];
  if (!asset) return null;
  return new Response(asset.body, {
    headers: {
      'Content-Type': asset.type,
      // The browser must check /sw.js for a new version on each page load.
      'Cache-Control': pathname === '/sw.js' ? 'no-cache' : 'public, max-age=600',
    },
  });
}

async function handlePage(request, env, url, session) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const isPost = request.method === 'POST';
  const token = await csrfToken(env, url, session);
  // Freebuff sign in is available only when the deployment sets its config.
  const freebuffOn = Boolean(freebuffAuth(env, request));

  // A terminated account sees only its terminated screen and the log out link.
  if (session.terminatedUser && !['/terminated', '/terminated.php', '/logout.php'].includes(path)) {
    return redirect('/terminated');
  }

  if (path === '/auth/link.php') {
    const auth = freebuffAuth(env, request);
    if (!auth) {
      return new Response(notFoundPage(session.user, token), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }

    let form = null;
    let action = '';
    const signupClosed = await isSignupClosed(env);
    if (isPost) {
      // The visitor's own address may be a custom domain of this site.
      if (!isSameOriginRequest(request, siteOrigin(env, request))) {
        return new Response('Forbidden', {
          status: 403,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      form = await request.formData();
      action = String(form.get('action') || '');
      if (!csrfValid(request, session, form)) {
        return new Response(
          linkPage(null, token, {
            error: 'Your session expired. Reload the page and try again.',
            viewer: session.user,
            signupClosed,
          }),
          { status: 419, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      // Unlinking only needs the a-amusement session, not Freebuff.
      if (action === 'unlink') {
        if (!session.user) return redirect('/login.php');
        await unlinkUser(env, session.user.id);
        return redirect('/settings.php');
      }
    }

    const fbUser = await auth.getUser(request);
    if (!fbUser) return redirect(signInUrl('/auth/link.php'));

    const linkedId = await userIdForSub(env, fbUser.sub);
    if (linkedId) {
      const linkedUser = await currentUserRow(env, linkedId);
      if (linkedUser) {
        if (linkedUser.status === 'terminated') {
          if (!session.terminatedUser || Number(session.terminatedUser.id) !== Number(linkedId)) {
            await startSession(env, url, session, Number(linkedId));
          }
          return redirect('/terminated');
        }
        if (linkedUser.status && linkedUser.status !== 'active') {
          return new Response('This account is suspended.', {
            status: 403,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
        if (!session.user || Number(session.user.id) !== Number(linkedId)) {
          await startSession(env, url, session, Number(linkedId));
        }
        return redirect('/home');
      }
      await unlinkSub(env, fbUser.sub);
    }

    let error = '';
    let username = '';

    if (form) {
      if (action === 'link') {
        const email = String(form.get('email') || '').trim();
        const password = String(form.get('password') || '');
        if (email === '' || password === '') {
          error = 'Enter your email and password.';
        } else {
          const row = await env.DB.prepare(
            'SELECT id, password_hash, status FROM users WHERE lower(email) = lower(?) OR lower(username) = lower(?)'
          )
            .bind(email, email)
            .first();
          if (!row || !(await verifyPassword(password, row.password_hash))) {
            error = 'That email and password do not match an account.';
          } else if (row.status === 'terminated') {
            await startSession(env, url, session, Number(row.id));
            return redirect('/terminated');
          } else if (row.status && row.status !== 'active') {
            error = 'This account is suspended.';
          } else if (await subForUser(env, row.id)) {
            error = 'That account is already linked to another Freebuff account.';
          } else {
            await linkAccount(env, fbUser.sub, row.id);
            await startSession(env, url, session, Number(row.id));
            return redirect('/home');
          }
        }
      } else if (action === 'create' && signupClosed) {
        error = 'Signups are closed for now. Please come back later.';
      } else if (action === 'create') {
        username = String(form.get('username') || '').trim().toLowerCase();
        const email = String(fbUser.email || '').trim();
        if (!/^[a-z0-9_]{3,32}$/.test(username)) {
          error = 'Username must be 3–32 characters: letters, numbers, underscore.';
        } else if (await env.DB.prepare('SELECT 1 AS yes FROM users WHERE username = ?').bind(username).first()) {
          error = 'That username is taken.';
        } else if (email && (await env.DB.prepare('SELECT 1 AS yes FROM users WHERE email = ?').bind(email).first())) {
          error = 'An a-amusement account already uses the email of your Freebuff account. Sign in with that account to link it.';
        } else {
          const created = nowIso();
          const displayName = String(fbUser.name || '').trim().slice(0, 64) || username;
          const row = await env.DB.prepare(
            `INSERT INTO users (username, email, password_hash, display_name, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
          )
            .bind(username, email || `${username}@freebuff.invalid`, noPasswordHash(), displayName, created, created)
            .first();
          await linkAccount(env, fbUser.sub, row.id);
          await startSession(env, url, session, Number(row.id));
          return redirect('/home');
        }
      } else if (action === 'current') {
        if (!session.user) {
          error = 'Log in to a-amusement first.';
        } else if (await subForUser(env, session.user.id)) {
          error = 'That account is already linked to another Freebuff account.';
        } else {
          await linkAccount(env, fbUser.sub, session.user.id);
          return redirect('/settings.php');
        }
      } else {
        error = 'Unknown action.';
      }
    }

    return new Response(linkPage(fbUser, token, { error, username, viewer: session.user, signupClosed }), {
      status: error ? (signupClosed && action === 'create' ? 403 : 400) : 200,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/' || path === '/index.php') {
    let cards;
    try {
      cards = await listCards(env, { visibleOnly: true });
    } catch (err) {
      console.error('cards failed', err);
      cards = defaultCards();
    }
    return new Response(landingPage(session.user, token, cards), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/about' || path === '/about.php') {
    return new Response(aboutPage(session.user, token), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/api-docs' || path === '/api-docs.php') {
    return new Response(apiDocsPage(session.user, token, url.origin), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/trends' || path === '/trends.php') {
    let trends = [];
    try {
      trends = await getTrends(env, { limit: 30, viewerId: session.user ? Number(session.user.id) : null });
    } catch (err) {
      console.error('trends failed', err);
    }
    return new Response(trendsPage(session.user, token, trends), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/search' || path === '/search.php') {
    const query = cleanQuery(url.searchParams.get('q') || '');
    const tabRaw = String(url.searchParams.get('tab') || 'top').trim().toLowerCase();
    const tab = ['top', 'latest', 'people', 'media'].includes(tabRaw) ? tabRaw : 'top';
    let users = [];
    let posts = [];
    let error = '';
    if (query !== '') {
      try {
        if (tab === 'top' || tab === 'people') {
          users = await searchUsers(env, query, tab === 'top' ? 3 : 20, session.user ? Number(session.user.id) : null);
        }
        if (tab !== 'people') {
          const page = await searchPostPage(env, {
            query,
            limit: tab === 'top' ? 20 : 30,
            viewerId: session.user ? Number(session.user.id) : null,
            mediaOnly: tab === 'media',
          });
          posts = page.posts;
        }
      } catch (err) {
        console.error('search failed', err);
        error = 'Could not search right now. Please try again shortly.';
      }
    }
    let trends = [];
    try {
      trends = await getTrends(env, { limit: 20, viewerId: session.user ? Number(session.user.id) : null });
    } catch (err) {
      console.error('trends failed', err);
    }
    return new Response(searchPage(session.user, token, { query, tab, users, posts, error, trends }), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/home') {
    if (!session.user) return redirect('/login.php');
    let page = { posts: [], hasMore: false, cursor: '' };
    let feedError = '';
    try {
      page = await fetchPostPage(env, { viewerId: Number(session.user.id) });
    } catch (err) {
      console.error('feed failed', err);
      feedError = 'Could not load the feed. Please try again shortly.';
    }
    let trends = [];
    try {
      trends = await getTrends(env, { limit: 10, viewerId: Number(session.user.id) });
    } catch (err) {
      console.error('trends failed', err);
    }
    let quotePost = null;
    const quoteId = Number(url.searchParams.get('quote') || 0);
    if (quoteId > 0) {
      try {
        quotePost = await fetchPostForQuote(env, quoteId, Number(session.user.id));
      } catch (err) {
        console.error('quote post failed', err);
      }
    }
    return new Response(homePage(session.user, token, page, feedError, trends, quotePost), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/terminated' || path === '/terminated.php') {
    const blocked = session.terminatedUser;
    // A restored account has a normal session now, so open the feed instead.
    if (!blocked) return redirect(session.user ? '/home' : '/login.php');
    const account = await env.DB.prepare(
      'SELECT id, username, display_name, status, status_reason FROM users WHERE id = ?'
    )
      .bind(blocked.id)
      .first();
    if (!account) {
      await destroySession(env, session);
      return redirect('/login.php');
    }
    if (account.status === 'active') return redirect('/home');
    if (account.status !== 'terminated') {
      await destroySession(env, session);
      return redirect('/login.php');
    }
    let message = '';
    let error = '';
    let httpStatus = 200;
    if (isPost) {
      const form = await request.formData();
      const appealText = String(form.get('appeal') || '').trim();
      if (!csrfValid(request, session, form)) {
        error = 'Your session expired. Reload the page and try again.';
        httpStatus = 419;
      } else if (appealText === '') {
        error = 'Write your appeal before you send it.';
        httpStatus = 400;
      } else if (appealText.length > 1000) {
        error = 'Keep your appeal under 1000 characters.';
        httpStatus = 400;
      } else {
        const last = await env.DB.prepare(
          'SELECT id, status, resolved_at FROM appeals WHERE user_id = ? ORDER BY id DESC LIMIT 1'
        )
          .bind(account.id)
          .first();
        if (last && last.status === 'open') {
          error = 'You already have an open appeal. Wait for an admin to review it.';
          httpStatus = 400;
        } else if (
          last &&
          last.status === 'denied' &&
          last.resolved_at &&
          Date.now() - Date.parse(last.resolved_at) < 24 * 3600 * 1000
        ) {
          error = 'You can send a new appeal 24 hours after the last decision.';
          httpStatus = 400;
        } else {
          await env.DB.prepare('INSERT INTO appeals (user_id, message, status, created_at) VALUES (?, ?, ?, ?)')
            .bind(account.id, appealText, 'open', nowIso())
            .run();
          message = 'Your appeal was sent. An admin will review it.';
        }
      }
    }
    const { results } = await env.DB.prepare(
      'SELECT id, message, status, created_at, resolved_at FROM appeals WHERE user_id = ? ORDER BY id DESC LIMIT 5'
    )
      .bind(account.id)
      .all();
    const appeals = results || [];
    const openAppeal = appeals.find((row) => row.status === 'open') || null;
    const lastAppeal = appeals[0] || null;
    const coolingDown = Boolean(
      lastAppeal &&
        lastAppeal.status === 'denied' &&
        lastAppeal.resolved_at &&
        Date.now() - Date.parse(lastAppeal.resolved_at) < 24 * 3600 * 1000
    );
    return new Response(
      terminatedPage(account, token, {
        message,
        error,
        lastAppeal,
        openAppeal,
        canAppeal: !openAppeal && !coolingDown,
      }),
      {
        status: httpStatus,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  if (path === '/post.php' || path === '/post') {
    const rawId = String(url.searchParams.get('id') || '').trim();
    const postId = /^\d+$/.test(rawId) ? Number(rawId) : 0;
    const viewerId = session.user ? Number(session.user.id) : null;
    const post = postId > 0 ? await fetchPostById(env, postId, viewerId) : null;
    if (!post) {
      return new Response(postNotFoundPage(session.user, token), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    const comments = await fetchPostComments(env, post.id, session.user);
    let trends = [];
    try {
      trends = await getTrends(env, { limit: 10, viewerId });
    } catch (err) {
      console.error('trends failed', err);
    }
    return new Response(postPage(session.user, token, post, comments, trends), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/followers' || path === '/followers.php' || path === '/following' || path === '/following.php') {
    const kind = path.startsWith('/followers') ? 'followers' : 'following';
    const username = String(url.searchParams.get('u') || '').trim();
    if (username === '') return redirect('/');
    const profile = await env.DB.prepare(
      'SELECT id, username, display_name, avatar_path, verified, role, status FROM users WHERE username = ?'
    )
      .bind(username)
      .first();
    if (!profile || profile.status === 'terminated') {
      return new Response(notFoundPage(session.user, token), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    const viewerId = session.user ? Number(session.user.id) : null;
    const users =
      kind === 'followers'
        ? await listFollowers(env, Number(profile.id), 100, viewerId)
        : await listFollowing(env, Number(profile.id), 100, viewerId);
    return new Response(followListPage(session.user, token, profile, kind, users), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/profile.php') {
    const username = String(url.searchParams.get('u') || '').trim();
    if (username === '') return redirect('/');
    const profile = await env.DB.prepare(
      'SELECT id, username, email, display_name, bio, avatar_path, banner_path, verified, role, status, theme, created_at FROM users WHERE username = ?'
    )
      .bind(username)
      .first();
    if (!profile || profile.status === 'terminated') {
      return new Response(notFoundPage(session.user, token), {
        status: 404,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    const page = await fetchPostPage(env, {
      userId: Number(profile.id),
      viewerId: session.user ? Number(session.user.id) : null,
    });
    let trends = [];
    try {
      trends = await getTrends(env, { limit: 10, viewerId: session.user ? Number(session.user.id) : null });
    } catch (err) {
      console.error('trends failed', err);
    }
    const viewerId = session.user ? Number(session.user.id) : null;
    const followInfo = await followState(env, viewerId, Number(profile.id));
    const follow = {
      followers: followInfo.followers,
      following: followInfo.following,
      isFollowing: followInfo.is_following,
    };
    const relation = await relationState(env, viewerId, Number(profile.id));
    return new Response(profilePage(session.user, token, profile, page, trends, follow, relation), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/login.php') {
    if (isPost) {
      const form = await request.formData();
      if (!csrfValid(request, session, form)) {
        return new Response(
          loginPage(session.user, token, { error: 'Your session expired. Reload the page and try again.', freebuff: freebuffOn }),
          { status: 419, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      const email = String(form.get('email') || '').trim();
      const password = String(form.get('password') || '');
      if (email === '' || password === '') {
        return new Response(loginPage(session.user, token, { error: 'Email and password are required.', email, freebuff: freebuffOn }), {
          status: 400,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      // The email is matched without letter case, and the username works too.
      const row = await env.DB.prepare(
        'SELECT id, password_hash, status FROM users WHERE lower(email) = lower(?) OR lower(username) = lower(?)'
      )
        .bind(email, email)
        .first();
      // Too many wrong passwords from this address or for this account are blocked here.
      const limited = await loginBlock(env, request, row ? Number(row.id) : 0);
      if (limited) {
        return new Response(
          loginPage(session.user, token, { error: limited.error, email, freebuff: freebuffOn }),
          {
            status: 429,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'Retry-After': String(limited.retryAfter),
            },
          }
        );
      }
      if (!row || !(await verifyPassword(password, row.password_hash))) {
        await addLoginFailure(env, request, row ? Number(row.id) : 0);
        return new Response(loginPage(session.user, token, { error: 'Invalid email, username or password.', email, freebuff: freebuffOn }), {
          status: 401,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      if (row.status === 'terminated') {
        // The terminated screen needs a session to show the reason and take an appeal.
        await clearLoginFailures(env, Number(row.id));
        await startSession(env, url, session, Number(row.id));
        return redirect('/terminated');
      }
      if (row.status && row.status !== 'active') {
        return new Response(loginPage(session.user, token, { error: 'This account is suspended.', email, freebuff: freebuffOn }), {
          status: 403,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      await clearLoginFailures(env, Number(row.id));
      await startSession(env, url, session, Number(row.id));
      return redirect('/home');
    }
    return new Response(loginPage(session.user, token, { freebuff: freebuffOn }), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/register.php') {
    const signupClosed = await isSignupClosed(env);
    if (isPost) {
      const form = await request.formData();
      if (!csrfValid(request, session, form)) {
        return new Response(
          registerPage(session.user, token, { error: 'Your session expired. Reload the page and try again.', freebuff: freebuffOn, closed: signupClosed }),
          { status: 419, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      if (signupClosed) {
        return new Response(
          registerPage(session.user, token, { closed: true, freebuff: freebuffOn }),
          { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
      const username = String(form.get('username') || '').trim().toLowerCase();
      const email = String(form.get('email') || '').trim();
      const password = String(form.get('password') || '');
      const displayName = String(form.get('display_name') || '').trim();
      const values = { username, displayName, email };
      let error = '';
      if (!/^[a-z0-9_]{3,32}$/.test(username)) {
        error = 'Username must be 3–32 characters: letters, numbers, underscore.';
      } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        error = 'Enter a valid email address.';
      } else if (password.length < 8) {
        error = 'Password must be at least 8 characters.';
      }
      if (error) {
        return new Response(registerPage(session.user, token, { error, ...values, freebuff: freebuffOn }), {
          status: 400,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      // One address can make only a few new accounts in an hour.
      const limited = await registerBlock(env, request);
      if (limited) {
        return new Response(
          registerPage(session.user, token, { error: limited.error, ...values, freebuff: freebuffOn }),
          {
            status: 429,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
              'Retry-After': String(limited.retryAfter),
            },
          }
        );
      }
      const created = nowIso();
      try {
        const row = await env.DB.prepare(
          `INSERT INTO users (username, email, password_hash, display_name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`
        )
          .bind(username, email, await hashPassword(password), displayName !== '' ? displayName : username, created, created)
          .first();
        await addRegistration(env, request);
        await startSession(env, url, session, Number(row.id));
        return redirect('/home');
      } catch (err) {
        const taken = /UNIQUE|constraint/i.test(String(err && err.message));
        return new Response(
          registerPage(session.user, token, {
            error: taken ? 'Username or email is already taken.' : 'Could not create account. Please try again.',
            ...values,
            freebuff: freebuffOn,
          }),
          { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
        );
      }
    }
    return new Response(registerPage(session.user, token, { freebuff: freebuffOn, closed: signupClosed }), {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (path === '/logout.php') {
    await destroySession(env, session);
    return redirect('/');
  }

  if (path === '/settings.php') {
    if (!session.user) return redirect('/login.php');
    let message = '';
    let error = '';
    let newToken = '';
    if (isPost) {
      const form = await request.formData();
      if (!csrfValid(request, session, form)) {
        error = 'Your session expired. Reload the page and try again.';
      } else if (String(form.get('action') || '') === 'create_token') {
        const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ?')
          .bind(session.user.id)
          .first();
        if (Number(count.n) >= 10) {
          error = 'You can keep 10 tokens. Revoke one first.';
        } else {
          const name = String(form.get('name') || '').trim().slice(0, 60) || 'Token';
          newToken = 'aa_' + randomHex(20);
          await env.DB.prepare(
            'INSERT INTO api_tokens (user_id, name, token_hash, created_at) VALUES (?, ?, ?, ?)'
          )
            .bind(session.user.id, name, await hashToken(newToken), nowIso())
            .run();
          message = 'Token created. Copy it now; the site will not show it again.';
        }
      } else if (String(form.get('action') || '') === 'revoke_token') {
        const tokenId = Number(form.get('token_id') || 0);
        await env.DB.prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?')
          .bind(tokenId, session.user.id)
          .run();
        message = 'Token revoked.';
      } else {
        const displayName = String(form.get('display_name') || '').trim();
        const bio = String(form.get('bio') || '').trim();
        let theme = String(form.get('theme') || 'system');
        if (!['light', 'dark', 'system'].includes(theme)) theme = 'system';
        let avatarPath = session.user.avatar_path || '';
        let bannerPath = session.user.banner_path || '';
        const file = form.get('avatar');
        if (file instanceof File && file.size > 0) {
          try {
            avatarPath = await saveUpload(env, file, 'avatars');
          } catch (err) {
            error = err.message;
          }
        }
        const bannerFile = form.get('banner');
        const removeBanner = String(form.get('remove_banner') || '') === '1';
        if (!error && bannerFile instanceof File && bannerFile.size > 0) {
          try {
            bannerPath = await saveUpload(env, bannerFile, 'banners');
          } catch (err) {
            error = err.message;
          }
        } else if (removeBanner) {
          bannerPath = '';
        }
        if (!error) {
          await env.DB.prepare(
            'UPDATE users SET display_name = ?, bio = ?, avatar_path = ?, banner_path = ?, theme = ?, updated_at = ? WHERE id = ?'
          )
            .bind(
              displayName !== '' ? displayName : session.user.username,
              bio,
              avatarPath,
              bannerPath,
              theme,
              nowIso(),
              session.user.id
            )
            .run();
          session.user = await currentUserRow(env, session.user.id);
          message = 'Profile updated.';
        }
      }
    }
    const freebuffLinked = freebuffOn ? Boolean(await subForUser(env, session.user.id)) : false;
    const { results: tokenRows } = await env.DB.prepare(
      'SELECT id, name, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY id DESC'
    )
      .bind(session.user.id)
      .all();
    const tokens = (tokenRows || []).map((row) => ({
      id: Number(row.id),
      name: row.name,
      created_at: row.created_at,
      last_used_at: row.last_used_at,
    }));
    const blocked = await listBlocked(env, session.user.id);
    const muted = await listMuted(env, session.user.id);
    return new Response(
      settingsPage(session.user, token, {
        message,
        error,
        freebuff: freebuffOn,
        freebuffLinked,
        tokens,
        newToken,
        blocked,
        muted,
      }),
      {
        status: error ? 400 : 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }

  if (path === '/admin.php') {
    if (!session.user) return redirect('/login.php');
    if (!isModerator(session.user)) {
      return new Response('Forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
    const isAdminUser = isAdmin(session.user);
    let message = '';
    let error = '';
    let cardDraft = null;
    let status = 200;
    if (isPost) {
      const form = await request.formData();
      if (!csrfValid(request, session, form)) {
        error = 'Your session expired. Reload the page and try again.';
      } else {
        const action = String(form.get('action') || '');
        if (!isAdminUser && !['delete_post', 'delete_comment', 'dismiss_report', 'close_signup', 'open_signup'].includes(action)) {
          error = 'Only admins can do that.';
          status = 403;
        } else if (action === 'close_signup' || action === 'open_signup') {
          const closed = action === 'close_signup';
          await setSetting(env, 'signup_closed', closed ? '1' : '0', session.user.id);
          message = closed ? 'Signups closed.' : 'Signups opened.';
        } else if (action === 'add_card') {
          const parsed = cleanCardInput(form);
          if (parsed.error) {
            error = parsed.error;
            cardDraft = { id: 0, ...rawCard(form) };
          } else {
            const created = nowIso();
            await env.DB.prepare(
              'INSERT INTO cards (icon, title, body, sort_order, visible, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
            )
              .bind(
                parsed.card.icon,
                parsed.card.title,
                parsed.card.body,
                parsed.card.sort_order,
                parsed.card.visible ? 1 : 0,
                created,
                created
              )
              .run();
            message = 'Card added.';
          }
        } else if (action === 'save_card') {
          const cardId = Number(form.get('card_id') || 0);
          const existing = await env.DB.prepare('SELECT id FROM cards WHERE id = ?').bind(cardId).first();
          const parsed = cleanCardInput(form);
          if (!cardId || !existing) {
            error = 'Card not found.';
          } else if (parsed.error) {
            error = parsed.error;
            cardDraft = { id: cardId, ...rawCard(form) };
          } else {
            await env.DB.prepare(
              'UPDATE cards SET icon = ?, title = ?, body = ?, sort_order = ?, visible = ?, updated_at = ? WHERE id = ?'
            )
              .bind(
                parsed.card.icon,
                parsed.card.title,
                parsed.card.body,
                parsed.card.sort_order,
                parsed.card.visible ? 1 : 0,
                nowIso(),
                cardId
              )
              .run();
            message = 'Card saved.';
          }
        } else if (action === 'delete_card') {
          const cardId = Number(form.get('card_id') || 0);
          if (cardId > 0) {
            await env.DB.prepare('DELETE FROM cards WHERE id = ?').bind(cardId).run();
            message = 'Card deleted.';
          }
        } else if (action === 'set_role') {
          const targetId = Number(form.get('user_id') || 0);
          const role = String(form.get('role') || 'user');
          if (!['user', 'moderator', 'admin'].includes(role)) {
            error = 'Invalid role.';
          } else if (targetId === Number(session.user.id) && role !== 'admin') {
            error = 'You cannot remove your own admin role.';
          } else {
            await env.DB.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?')
              .bind(role, nowIso(), targetId)
              .run();
            message = 'Role updated.';
          }
        } else if (action === 'set_verified') {
          const targetId = Number(form.get('user_id') || 0);
          const verified = String(form.get('verified') || '') === '1' ? 1 : 0;
          const target = await env.DB.prepare('SELECT id, status FROM users WHERE id = ?').bind(targetId).first();
          if (!target) {
            error = 'User not found.';
          } else if (target.status === 'terminated') {
            error = 'A terminated account cannot be verified.';
          } else {
            await env.DB.prepare('UPDATE users SET verified = ?, updated_at = ? WHERE id = ?')
              .bind(verified, nowIso(), targetId)
              .run();
            message = verified ? 'User verified.' : 'Verification removed.';
          }
        } else if (action === 'delete_post') {
          const postId = Number(form.get('post_id') || 0);
          if (postId > 0) {
            await deletePostTree(env, postId, session.user.id);
            message = 'Post deleted.';
          }
        } else if (action === 'delete_comment') {
          const commentId = Number(form.get('comment_id') || 0);
          if (commentId > 0) {
            await env.DB.prepare(
              "UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ? WHERE status = 'open' AND comment_id = ?"
            )
              .bind(session.user.id, nowIso(), commentId)
              .run();
            await removeCommentNotification(env, commentId);
            await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(commentId).run();
            message = 'Comment deleted.';
          }
        } else if (action === 'dismiss_report') {
          const reportId = Number(form.get('report_id') || 0);
          if (reportId > 0) {
            await env.DB.prepare(
              "UPDATE reports SET status = 'dismissed', resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'"
            )
              .bind(session.user.id, nowIso(), reportId)
              .run();
            message = 'Report dismissed.';
          }
        } else if (action === 'suspend_user') {
          const targetId = Number(form.get('user_id') || 0);
          if (targetId === Number(session.user.id)) {
            error = 'You cannot suspend your own account.';
          } else {
            const target = await env.DB.prepare('SELECT id, status FROM users WHERE id = ?').bind(targetId).first();
            if (!target) {
              error = 'User not found.';
            } else if (target.status === 'terminated') {
              error = 'A terminated account cannot be suspended.';
            } else {
              await env.DB.prepare("UPDATE users SET status = 'suspended', updated_at = ? WHERE id = ?")
                .bind(nowIso(), targetId)
                .run();
              // End every session now, so the user is signed out at once.
              await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
              message = 'User suspended.';
            }
          }
        } else if (action === 'activate_user') {
          const targetId = Number(form.get('user_id') || 0);
          const target = await env.DB.prepare('SELECT id, status FROM users WHERE id = ?').bind(targetId).first();
          if (!target) {
            error = 'User not found.';
          } else if (target.status === 'terminated') {
            error = 'A terminated account cannot be restored.';
          } else {
            await env.DB.prepare("UPDATE users SET status = 'active', updated_at = ? WHERE id = ?")
              .bind(nowIso(), targetId)
              .run();
            message = 'User restored.';
          }
        } else if (action === 'accept_appeal' || action === 'deny_appeal') {
          const appealId = Number(form.get('appeal_id') || 0);
          const appeal = await env.DB.prepare(
            `SELECT a.id, a.user_id, a.status, u.status AS user_status
             FROM appeals a JOIN users u ON u.id = a.user_id WHERE a.id = ?`
          )
            .bind(appealId)
            .first();
          if (!appeal || appeal.status !== 'open') {
            error = 'Appeal not found.';
          } else if (action === 'accept_appeal' && appeal.user_status !== 'terminated') {
            error = 'That account is not terminated.';
          } else {
            const now = nowIso();
            const accepted = action === 'accept_appeal';
            await env.DB.prepare(
              "UPDATE appeals SET status = ?, resolved_by = ?, resolved_at = ? WHERE id = ? AND status = 'open'"
            )
              .bind(accepted ? 'accepted' : 'denied', session.user.id, now, appealId)
              .run();
            if (accepted) {
              await env.DB.prepare(
                "UPDATE users SET status = 'active', status_reason = '', updated_at = ? WHERE id = ?"
              )
                .bind(now, appeal.user_id)
                .run();
              message = 'Appeal accepted. Account restored.';
            } else {
              message = 'Appeal denied.';
            }
          }
        } else if (action === 'terminate_user') {
          const targetId = Number(form.get('user_id') || 0);
          const reason = String(form.get('reason') || '').trim().slice(0, 300);
          if (targetId === Number(session.user.id)) {
            error = 'You cannot terminate your own account.';
          } else {
            const target = await env.DB.prepare('SELECT id, status FROM users WHERE id = ?').bind(targetId).first();
            if (!target) {
              error = 'User not found.';
            } else if (target.status === 'terminated') {
              error = 'This account is already terminated.';
            } else if (reason === '') {
              error = 'Enter a reason for the termination.';
            } else {
              const now = nowIso();
              // Close reports on the content that is about to go.
              await env.DB.prepare(
                `UPDATE reports SET status = 'closed', resolved_by = ?, resolved_at = ?
                 WHERE status = 'open' AND (
                   post_id IN (SELECT id FROM posts WHERE user_id = ?)
                   OR comment_id IN (SELECT id FROM comments WHERE user_id = ?)
                   OR comment_id IN (SELECT c.id FROM comments c JOIN posts p ON p.id = c.post_id WHERE p.user_id = ?)
                 )`
              )
                .bind(session.user.id, now, targetId, targetId, targetId)
                .run();
              await env.DB.prepare(
                'DELETE FROM notifications WHERE user_id = ? OR actor_id = ? OR post_id IN (SELECT id FROM posts WHERE user_id = ?)'
              )
                .bind(targetId, targetId, targetId)
                .run();
              await env.DB.prepare('DELETE FROM comments WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare(
                'DELETE FROM comments WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)'
              )
                .bind(targetId)
                .run();
              await env.DB.prepare('DELETE FROM likes WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare('DELETE FROM likes WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)')
                .bind(targetId)
                .run();
              await env.DB.prepare(
                'DELETE FROM posts WHERE repost_of_id IN (SELECT id FROM posts WHERE user_id = ?)'
              )
                .bind(targetId)
                .run();
              await env.DB.prepare(
                'UPDATE posts SET quote_post_id = NULL WHERE quote_post_id IN (SELECT id FROM posts WHERE user_id = ?)'
              )
                .bind(targetId)
                .run();
              await env.DB.prepare('DELETE FROM posts WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare('DELETE FROM api_tokens WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare('DELETE FROM freebuff_links WHERE user_id = ?').bind(targetId).run();
              await env.DB.prepare('DELETE FROM follows WHERE follower_id = ? OR following_id = ?')
                .bind(targetId, targetId)
                .run();
              await env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?')
                .bind(targetId, targetId)
                .run();
              await env.DB.prepare('DELETE FROM mutes WHERE muter_id = ? OR muted_id = ?')
                .bind(targetId, targetId)
                .run();
              await env.DB.prepare("UPDATE users SET status = 'terminated', status_reason = ?, updated_at = ? WHERE id = ?")
                .bind(reason, now, targetId)
                .run();
              message = 'User terminated.';
            }
          }
        }
      }
    }
    let users = { results: [] };
    let appeals = { results: [] };
    let recentPosts = { results: [] };
    let cards = [];
    if (isAdminUser) {
      users = await env.DB.prepare(
        'SELECT id, username, display_name, email, role, verified, status, status_reason, created_at FROM users ORDER BY created_at ASC'
      ).all();
      appeals = await env.DB.prepare(
        `SELECT a.id, a.message, a.created_at, a.user_id, u.username, u.status_reason
         FROM appeals a JOIN users u ON u.id = a.user_id
         WHERE a.status = 'open'
         ORDER BY a.created_at DESC, a.id DESC LIMIT 50`
      ).all();
      recentPosts = await env.DB.prepare(
        `SELECT p.id, p.content, p.created_at, u.username
         FROM posts p JOIN users u ON u.id = p.user_id
         ORDER BY p.created_at DESC, p.id DESC LIMIT 20`
      ).all();
      try {
        cards = await listCards(env);
      } catch (err) {
        console.error('cards failed', err);
      }
    }
    const reports = await env.DB.prepare(
      `SELECT r.id, r.reason, r.created_at, r.post_id, r.comment_id,
              ru.username AS reporter,
              COALESCE(p.content, c.content, '') AS content,
              COALESCE(pu.username, cu.username, '') AS author
       FROM reports r
       JOIN users ru ON ru.id = r.reporter_id
       LEFT JOIN posts p ON p.id = r.post_id
       LEFT JOIN users pu ON pu.id = p.user_id
       LEFT JOIN comments c ON c.id = r.comment_id
       LEFT JOIN users cu ON cu.id = c.user_id
       WHERE r.status = 'open' AND (p.id IS NOT NULL OR c.id IS NOT NULL)
       ORDER BY r.created_at DESC, r.id DESC LIMIT 50`
    ).all();
    const signupRow = await env.DB.prepare(
      "SELECT s.value, s.updated_at, u.username FROM settings s LEFT JOIN users u ON u.id = s.updated_by WHERE s.key = 'signup_closed'"
    ).first();
    return new Response(
      adminPage(session.user, token, {
        isAdmin: isAdminUser,
        users: users.results || [],
        appeals: appeals.results || [],
        reports: reports.results || [],
        recentPosts: recentPosts.results || [],
        cards,
        cardDraft,
        signupClosed: Boolean(signupRow && signupRow.value === '1'),
        signupBy: signupRow && signupRow.username ? signupRow.username : '',
        signupAt: signupRow ? signupRow.updated_at : '',
        message,
        error,
      }),
      { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  if (path === '/setup.php') {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    return new Response(
      `The tables are created automatically. Users in the database: ${Number(row.n)}.\n` +
        'To make yourself an admin, run: UPDATE users SET role = \'admin\' WHERE username = \'your-name\'; in the D1 console.\n',
      { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } }
    );
  }

  return new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

async function handle(request, env, url) {
  if (url.pathname === '/sw.js' || url.pathname.startsWith('/assets/')) {
    const asset = servedAsset(url.pathname);
    if (asset) return asset;
    return new Response('Not found', { status: 404 });
  }

  if (url.pathname.startsWith('/uploads/')) {
    return serveUpload(env, url.pathname);
  }

  const session = await loadSession(request, env, url);

  if (url.pathname === '/api/v1' || url.pathname.startsWith('/api/v1/')) {
    return withCookie(session, await handleApiV1(request, env, url));
  }

  if (url.pathname.startsWith('/api/')) {
    return withCookie(session, await handleApi(request, env, url, session));
  }

  return withCookie(session, await handlePage(request, env, url, session));
}

async function handleRequest(request, env) {
  const url = new URL(request.url);
  try {
    await ensureSchema(env);
    return await handle(request, env, url);
  } catch (err) {
    console.error('request failed', url.pathname, err && err.stack ? err.stack : err);
    return new Response('Something went wrong. Please try again shortly.', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

// Freebuff serves /auth/freebuff/* and keeps its session fresh. Without its
// config, as in local development, the app runs without it.
const wrapped = new Map();

function withFreebuff(request, env) {
  const auth = freebuffAuth(env, request);
  if (!auth) return handleRequest(request, env);
  let fetchHandler = wrapped.get(auth);
  if (!fetchHandler) {
    fetchHandler = auth.wrap(handleRequest);
    wrapped.set(auth, fetchHandler);
  }
  return fetchHandler(request, env);
}

export default {
  fetch(request, env) {
    return withFreebuff(request, env);
  },
};
