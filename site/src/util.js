// Small helpers that mirror the PHP ones in includes/bootstrap.php.

export function e(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function nl2br(value) {
  return e(value).replace(/\r\n|\r|\n/g, '<br>');
}

export function nowIso() {
  return new Date().toISOString();
}

/** Same short forms as time_ago() in PHP. */
export function timeAgo(datetime) {
  const time = Date.parse(datetime);
  if (Number.isNaN(time)) {
    return String(datetime);
  }
  const diff = Math.floor((Date.now() - time) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h';
  if (diff < 604800) return Math.floor(diff / 86400) + 'd';
  return new Date(time).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function avatarUrl(user) {
  if (!user || !user.avatar_path) {
    return '/assets/img/default-avatar.svg';
  }
  return '/' + String(user.avatar_path).replace(/^\/+/, '');
}

/** Path of a profile banner, or an empty string when the profile has none. */
export function bannerUrl(user) {
  if (!user || !user.banner_path) return '';
  return '/' + String(user.banner_path).replace(/^\/+/, '');
}

const VERIFIED_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="#1d9bf0"/><path fill="#fff" d="m10.7 15.6-3.3-3.3 1.5-1.5 1.8 1.8 4.4-4.4 1.5 1.5-5.9 5.9z"/></svg>';

const STAFF_ICON =
  '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="#8b5cf6"/><path fill="#fff" d="m10.7 15.6-3.3-3.3 1.5-1.5 1.8 1.8 4.4-4.4 1.5 1.5-5.9 5.9z"/></svg>';

/** True for an admin account. Admins always show the purple staff badge. */
export function isStaff(user) {
  return Boolean(user && user.role === 'admin');
}

/** True when the account shows a badge: staff always, or with an admin-granted blue checkmark. */
export function isVerified(user) {
  return isStaff(user) || Boolean(user && Number(user.verified));
}

/** The checkmark for the API: 'staff', 'verified', or null. */
export function verifiedBadgeType(user) {
  if (isStaff(user)) return 'staff';
  if (isVerified(user)) return 'verified';
  return null;
}

/** Blue checkmark for a verified account, purple for an admin, or an empty string. */
export function verifiedBadge(user) {
  const type = verifiedBadgeType(user);
  if (type === 'staff') {
    return `<span class="verified-badge verified-badge-staff" role="img" aria-label="Verified staff account" title="Verified staff account">${STAFF_ICON}</span>`;
  }
  if (type !== 'verified') return '';
  return `<span class="verified-badge" role="img" aria-label="Verified account" title="Verified account">${VERIFIED_ICON}</span>`;
}

/** The default picture, drawn inline so it reads the theme colours of the page. */
export function defaultAvatarHtml(cls = 'avatar') {
  return `<svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="var(--surface-2)"/><circle cx="32" cy="26" r="10" fill="var(--muted)"/><ellipse cx="32" cy="50" rx="18" ry="12" fill="var(--muted)"/></svg>`;
}

/** Avatar markup: the uploaded picture, or the theme-aware default. */
export function avatarHtml(user, cls = 'avatar') {
  const path = String((user && user.avatar_path) || '').replace(/^\/+/, '');
  if (path === '') {
    return defaultAvatarHtml(cls);
  }
  // Imported pictures are not in R2 yet, so a missing file falls back to the default.
  return `<img src="/${e(path)}" alt="" class="${cls}" onerror="this.src='/assets/img/default-avatar.svg'">`;
}

export function postImageUrl(path) {
  if (!path) return null;
  return '/' + String(path).replace(/^\/+/, '');
}

export function parseCookies(header) {
  const out = {};
  String(header || '')
    .split(';')
    .forEach((part) => {
      const eq = part.indexOf('=');
      if (eq < 0) return;
      const name = part.slice(0, eq).trim();
      if (!name) return;
      const value = part.slice(eq + 1).trim();
      // A cookie from another app can hold a broken % sequence. Keep the raw text then.
      try {
        out[name] = decodeURIComponent(value);
      } catch (err) {
        out[name] = value;
      }
    });
  return out;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function jsonError(message, status = 400) {
  return json({ ok: false, error: message }, status);
}

export function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: Object.assign(
      {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      extraHeaders
    ),
  });
}

export function redirect(location, status = 302) {
  return new Response(null, { status, headers: { Location: location } });
}

export function shorten(value, max) {
  const str = String(value ?? '');
  return str.length > max ? str.slice(0, max) + '…' : str;
}

export function randomHex(bytes) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
}
