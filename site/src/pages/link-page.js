// The page that joins a Freebuff account to an a-amusement account.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e } from '../util.js';
import { csrfField } from '../auth.js';

export function linkPage(fbUser, csrf, { error = '', username = '', viewer = null, signupClosed = false } = {}) {
  const fbName = (fbUser && fbUser.name ? String(fbUser.name) : '').trim();
  const fbEmail = (fbUser && fbUser.email ? String(fbUser.email) : '').trim();
  const who = fbName || 'your Freebuff account';

  const currentBlock = viewer
    ? `
        <form method="post" class="form-grid" style="margin-bottom:1.25rem;">
            ${csrfField(csrf)}
            <input type="hidden" name="action" value="current">
            <p class="muted">Use the account you are logged in to now.</p>
            <button type="submit" class="btn btn-primary">Link to @${e(viewer.username)}</button>
        </form>
        <hr>`
    : '';

  return (
    pageStart({ title: 'Link Freebuff', bodyClass: 'auth', user: viewer, csrf }) +
    appHeader(viewer) +
    `
<main class="auth-page">
    <div class="auth-card">
        <h1>Link your Freebuff account</h1>
        <p class="muted">Freebuff: ${e(who)}${fbEmail ? ` · ${e(fbEmail)}` : ''}</p>
        ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        ${currentBlock}

        <h2>Use an a-amusement account you have</h2>
        <form method="post" class="form-grid">
            ${csrfField(csrf)}
            <input type="hidden" name="action" value="link">
            <label>
                Email or username
                <input type="text" name="email" required autocomplete="username">
            </label>
            <label>
                Password
                <input type="password" name="password" required autocomplete="current-password">
            </label>
            <button type="submit" class="btn btn-primary">Link this account</button>
        </form>

        <hr>

        <h2>Create a new a-amusement account</h2>
        ${
          signupClosed
            ? '<p class="muted">Signups are closed for now. Please come back later.</p>'
            : `<form method="post" class="form-grid">
            ${csrfField(csrf)}
            <input type="hidden" name="action" value="create">
            <label>
                Username
                <input type="text" name="username" required pattern="[a-zA-Z0-9_]{3,32}" autocomplete="username" value="${e(username)}">
            </label>
            <button type="submit" class="btn btn-ghost">Create and link</button>
        </form>
        <p class="muted">A new account made this way signs in with Freebuff only. It has no password of its own.</p>`
        }
    </div>
</main>
` +
    pageEnd()
  );
}
