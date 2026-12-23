// Rate limits for the sign-in and sign-up forms. The counts live in api_rate,
// the same table as the public API limit.

const LOGIN_WINDOW_SECONDS = 15 * 60;
// Wrong passwords allowed for one account and for one address in 15 minutes.
const LOGIN_USER_LIMIT = 10;
const LOGIN_IP_LIMIT = 30;
const REGISTER_WINDOW_SECONDS = 60 * 60;
// New accounts allowed from one address in one hour.
const REGISTER_LIMIT = 10;

export function clientAddress(request) {
  const raw = String(request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For') || '');
  const first = raw.split(',')[0].trim();
  return first || 'unknown';
}

function windowStartFor(nowSec, windowSeconds) {
  return nowSec - (nowSec % windowSeconds);
}

/** The count for a key in the current window, or 0. */
export async function readCount(env, key, windowStart) {
  const row = await env.DB.prepare('SELECT count FROM api_rate WHERE key = ? AND window_start = ?')
    .bind(key, windowStart)
    .first();
  return row ? Number(row.count) : 0;
}

/** Add one to a key's count in this window and return the new count. */
export async function addCount(env, key, windowStart) {
  const row = await env.DB.prepare(
    `INSERT INTO api_rate (key, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN api_rate.window_start = excluded.window_start THEN api_rate.count + 1 ELSE 1 END,
       window_start = excluded.window_start
     RETURNING count`
  )
    .bind(key, windowStart)
    .first();
  return row ? Number(row.count) : 1;
}

export async function clearCount(env, key) {
  await env.DB.prepare('DELETE FROM api_rate WHERE key = ?').bind(key).run();
}

function waitText(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? '1 minute' : minutes + ' minutes';
}

function failureKeys(request, userId, windowStart) {
  const keys = [`login-fail:ip:${clientAddress(request)}`];
  if (userId) keys.push(`login-fail:user:${Number(userId)}`);
  return keys.map((key) => ({
    key,
    windowStart,
    limit: key.startsWith('login-fail:user:') ? LOGIN_USER_LIMIT : LOGIN_IP_LIMIT,
  }));
}

/**
 * Checks the sign-in failure limits for one address and one account.
 * Returns null when the try may go on, or { retryAfter, error } when blocked.
 */
export async function loginBlock(env, request, userId) {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = windowStartFor(nowSec, LOGIN_WINDOW_SECONDS);
  let wait = 0;
  try {
    for (const item of failureKeys(request, userId, windowStart)) {
      const count = await readCount(env, item.key, item.windowStart);
      if (count >= item.limit) {
        wait = Math.max(wait, item.windowStart + LOGIN_WINDOW_SECONDS - nowSec);
      }
    }
  } catch (err) {
    // If the counter cannot be read, the sign-in still works.
    console.error('login limit check failed', err && err.message ? err.message : err);
    return null;
  }
  if (!wait) return null;
  wait = Math.max(1, wait);
  return {
    retryAfter: wait,
    error: `Too many wrong sign-in tries. Try again in ${waitText(wait)}.`,
  };
}

/** Counts one wrong password for the address, and for the account when it exists. */
export async function addLoginFailure(env, request, userId) {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = windowStartFor(nowSec, LOGIN_WINDOW_SECONDS);
  for (const item of failureKeys(request, userId, windowStart)) {
    try {
      await addCount(env, item.key, item.windowStart);
    } catch (err) {
      console.error('login limit count failed', err && err.message ? err.message : err);
    }
  }
}

/** Clears the account's failure count after a good sign-in. */
export async function clearLoginFailures(env, userId) {
  if (!userId) return;
  try {
    await clearCount(env, `login-fail:user:${Number(userId)}`);
  } catch (err) {
    console.error('login limit clear failed', err && err.message ? err.message : err);
  }
}

/** Blocks new accounts after REGISTER_LIMIT sign-ups from one address in an hour. */
export async function registerBlock(env, request) {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = windowStartFor(nowSec, REGISTER_WINDOW_SECONDS);
  const key = `register:ip:${clientAddress(request)}`;
  try {
    const count = await readCount(env, key, windowStart);
    if (count < REGISTER_LIMIT) return null;
  } catch (err) {
    // If the counter cannot be read, the sign-up still works.
    console.error('register limit check failed', err && err.message ? err.message : err);
    return null;
  }
  const wait = Math.max(1, windowStart + REGISTER_WINDOW_SECONDS - nowSec);
  return {
    retryAfter: wait,
    error: `Too many new accounts from this address. Try again in ${waitText(wait)}.`,
  };
}

/** Counts one new account for the address. */
export async function addRegistration(env, request) {
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = windowStartFor(nowSec, REGISTER_WINDOW_SECONDS);
  try {
    await addCount(env, `register:ip:${clientAddress(request)}`, windowStart);
  } catch (err) {
    console.error('register limit count failed', err && err.message ? err.message : err);
  }
}
