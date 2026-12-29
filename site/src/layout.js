// Page shell and top bar. The CSS, JS and images are the ones the PHP app uses.

import mainCss from '../../assets/css/main.css';
import appJs from './scripts/app.js.txt';
import themeJs from './scripts/theme.js.txt';
import navJs from './scripts/nav.js.txt';
import swJs from './scripts/sw.js.txt';
import logo from '../../assets/img/logo.svg';
import defaultAvatar from '../../assets/img/default-avatar.svg';
import landingCss from './styles/landing.css';
import aboutCss from './styles/about.css';
import heroSvg from './img/hero.svg';

export const assets = {
  '/sw.js': { body: swJs, type: 'text/javascript; charset=utf-8' },
  '/assets/css/main.css': { body: mainCss, type: 'text/css; charset=utf-8' },
  '/assets/js/app.js': { body: appJs, type: 'text/javascript; charset=utf-8' },
  '/assets/js/theme.js': { body: themeJs, type: 'text/javascript; charset=utf-8' },
  '/assets/js/nav.js': { body: navJs, type: 'text/javascript; charset=utf-8' },
  '/assets/img/logo.svg': { body: logo, type: 'image/svg+xml' },
  '/assets/img/default-avatar.svg': { body: defaultAvatar, type: 'image/svg+xml' },
};

export { logo, heroSvg, landingCss, aboutCss };

export const APP_NAME = 'a-amusement';

// A short hash of the CSS and JS, used in asset URLs so a new deploy is not
// hidden behind the browser cache.
function assetHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export const assetVersion = assetHash(mainCss + appJs + themeJs + navJs);

export function pageStart({ title, bodyClass = '', user = null, head = '', csrf = '' }) {
  const theme = user ? user.theme || 'system' : 'system';
  const isApp = bodyClass === 'app';
  return `<!DOCTYPE html>
<html lang="en" data-theme="${theme}">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="csrf-token" content="${csrf}">
    <title>${title} · ${APP_NAME}</title>
    <link rel="stylesheet" href="/assets/css/main.css?v=${assetVersion}">
    <script src="/assets/js/nav.js?v=${assetVersion}" defer></script>
    <script src="/assets/js/theme.js?v=${assetVersion}" defer></script>
    ${isApp ? `<script src="/assets/js/app.js?v=${assetVersion}" defer></script>` : ''}
    ${head}
</head>
<body class="${bodyClass}" data-logged-in="${user ? '1' : '0'}">
`;
}

export function pageEnd() {
  return '</body>\n</html>';
}

const icons = {
  search: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.35-4.35"/></svg>',
  home: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',
  admin: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4.5 6v6c0 4.2 3.2 7.5 7.5 9 4.3-1.5 7.5-4.8 7.5-9V6L12 3z"/></svg>',
  settings: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  logout: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
};

export function appHeader(user) {
  const staffLabel = user && user.role === 'admin' ? 'Admin' : user && user.role === 'moderator' ? 'Moderation' : '';
  const adminLink = staffLabel ? `<a href="/admin.php" class="nav-link">${staffLabel}</a>` : '';
  const mobileNav = user
    ? `<nav class="mobile-nav" aria-label="Main navigation">
        <a href="/home" class="mobile-nav-link">${icons.home}<span>Home</span></a>
        <a href="/search" class="mobile-nav-link">${icons.search}<span>Search</span></a>
        <a href="/profile.php?u=${user.username}" class="mobile-nav-link">${icons.user}<span>Profile</span></a>
        ${staffLabel ? `<a href="/admin.php" class="mobile-nav-link">${icons.admin}<span>${staffLabel}</span></a>` : ''}
        <a href="/settings.php" class="mobile-nav-link">${icons.settings}<span>Settings</span></a>
        <a href="/logout.php" class="mobile-nav-link">${icons.logout}<span>Log out</span></a>
    </nav>`
    : '';
  return `<header class="topbar">
    <div class="topbar-inner">
        <a class="brand" href="/home" aria-label="a-amusement home">
            ${logo}
        </a>
        <nav class="topbar-nav">
            <a href="/home" class="nav-link">Feed</a>
            <a href="/search" class="nav-link">Search</a>
            <a href="/trends" class="nav-link">Trends</a>
            ${
              user
                ? `<a href="/profile.php?u=${user.username}" class="nav-link">Profile</a>
            ${adminLink}
            <a href="/settings.php" class="nav-link">Settings</a>
            <button type="button" class="icon-btn notif-bell" aria-label="Notifications" aria-expanded="false" title="Notifications">
                ${icons.bell}
                <span class="notif-count" hidden>0</span>
            </button>
            <button type="button" class="icon-btn theme-toggle" aria-label="Toggle theme" title="Toggle theme">
                <span class="theme-icon theme-icon-light" aria-hidden="true">☀</span>
                <span class="theme-icon theme-icon-dark" aria-hidden="true">☾</span>
            </button>
            <a href="/logout.php" class="nav-link">Log out</a>`
                : `<button type="button" class="icon-btn theme-toggle" aria-label="Toggle theme" title="Toggle theme">
                <span class="theme-icon theme-icon-light" aria-hidden="true">☀</span>
                <span class="theme-icon theme-icon-dark" aria-hidden="true">☾</span>
            </button>
            <a href="/login.php" class="btn btn-ghost">Log in</a>
            <a href="/register.php" class="btn btn-primary">Sign up</a>`
            }
        </nav>
    </div>
</header>${mobileNav}`;
}

export const themeToggle = `<button type="button" class="theme-toggle" aria-label="Toggle theme" title="Toggle light/dark mode">
        <span class="theme-icon theme-icon-light" aria-hidden="true">☀</span>
        <span class="theme-icon theme-icon-dark" aria-hidden="true">☾</span>
      </button>`;
