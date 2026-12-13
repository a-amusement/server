// Page shell and top bar. The CSS, JS and images are the ones the PHP app uses.

import mainCss from '../../assets/css/main.css';
import appJs from './scripts/app.js.txt';
import themeJs from './scripts/theme.js.txt';
import logo from '../../assets/img/logo.svg';
import defaultAvatar from '../../assets/img/default-avatar.svg';
import landingCss from './styles/landing.css';
import aboutCss from './styles/about.css';
import heroSvg from './img/hero.svg';

export const assets = {
  '/assets/css/main.css': { body: mainCss, type: 'text/css; charset=utf-8' },
  '/assets/js/app.js': { body: appJs, type: 'text/javascript; charset=utf-8' },
  '/assets/js/theme.js': { body: themeJs, type: 'text/javascript; charset=utf-8' },
  '/assets/img/logo.svg': { body: logo, type: 'image/svg+xml' },
  '/assets/img/default-avatar.svg': { body: defaultAvatar, type: 'image/svg+xml' },
};

export { logo, heroSvg, landingCss, aboutCss };

export const APP_NAME = 'a-amusement';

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
    <link rel="stylesheet" href="/assets/css/main.css">
    <script src="/assets/js/theme.js" defer></script>
    ${isApp ? '<script src="/assets/js/app.js" defer></script>' : ''}
    ${head}
</head>
<body class="${bodyClass}" data-logged-in="${user ? '1' : '0'}">
`;
}

export function pageEnd() {
  return '</body>\n</html>';
}

export function appHeader(user) {
  const adminLink = user && user.role === 'admin' ? '<a href="/admin.php" class="nav-link">Admin</a>' : '';
  return `<header class="topbar">
    <div class="topbar-inner">
        <a class="brand" href="/home" aria-label="a-amusement home">
            ${logo}
        </a>
        <nav class="topbar-nav">
            <a href="/home" class="nav-link">Feed</a>
            ${
              user
                ? `<a href="/profile.php?u=${user.username}" class="nav-link">Profile</a>
            ${adminLink}
            <a href="/settings.php" class="nav-link">Settings</a>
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
</header>`;
}

export const themeToggle = `<button type="button" class="theme-toggle" aria-label="Toggle theme" title="Toggle light/dark mode">
        <span class="theme-icon theme-icon-light" aria-hidden="true">☀</span>
        <span class="theme-icon theme-icon-dark" aria-hidden="true">☾</span>
      </button>`;
