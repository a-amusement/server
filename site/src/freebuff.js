// Sign in with Freebuff. The client ID and origin are public config that the
// deployment sets (FREEBUFF_CLIENT_ID, FREEBUFF_ISSUER, APP_ORIGIN).
import { createFreebuffAuth } from '@freebuff/auth';

// Custom domains that serve this site. A visitor's address only picks one of
// these; it never adds a new origin.
const CUSTOM_ORIGINS = ['https://app.a-amu.uk'];

const instances = new Map();

/**
 * The address to sign in from: the visitor's own address when it is a known
 * one, otherwise the site's main address.
 */
export function siteOrigin(env, request) {
  const appOrigin = String((env && env.APP_ORIGIN) || '');
  let host = '';
  try {
    host = new URL(request.url).hostname;
  } catch (err) {
    host = '';
  }
  if (host) {
    for (const origin of [appOrigin, ...CUSTOM_ORIGINS]) {
      if (!origin) continue;
      try {
        if (new URL(origin).hostname === host) return origin;
      } catch (err) {
        // A bad setting is skipped.
      }
    }
  }
  return appOrigin;
}

/** The auth instance for this deployment and address, or null when not set up. */
export function freebuffAuth(env, request) {
  const clientId = String((env && env.FREEBUFF_CLIENT_ID) || '');
  const baseUrl = request ? siteOrigin(env, request) : String((env && env.APP_ORIGIN) || '');
  if (!clientId || !baseUrl) return null;
  const key = `${clientId}|${baseUrl}|${(env && env.FREEBUFF_ISSUER) || ''}`;
  if (instances.has(key)) return instances.get(key);
  let auth = null;
  try {
    auth = createFreebuffAuth({
      clientId,
      issuer: env.FREEBUFF_ISSUER,
      baseUrl,
      // Local development serves plain http; a deploy always uses https.
      allowInsecureLocalhost: baseUrl.startsWith('http://'),
    });
  } catch (err) {
    // A bad setting must not break the rest of the site.
    console.error('Freebuff sign in is off:', err && err.message ? err.message : err);
  }
  instances.set(key, auth);
  return auth;
}

export function signInUrl(returnTo = '/auth/link.php') {
  return '/auth/freebuff/signin?returnTo=' + encodeURIComponent(returnTo);
}

/** The a-amusement account id for a Freebuff user, or null. */
export async function userIdForSub(env, sub) {
  const row = await env.DB.prepare('SELECT user_id FROM freebuff_links WHERE sub = ?').bind(sub).first();
  return row ? Number(row.user_id) : null;
}

/** The Freebuff user id of an a-amusement account, or null. */
export async function subForUser(env, userId) {
  const row = await env.DB.prepare('SELECT sub FROM freebuff_links WHERE user_id = ?')
    .bind(Number(userId))
    .first();
  return row ? String(row.sub) : null;
}

/** Joins one Freebuff account to one a-amusement account. One link each. */
export async function linkAccount(env, sub, userId) {
  await env.DB.prepare('INSERT INTO freebuff_links (sub, user_id, linked_at) VALUES (?, ?, ?)')
    .bind(sub, Number(userId), new Date().toISOString())
    .run();
}

export async function unlinkUser(env, userId) {
  await env.DB.prepare('DELETE FROM freebuff_links WHERE user_id = ?').bind(Number(userId)).run();
}

export async function unlinkSub(env, sub) {
  await env.DB.prepare('DELETE FROM freebuff_links WHERE sub = ?').bind(sub).run();
}
