// Settings and admin pages, copied from settings.php and admin.php.

import { pageStart, pageEnd, appHeader } from '../layout.js';
import { e, nl2br, timeAgo, shorten, bannerUrl, avatarHtml, verifiedBadge } from '../util.js';
import { csrfField } from '../auth.js';

function relationRow(person, kind) {
  const name = person.display_name || person.username;
  const isBlock = kind === 'block';
  return `<div class="relation-row" data-username="${e(person.username)}">
      <div class="relation-person">
          ${avatarHtml(person)}
          <div>
              <a href="/profile.php?u=${e(person.username)}"><strong>${e(name)}</strong></a>${verifiedBadge(person)}
              <span class="muted">@${e(person.username)}</span>
          </div>
      </div>
      <button type="button" class="btn btn-ghost btn-sm ${isBlock ? 'block-btn' : 'mute-btn'}" data-username="${e(
        person.username
      )}" data-${isBlock ? 'blocking' : 'muted'}="1" aria-pressed="true" data-remove-row="1">${
        isBlock ? 'Unblock' : 'Unmute'
      }</button>
  </div>`;
}

export function settingsPage(
  user,
  csrf,
  {
    message = '',
    error = '',
    freebuff = false,
    freebuffLinked = false,
    tokens = [],
    newToken = '',
    blocked = [],
    muted = [],
  } = {}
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

  const blockedList = blocked.length
    ? blocked.map((person) => relationRow(person, 'block')).join('\n                ')
    : '<p class="muted relation-empty">No blocked accounts.</p>';
  const mutedList = muted.length
    ? muted.map((person) => relationRow(person, 'mute')).join('\n                ')
    : '<p class="muted relation-empty">No muted accounts.</p>';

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
                    <label>
                        Banner
                        ${user.banner_path ? `<img src="${e(bannerUrl(user))}" alt="Current banner" class="banner-preview">` : ''}
                        <input type="file" name="banner" accept="image/jpeg,image/png,image/gif,image/webp">
                    </label>
                    ${
                      user.banner_path
                        ? `<label class="banner-remove">
                        <input type="checkbox" name="remove_banner" value="1">
                        Remove banner (use the default)
                    </label>`
                        : ''
                    }
                </div>
                <div>
                    <span>Theme preference</span>
                    <div class="theme-picker">
                        ${themes}
                    </div>
                </div>
                <button type="submit" class="btn btn-primary">Save changes</button>
            </form>
        </div>
        <div class="profile-card" id="blocked-muted">
            <h2>Blocked and muted accounts</h2>
            <p class="muted">Blocked accounts cannot follow you or reply to you. You will not see their posts or comments, and they will not see yours. Muted accounts stay hidden from you, and they are not told about it.</p>
            <h3>Blocked</h3>
            <div class="relation-list" data-relation-kind="block">${blockedList}</div>
            <h3>Muted</h3>
            <div class="relation-list" data-relation-kind="mute">${mutedList}</div>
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

function cardFormMarkup(card, csrf, action, submitLabel, cardId = 0) {
  return `<form method="post" class="admin-card-form">
                                    ${csrfField(csrf)}
                                    <input type="hidden" name="action" value="${e(action)}">
                                    ${
                                      cardId
                                        ? `<input type="hidden" name="card_id" value="${Number(cardId)}">`
                                        : ''
                                    }
                                    <div class="admin-card-form-row">
                                        <label>
                                            Icon
                                            <input type="text" name="icon" maxlength="8" value="${e(card.icon)}" placeholder="📷">
                                        </label>
                                        <label>
                                            Order
                                            <input type="number" name="sort_order" min="0" max="9999" step="1" value="${e(card.sort_order)}">
                                        </label>
                                    </div>
                                    <label>
                                        Title
                                        <input type="text" name="title" maxlength="80" required value="${e(card.title)}">
                                    </label>
                                    <label>
                                        Text
                                        <textarea name="body" rows="3" maxlength="300">${e(card.body)}</textarea>
                                    </label>
                                    <label class="admin-card-check">
                                        <input type="checkbox" name="visible" value="1"${card.visible ? ' checked' : ''}>
                                        Show this card on the landing page
                                    </label>
                                    <div class="admin-card-form-actions">
                                        <button type="submit" class="btn btn-primary btn-sm">${e(submitLabel)}</button>
                                    </div>
                                </form>`;
}

export function adminPage(
  user,
  csrf,
  {
    isAdmin = true,
    users = [],
    appeals = [],
    reports = [],
    recentPosts = [],
    cards = [],
    cardDraft = null,
    signupClosed = false,
    signupBy = '',
    signupAt = '',
    message = '',
    error = '',
  } = {}
) {
  const rows = users
    .map((row) => {
      const options = ['user', 'moderator', 'admin']
        .map(
          (role) => `<option value="${role}" ${row.role === role ? 'selected' : ''}>${role}</option>`
        )
        .join('\n                                        ');
      const status = row.status || 'active';
      const self = Number(row.id) === Number(user.id);
      const badge =
        status !== 'active'
          ? `<span class="status-badge ${e(status)}">${status === 'suspended' ? 'Suspended' : 'Terminated'}</span>`
          : '';
      let moderation = '';
      if (!self && status !== 'terminated') {
        moderation += `
                                <form method="post" class="inline-form">
                                    ${csrfField(csrf)}
                                    <input type="hidden" name="action" value="${status === 'active' ? 'suspend_user' : 'activate_user'}">
                                    <input type="hidden" name="user_id" value="${Number(row.id)}">
                                    <button type="submit" class="btn btn-ghost btn-sm">${status === 'active' ? 'Suspend' : 'Restore'}</button>
                                </form>
                                <details class="admin-terminate">
                                    <summary class="btn btn-ghost btn-sm btn-danger">Terminate</summary>
                                    <form method="post" class="admin-terminate-form" onsubmit="return confirm('Terminate this account? Its posts and comments will be deleted.');">
                                        ${csrfField(csrf)}
                                        <input type="hidden" name="action" value="terminate_user">
                                        <input type="hidden" name="user_id" value="${Number(row.id)}">
                                        <label>
                                            Reason (shown to the user)
                                            <textarea name="reason" rows="2" maxlength="300" required></textarea>
                                        </label>
                                        <button type="submit" class="btn btn-ghost btn-sm btn-danger">Terminate account</button>
                                    </form>
                                </details>`;
      }
      return `<tr>
                            <td>
                                <strong>@${e(row.username)}</strong>${verifiedBadge(row)}
                                ${row.display_name ? `<span class="muted"> · ${e(row.display_name)}</span>` : ''}${badge}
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
                                ${
                                  status !== 'terminated'
                                    ? `<form method="post" class="inline-form admin-verify-form">
                                    ${csrfField(csrf)}
                                    <input type="hidden" name="action" value="set_verified">
                                    <input type="hidden" name="user_id" value="${Number(row.id)}">
                                    <input type="hidden" name="verified" value="${Number(row.verified) ? '0' : '1'}">
                                    <button type="submit" class="btn btn-ghost btn-sm">${Number(row.verified) ? 'Unverify' : 'Verify'}</button>
                                </form>`
                                    : ''
                                }
                            </td>
                            <td>
                                <div class="admin-user-actions">
                                    <a href="/profile.php?u=${e(row.username)}">View</a>${moderation}
                                </div>
                            </td>
                        </tr>`;
    })
    .join('\n                        ');

  const appealRows = appeals
    .map(
      (appeal) => `<div class="admin-report-row admin-appeal-row" data-appeal-id="${Number(appeal.id)}">
                <div class="admin-report-body">
                    <span class="report-kind">Appeal</span>
                    <strong>@${e(appeal.username)}</strong>
                    <span class="muted"> · sent ${e(timeAgo(appeal.created_at))}</span>
                    <p>${nl2br(appeal.message)}</p>
                    ${appeal.status_reason ? `<p class="muted">Terminated for: ${e(appeal.status_reason)}</p>` : ''}
                </div>
                <div class="admin-report-actions">
                    <form method="post" class="inline-form" onsubmit="return confirm('Accept this appeal and restore the account?');">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="accept_appeal">
                        <input type="hidden" name="appeal_id" value="${Number(appeal.id)}">
                        <button type="submit" class="btn btn-ghost btn-sm">Accept</button>
                    </form>
                    <form method="post" class="inline-form">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="deny_appeal">
                        <input type="hidden" name="appeal_id" value="${Number(appeal.id)}">
                        <button type="submit" class="btn btn-ghost btn-sm">Deny</button>
                    </form>
                </div>
            </div>`
    )
    .join('\n            ');

  const reportRows = reports
    .map((report) => {
      const isPost = Number(report.post_id) > 0;
      const kind = isPost ? 'post' : 'comment';
      const targetId = isPost ? Number(report.post_id) : Number(report.comment_id);
      return `<div class="admin-report-row" data-report-id="${Number(report.id)}">
                <div class="admin-report-body">
                    <span class="report-kind">${isPost ? 'Post' : 'Comment'}</span>
                    <strong>@${e(report.author || 'unknown')}</strong>
                    <span class="muted"> · reported by @${e(report.reporter)} · ${e(timeAgo(report.created_at))}</span>
                    <p>${report.content ? nl2br(shorten(report.content, 160)) : '<span class="muted">No text</span>'}</p>
                    ${report.reason ? `<p class="muted">Reason: ${e(report.reason)}</p>` : ''}
                </div>
                <div class="admin-report-actions">
                    <form method="post" class="inline-form" onsubmit="return confirm('Delete this ${kind}?');">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="${isPost ? 'delete_post' : 'delete_comment'}">
                        <input type="hidden" name="${isPost ? 'post_id' : 'comment_id'}" value="${targetId}">
                        <button type="submit" class="btn btn-ghost btn-sm">Delete ${kind}</button>
                    </form>
                    <form method="post" class="inline-form">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="dismiss_report">
                        <input type="hidden" name="report_id" value="${Number(report.id)}">
                        <button type="submit" class="btn btn-ghost btn-sm">Dismiss</button>
                    </form>
                </div>
            </div>`;
    })
    .join('\n            ');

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

  const cardRows = cards
    .map((card) => {
      const editing = Boolean(cardDraft && Number(cardDraft.id) === Number(card.id));
      const draft = editing ? { ...card, ...cardDraft } : card;
      const order = Number(draft.sort_order);
      const status = draft.visible ? 'Shown' : 'Hidden';
      return `<div class="admin-card-row" data-card-id="${Number(card.id)}">
                <div class="admin-card-head">
                    <span class="admin-card-icon" aria-hidden="true">${e(draft.icon || '▫')}</span>
                    <div class="admin-card-meta">
                        <strong>${e(draft.title)}</strong>
                        <span class="muted">Order ${Number.isFinite(order) ? order : 0} · ${status}</span>
                    </div>
                </div>
                <div class="admin-card-actions">
                    <details class="admin-card-edit"${editing ? ' open' : ''}>
                        <summary class="btn btn-ghost btn-sm">Edit</summary>
                        ${cardFormMarkup(draft, csrf, 'save_card', 'Save card', card.id)}
                    </details>
                    <form method="post" class="inline-form" onsubmit="return confirm('Delete this card?');">
                        ${csrfField(csrf)}
                        <input type="hidden" name="action" value="delete_card">
                        <input type="hidden" name="card_id" value="${Number(card.id)}">
                        <button type="submit" class="btn btn-ghost btn-sm">Delete</button>
                    </form>
                </div>
            </div>`;
    })
    .join('\n            ');

  const addingCard = Boolean(cardDraft && Number(cardDraft.id) === 0);
  const addCard = addingCard
    ? { icon: '', title: '', body: '', sort_order: '100', visible: true, ...cardDraft }
    : { icon: '', title: '', body: '', sort_order: '100', visible: true };

  const signupCard = `
        <div class="profile-card" id="signups">
            <h2>Signups</h2>
            <p class="muted">Close signup to stop new accounts for a while. Existing users can still log in.</p>
            <p><strong>${signupClosed ? 'Signups are closed.' : 'Signups are open.'}</strong>${
              signupClosed && signupBy
                ? `<span class="muted"> · closed by @${e(signupBy)}${signupAt ? ` · ${e(timeAgo(signupAt))}` : ''}</span>`
                : ''
            }</p>
            <form method="post" class="inline-form">
                ${csrfField(csrf)}
                <input type="hidden" name="action" value="${signupClosed ? 'open_signup' : 'close_signup'}">
                <button type="submit" class="btn ${signupClosed ? 'btn-primary' : 'btn-ghost'} btn-sm">${signupClosed ? 'Open signup' : 'Close signup'}</button>
            </form>
        </div>`;

  const usersSection = isAdmin
    ? `
        <div class="profile-card">
            <h2>Users</h2>
            <p class="muted">Verify gives an account a blue checkmark. Admins always show a purple staff badge. Suspend stops a user from signing in. Terminate closes the account and deletes its posts, comments, likes, follows and tokens. The reason shows on the terminated screen.</p>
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
        </div>`
    : '';

  const appealsSection = isAdmin
    ? `
        <div class="profile-card" id="appeals">
            <h2>Appeals</h2>
            <p class="muted">Open appeals from terminated accounts. Accept restores the account. Deny keeps it terminated.</p>
            ${appeals.length ? appealRows : '<p class="muted">No open appeals.</p>'}
        </div>`
    : '';

  const cardsSection = isAdmin
    ? `
        <div class="profile-card" id="cards">
            <h2>Cards</h2>
            <p class="muted">These cards show in the "What you can do" grid on the landing page. A lower order number comes first. Hidden cards stay off the page.</p>
            ${cards.length ? cardRows : '<p class="muted">No cards yet.</p>'}
            <details class="admin-card-edit admin-card-add"${addingCard ? ' open' : ''}>
                <summary class="btn btn-ghost btn-sm">Add a card</summary>
                ${cardFormMarkup(addCard, csrf, 'add_card', 'Add card')}
            </details>
        </div>`
    : '';

  const recentSection = isAdmin
    ? `
        <div class="profile-card">
            <h2>Recent posts</h2>
            ${recentPosts.length ? '' : '<p class="muted">No posts yet.</p>'}
            ${postRows}
        </div>`
    : '';

  return (
    pageStart({ title: isAdmin ? 'Admin' : 'Moderation', bodyClass: 'app', user, csrf }) +
    appHeader(user) +
    `
<main class="page-shell">
    <aside class="sidebar sidebar-left"></aside>
    <section class="feed-column">
        <div class="profile-card">
            <h1>${isAdmin ? 'Administration' : 'Moderation'}</h1>
            <p class="muted">${isAdmin ? 'Manage roles, reports, signups, landing cards and recent posts.' : 'Manage reports and signups.'}</p>
            ${message ? `<div class="alert alert-success">${e(message)}</div>` : ''}
            ${error ? `<div class="alert alert-error">${e(error)}</div>` : ''}
        </div>
${signupCard}
${usersSection}
${appealsSection}

        <div class="profile-card" id="reports">
            <h2>Reports</h2>
            <p class="muted">Open reports from users. Delete the post or comment, or dismiss the report.</p>
            ${reports.length ? reportRows : '<p class="muted">No open reports.</p>'}
        </div>
${cardsSection}
${recentSection}
    </section>
    <aside class="sidebar sidebar-right"></aside>
</main>
` +
    pageEnd()
  );
}
