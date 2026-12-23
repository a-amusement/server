// Login and sign up pages, copied from login.php and register.php.

import { pageStart, pageEnd, appHeader, logo } from '../layout.js';
import { e } from '../util.js';
import { csrfField } from '../auth.js';

export function loginPage(user, csrf, { error = '', email = '', freebuff = false } = {}) {
  return (
    pageStart({ title: 'Log in', bodyClass: 'auth', user, csrf }) +
    appHeader(user) +
    `
<main class="auth-page">
    <div class="auth-card">
        <div class="auth-brand">
            ${logo}
        </div>
        <h1>Log in</h1>
        ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        <form method="post" class="form-grid">
            ${csrfField(csrf)}
            <label>
                Email or username
                <input type="text" name="email" required autocomplete="username" value="${e(email)}">
            </label>
            <label>
                Password
                <input type="password" name="password" required autocomplete="current-password">
            </label>
            <button type="submit" class="btn btn-primary">Log in</button>
        </form>
        ${freebuff ? `<p class="muted">or</p>
        <a class="btn btn-ghost" href="/auth/freebuff/signin?returnTo=%2Fauth%2Flink.php">Sign in with Freebuff</a>` : ''}
        <p class="muted">No account? <a href="/register.php">Sign up</a></p>
    </div>
</main>
` +
    pageEnd()
  );
}

export function registerPage(user, csrf, { error = '', username = '', displayName = '', email = '', freebuff = false, closed = false } = {}) {
  const closedMessage = 'Signups are closed for now. Please come back later.';
  const body = closed
    ? `<div class="alert alert-error">${e(error || closedMessage)}</div>`
    : `${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        <form method="post" class="form-grid">
            ${csrfField(csrf)}
            <label>
                Username
                <input type="text" name="username" required pattern="[a-zA-Z0-9_]{3,32}" autocomplete="username" value="${e(username)}">
            </label>
            <label>
                Display name
                <input type="text" name="display_name" maxlength="64" autocomplete="name" value="${e(displayName)}">
            </label>
            <label>
                Email
                <input type="email" name="email" required autocomplete="email" value="${e(email)}">
            </label>
            <label>
                Password
                <input type="password" name="password" required minlength="8" autocomplete="new-password">
            </label>
            <button type="submit" class="btn btn-primary">Sign up</button>
        </form>
        ${freebuff ? `<p class="muted">or</p>
        <a class="btn btn-ghost" href="/auth/freebuff/signin?returnTo=%2Fauth%2Flink.php">Sign up with Freebuff</a>` : ''}`;
  return (
    pageStart({ title: 'Sign up', bodyClass: 'auth', user, csrf }) +
    appHeader(user) +
    `
<main class="auth-page">
    <div class="auth-card">
        <div class="auth-brand">
            ${logo}
        </div>
        <h1>Create your account</h1>
        ${body}
        <p class="muted">${closed ? 'Already have an account? ' : 'Already have an account? '}<a href="/login.php">Log in</a></p>
    </div>
</main>
` +
    pageEnd()
  );
}
