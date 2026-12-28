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
