// Settings and admin pages, copied from settings.php and admin.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, nl2br, timeAgo, shorten } from '../util.js';
import { csrfField } from '../auth.js';

export function settingsPage(
  user,
  csrf,
  { message = '', error = '', freebuff = false, freebuffLinked = false, tokens = [], newToken = '' } = {}
) {
  const tokenRows = tokens.length
    ? tokens
        .map(
          (token) => `<div class="api-token-row">
                    <div>
                        <strong>${e(token.name)}</strong>
                        <span class="muted">made ${e(timeAgo(token.created_at))}${
                          token.last_used_at ? ` · last used ${e(timeAgo(token.last_used_at))}` : ' · not used yet'
                        }</span>
                    </div>
                    <form method="post" class="inline-form">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="revoke_token">
                        <input type="hidden" name="token_id" value="${Number(token.id)}">
                        <button type="submit" class="btn btn-ghost btn-sm">Revoke</button>
                    </form>
                </div>`
        )
        .join('\n                ')
    : '<p class="muted">No tokens yet.</p>';

  const themes = [
    ['light', 'Light'],
    ['dark', 'Dark'],
    ['system', 'System'],
  ]
    .map(
      ([value, label]) => `<label>
                            <input type="radio" name="theme" value="${value}" ${user.theme === value ? 'checked' : ''}>
                            ${label}
                        </label>`
    )
    .join('\n                        ');

  return (
    pageStart({ title: 'Settings', bodyClass: 'app', user, csrf }) +
    appHeader(user) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <div class="profile-card">
            <h1>Profile settings</h1>
            ${message ? `<div class="alert alert-success">${e(message)}</div>` : ''}
            ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
            <form method="post" enctype="multipart/form-data" class="form-grid">
                ${csrfField(csrf)}
                <label>
                    Display name
                    <input type="text" name="display_name" maxlength="64" value="${e(user.display_name)}">
                </label>
                <label>
                    Bio
                    <textarea name="bio" rows="4" maxlength="500">${e(user.bio)}</textarea>
                </label>
                <label>
                    Avatar
                    <input type="file" name="avatar" accept="image/jpeg,image/png,image/gif,image/webp">
                </label>
                <div>
                    <span>Theme preference</span>
                    <div class="theme-picker">
                        ${themes}
                    </div>
                </div>
                <button type="submit" class="btn btn-primary">Save changes</button>
            </form>
        </div>
        ${
          freebuff
            ? `<div class="profile-card">
            <h2>Freebuff account</h2>
            ${
              freebuffLinked
                ? `<p>Linked. You can sign in with Freebuff.</p>
                <form method="post" action="/auth/link.php">
                    ${csrfField(csrf)}
                    <input type="hidden" name="action" value="unlink">
                    <button type="submit" class="btn btn-ghost btn-sm">Unlink Freebuff</button>
                </form>`
                : `<p class="muted">Not linked.</p>
                <a class="btn btn-ghost" href="/auth/link.php">Link your Freebuff account</a>`
            }
        </div>`
            : ''
        }
        <div class="profile-card" id="api">
            <h2>API tokens</h2>
            <p class="muted">Use a token to post from your own app or script. Read the <a href="/api-docs">API documentation</a>.</p>
            ${
              newToken
                ? `<div class="alert alert-success">Copy this token now. The site will not show it again.</div>
                <pre class="api-code"><code>${e(newToken)}</code></pre>`
                : ''
            }
            <div class="api-token-list">
                ${tokenRows}
            </div>
            <form method="post" class="inline-form">
                ${csrfField(csrf)}
                <input type="hidden" name="action" value="create_token">
                <input type="text" name="name" maxlength="60" placeholder="Name, e.g. phone app" required>
                <button type="submit" class="btn btn-primary btn-sm">Create token</button>
            </form>
        </div>
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}

export function adminPage(user, csrf, { users = [], recentPosts = [], message = '', error = '' } = {}) {
  const rows = users
    .map((row) => {
      const options = ['user', 'moderator', 'admin']
        .map(
          (role) => `<option value="${role}" ${row.role === role ? 'selected' : ''}>${role}</option>`
        )
        .join('\n                                        ');
      return `<tr>
                            <td>
                                <strong>@${e(row.username)}</strong>
                                ${row.display_name ? `<span class="muted"> · ${e(row.display_name)}</span>` : ''}
                            </td>
                            <td>${e(row.email)}</td>
                            <td>
                                <form method="post" class="inline-form">
                                    ${csrfField(csrf)}
                                    <input type="hidden" name="action" value="set_role">
                                    <input type="hidden" name="user_id" value="${Number(row.id)}">
                                    <select name="role">
                                        ${options}
                                    </select>
                                    <button type="submit" class="btn btn-ghost btn-sm">Save</button>
                                </form>
                            </td>
                            <td><a href="/profile.php?u=${e(row.username)}">View</a></td>
                        </tr>`;
    })
    .join('\n                        ');

  const postRows = recentPosts
    .map(
      (post) => `<div class="admin-post-row">
                <div>
                    <strong>@${e(post.username)}</strong>
                    <span class="muted"> · ${e(timeAgo(post.created_at))}</span>
                    <p>${nl2br(shorten(post.content, 120))}</p>
                </div>
                <form method="post" onsubmit="return confirm('Delete this post?');">
                    ${csrfField(csrf)}
                    <input type="hidden" name="action" value="delete_post">
                    <input type="hidden" name="post_id" value="${Number(post.id)}">
                    <button type="submit" class="btn btn-ghost btn-sm">Delete</button>
                </form>
            </div>`
    )
    .join('\n            ');

  return (
    pageStart({ title: 'Admin', bodyClass: 'app', user, csrf }) +
    appHeader(user) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <div class="profile-card">
            <h1>Administration</h1>
            <p class="muted">Manage roles and moderate content.</p>
            ${message ? `<div class="alert alert-success">${e(message)}</div>` : ''}
            ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        </div>

        <div class="profile-card">
            <h2>Users</h2>
            <div class="admin-table-wrap">
                <table class="admin-table">
                    <thead>
                        <tr>
                            <th>User</th>
                            <th>Email</th>
                            <th>Role</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
        </div>

        <div class="profile-card">
            <h2>Recent posts</h2>
            ${recentPosts.length ? '' : '<p class="muted">No posts yet.</p>'}
            ${postRows}
        </div>
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}
