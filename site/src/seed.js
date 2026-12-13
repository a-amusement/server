// One-time import of the old PostgreSQL data (my_webapp__13.sql) into D1.
// The rows are in seed.json, made by import/build-seed.mjs.
import seed from './seed.json';

const USER_COLUMNS = [
  'id',
  'username',
  'email',
  'password_hash',
  'display_name',
  'bio',
  'avatar_path',
  'role',
  'theme',
  'created_at',
  'updated_at',
];
const POST_COLUMNS = ['id', 'user_id', 'content', 'image_path', 'created_at', 'updated_at'];
const LIKE_COLUMNS = ['id', 'post_id', 'user_id', 'created_at'];

// D1 allows 100 bound values in one statement.
const MAX_VALUES = 90;

/** Removes rows that sit on an id the import needs, so no old row steals a post. */
async function clearIds(env, table, ids) {
  let removed = 0;
  for (let start = 0; start < ids.length; start += MAX_VALUES) {
    const part = ids.slice(start, start + MAX_VALUES);
    const result = await env.DB.prepare(
      `DELETE FROM ${table} WHERE id IN (${part.map(() => '?').join(', ')})`
    )
      .bind(...part)
      .run();
    removed += Number((result.meta && result.meta.changes) || 0);
  }
  return removed;
}

function chunks(env, table, columns, rows) {
  const perRun = Math.max(1, Math.floor(MAX_VALUES / columns.length));
  const out = [];
  for (let start = 0; start < rows.length; start += perRun) {
    const part = rows.slice(start, start + perRun);
    const values = part.map(() => '(' + columns.map(() => '?').join(', ') + ')').join(', ');
    out.push(
      env.DB.prepare(`INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES ${values}`).bind(
        ...part.flat()
      )
    );
  }
  return out;
}

/**
 * Imports the old database once. A row in "imports" remembers the work,
 * so a second request or a new deploy does nothing. Set SEED_IMPORT=off
 * to skip it, as the local test setup does.
 */
export async function ensureImport(env) {
  if (String((env && env.SEED_IMPORT) || '').toLowerCase() === 'off') return;

  const done = await env.DB.prepare('SELECT name FROM imports WHERE name = ?').bind(seed.marker).first();
  if (done) return;

  // The posts and likes of this database become the imported ones. Accounts stay,
  // except for the accounts whose ids the import needs.
  await env.DB.prepare('DELETE FROM likes').run();
  await env.DB.prepare('DELETE FROM comments').run();
  await env.DB.prepare('DELETE FROM posts').run();
  const removedUsers = await clearIds(
    env,
    'users',
    seed.users.map((row) => row[0])
  );
  if (removedUsers) console.log(`replaced ${removedUsers} accounts on the same ids`);

  await env.DB.batch([
    ...chunks(env, 'users', USER_COLUMNS, seed.users),
    ...chunks(env, 'posts', POST_COLUMNS, seed.posts),
    ...chunks(env, 'likes', LIKE_COLUMNS, seed.likes),
    env.DB.prepare('INSERT OR IGNORE INTO imports (name, imported_at) VALUES (?, ?)').bind(
      seed.marker,
      new Date().toISOString()
    ),
  ]);

  console.log(
    `imported ${seed.users.length} users, ${seed.posts.length} posts, ${seed.likes.length} likes`
  );
  // Give new rows ids above the imported ones.
  await env.DB.prepare(
    "UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM users) WHERE name = 'users'"
  ).run();
  await env.DB.prepare(
    "UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM posts) WHERE name = 'posts'"
  ).run();
  await env.DB.prepare(
    "UPDATE sqlite_sequence SET seq = (SELECT MAX(id) FROM likes) WHERE name = 'likes'"
  ).run();
}
