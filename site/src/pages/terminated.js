// Account terminated screen. A terminated user sees the reason and can send an appeal.

import { pageStart, pageEnd, logo } from '../layout.js';
import { e, nl2br, timeAgo } from '../util.js';
import { csrfField } from '../auth.js';

function appealForm(csrf) {
  return `<div class="terminated-appeal">
        <h2>Appeal this decision</h2>
        <p class="muted">Tell the admins why this account should come back. You can send one appeal at a time.</p>
        <form method="post" class="form-grid">
            ${csrfField(csrf)}
            <label>
                Your appeal
                <textarea name="appeal" rows="4" maxlength="1000" required></textarea>
            </label>
            <button type="submit" class="btn btn-primary">Send appeal</button>
        </form>
    </div>`;
}

export function terminatedPage(
  user,
  csrf,
  { message = '', error = '', lastAppeal = null, openAppeal = null, canAppeal = true } = {}
) {
  let appealBlock = '';
  if (openAppeal) {
    appealBlock = `<div class="terminated-appeal">
        <h2>Your appeal is under review</h2>
        <p class="muted">Sent ${e(timeAgo(openAppeal.created_at))}. An admin will read it.</p>
        <blockquote>${nl2br(openAppeal.message)}</blockquote>
    </div>`;
  } else if (lastAppeal && lastAppeal.status === 'denied') {
    appealBlock = `<div class="terminated-appeal">
        <h2>Your appeal was denied</h2>
        <p class="muted">Decided ${e(timeAgo(lastAppeal.resolved_at || lastAppeal.created_at))}.</p>
        <blockquote>${nl2br(lastAppeal.message)}</blockquote>
        ${canAppeal ? '' : '<p class="muted">You can send a new appeal 24 hours after the last decision.</p>'}
    </div>`;
    if (canAppeal) appealBlock += appealForm(csrf);
  } else {
    appealBlock = appealForm(csrf);
  }

  return (
    pageStart({ title: 'Account terminated', bodyClass: 'auth', user: null, csrf }) +
    `
<main class="auth-page">
    <div class="auth-card terminated-card">
        <div class="auth-brand">
            ${logo}
        </div>
        <div class="terminated-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></svg>
        </div>
        <p class="terminated-kicker">Account terminated</p>
        <h1>This account terminates here</h1>
        <p class="muted">The account @${e(user.username)} can no longer sign in. Its posts and comments were removed.</p>
        <div class="terminated-reason">
            <span class="terminated-label">Reason</span>
            <p>${user.status_reason ? nl2br(user.status_reason) : '<span class="muted">No reason was given.</span>'}</p>
        </div>
        ${message ? `<div class="alert alert-success">${e(message)}</div>` : ''}
        ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        ${appealBlock}
        <p class="muted terminated-footer"><a href="/logout.php">Log out</a></p>
    </div>
</main>
` +
    pageEnd()
  );
}
