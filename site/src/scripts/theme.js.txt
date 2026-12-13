(function () {
  const storageKey = 'a-amusement-theme';

  function systemDark() {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function resolvedTheme(theme) {
    if (theme === 'system') {
      return systemDark() ? 'dark' : 'light';
    }
    return theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const resolved = resolvedTheme(theme);
    // data-theme is the saved preference, data-scheme is what is on screen now.
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.scheme = resolved;
    document.documentElement.style.colorScheme = resolved;
  }

  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') : '';
  }

  function getStoredTheme() {
    const fromServer = document.documentElement.dataset.theme || '';
    const stored = localStorage.getItem(storageKey);
    const loggedIn = document.body && document.body.dataset.loggedIn === '1';
    // A logged-in account keeps its theme in the database, so that value wins.
    if (loggedIn && fromServer !== '') {
      return fromServer;
    }
    return stored || fromServer || 'system';
  }

  function setTheme(theme, persist) {
    applyTheme(theme);
    if (persist !== false) {
      localStorage.setItem(storageKey, theme);
    }
  }

  function cycleTheme(current) {
    const order = ['light', 'dark', 'system'];
    const idx = order.indexOf(current);
    return order[(idx + 1) % order.length];
  }

  document.addEventListener('DOMContentLoaded', () => {
    const initial = getStoredTheme();
    applyTheme(initial);

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (getStoredTheme() === 'system') {
        applyTheme('system');
      }
    });

    document.querySelectorAll('.theme-toggle').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = cycleTheme(getStoredTheme());
        setTheme(next);
        if (document.body.dataset.loggedIn === '1') {
          fetch('/api/theme.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
            body: JSON.stringify({ theme: next }),
          }).catch(() => {});
        }
      });
    });

    document.querySelectorAll('input[name="theme"]').forEach((input) => {
      input.addEventListener('change', () => {
        if (input.checked) {
          setTheme(input.value);
        }
      });
    });
  });

  window.AAmusementTheme = { setTheme, getStoredTheme };
})();
