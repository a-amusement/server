// Small key/value settings for the whole site, such as the signup switch.

export const SIGNUP_CLOSED = 'signup_closed';

export async function getSetting(env, key) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? String(row.value) : '';
}

export async function setSetting(env, key, value, userId = null) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at, updated_by)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`
  )
    .bind(key, String(value), new Date().toISOString(), userId)
    .run();
}

export async function isSignupClosed(env) {
  return (await getSetting(env, SIGNUP_CLOSED)) === '1';
}
