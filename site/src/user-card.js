// One person card, used on the search page and on follower and following lists.

import { e, avatarHtml, verifiedBadge } from './util.js';

export function userCard(user) {
  const name = user.display_name || user.username;
  return `<article class="user-card">
    <a href="/profile.php?u=${e(user.username)}" class="user-card-avatar" aria-hidden="true" tabindex="-1">
        ${avatarHtml(user)}
    </a>
    <div class="user-card-body">
        <a href="/profile.php?u=${e(user.username)}" class="user-card-name">
            <strong>${e(name)}</strong>${verifiedBadge(user)}
            <span class="muted">@${e(user.username)}</span>
        </a>
        ${user.bio ? `<p class="user-card-bio">${e(user.bio)}</p>` : ''}
        ${user.role && user.role !== 'user' ? `<span class="role-badge ${e(user.role)}">${e(user.role)}</span>` : ''}
    </div>
    <a href="/profile.php?u=${e(user.username)}" class="btn btn-ghost btn-sm user-card-action">View profile</a>
</article>`;
}
