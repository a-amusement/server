// Accounts and sessions. Passwords use PBKDF2-SHA256 through Web Crypto.
// Old accounts from the PHP app use bcrypt, which this file also checks.

import bcrypt from 'bcryptjs';

import { parseCookies, randomHex, nowIso } from './util.js';

export const SESSION_COOKIE = 'aa_sid';
const SESSION_DAYS = 30;
// Workers rejects PBKDF2 iteration counts above 100000.
const PBKDF2_ITERATIONS = 100000;

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return new Uint8Array(bits);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function verifyPassword(password, stored) {
  if (!stored) return false;
  if (stored.startsWith('pbkdf2$')) {
    const [, iterText, saltText, hashText] = stored.split('$');
    const iterations = Number(iterText);
    if (!iterations || !saltText || !hashText) return false;
    const hash = await pbkdf2(password, fromBase64(saltText), iterations);
    const known = fromBase64(hashText);
    if (known.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < known.length; i++) diff |= known[i] ^ hash[i];
    return diff === 0;
  }
  // Hashes made by the PHP app: $2y$, $2b$ or $2a$ bcrypt. $2y$ and $2b$ are
  // the same algorithm, so the tag is changed for the check.
  if (/^\$2[aby]\$/.test(stored)) {
    try {
      return await bcrypt.compare(password, stored.replace(/^\$2y\$/, '$2b$'));
    } catch {
      return false;
    }
  }
  return false;
}

/** A hash that no password can match, for accounts that only sign in with Freebuff. */
export function noPasswordHash() {
  return 'freebuff$' + randomHex(24);
}

function cookieHeader(url, value, maxAge) {
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax'];
  if (maxAge === 0) {
    parts.push('Max-Age=0');
  } else {
    parts.push(`Max-Age=${maxAge}`);
  }
  if (url.protocol === 'https:') parts.push('Secure');
  return parts.join('; ');
}

/** Reads the session cookie and its user, if any. */
export async function loadSession(request, env, url) {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const sid = cookies[SESSION_COOKIE] || '';
  const session = { id: '', csrf: '', user: null, terminatedUser: null, setCookie: null };

  if (sid) {
    const row = await env.DB.prepare('SELECT id, user_id, csrf, expires_at FROM sessions WHERE id = ?')
      .bind(sid)
      .first();
    if (row && row.expires_at > nowIso()) {
      session.id = row.id;
      session.csrf = row.csrf;
      if (row.user_id) {
        const user = await env.DB.prepare(
          'SELECT id, username, email, display_name, bio, avatar_path, banner_path, verified, role, status, status_reason, theme, created_at FROM users WHERE id = ?'
        )
          .bind(row.user_id)
          .first();
        if (user && user.status === 'terminated') {
          // Keep this session only for the terminated screen and its appeal form.
          session.terminatedUser = user;
        } else if (user && user.status && user.status !== 'active') {
          // Suspended accounts are signed out at once.
          await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
          session.id = '';
          session.csrf = '';
        } else {
          session.user = user || null;
        }
      }
    } else if (row) {
      await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run();
    }
  }

  session.setCookieFor = (id) => cookieHeader(url, id, SESSION_DAYS * 86400);
  session.clearCookie = () => cookieHeader(url, '', 0);
  return session;
}

/** Starts a fresh session for a user, or a guest session when userId is null. */
export async function startSession(env, url, session, userId = null) {
  if (session.id) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(session.id).run();
  }
  const id = randomHex(24);
  const csrf = randomHex(32);
  const created = nowIso();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString();
  await env.DB.prepare(
    'INSERT INTO sessions (id, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  )
    .bind(id, userId, csrf, created, expires)
    .run();
  session.id = id;
  session.csrf = csrf;
  session.setCookie = session.setCookieFor(id);
  return session;
}

export async function destroySession(env, session) {
  if (session.id) {
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(session.id).run();
  }
  session.id = '';
  session.csrf = '';
  session.user = null;
  session.terminatedUser = null;
  session.setCookie = session.clearCookie();
}

/** Gives every page a CSRF token, like the PHP app does for guests too. */
export async function csrfToken(env, url, session) {
  if (session.csrf) return session.csrf;
  await startSession(env, url, session, null);
  return session.csrf;
}

export function csrfField(token) {
  return `<input type="hidden" name="_csrf" value="${token}">`;
}

export function csrfValid(request, session, form) {
  const sent = (form && form.get('_csrf')) || request.headers.get('X-CSRF-Token') || '';
  const known = session.csrf || '';
  return Boolean(known) && typeof sent === 'string' && sent === known;
}

export function isAdmin(user) {
  return Boolean(user && user.role === 'admin');
}

export function isModerator(user) {
  return Boolean(user && (user.role === 'admin' || user.role === 'moderator'));
}
