// Smooth page loading: a slim bar at the top while the next page loads.
// Page fades come from CSS view transitions when the browser supports them.
(function () {
  let bar = null;
  let showTimer = null;
  let guardTimer = null;
  let active = false;

  function ensureBar() {
    if (bar || !document.body) return bar;
    bar = document.createElement('div');
    bar.className = 'page-loader';
    bar.id = 'page-loader';
    bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<div class="page-loader-bar"></div>';
    document.body.appendChild(bar);
    return bar;
  }

  function start() {
    if (active) return;
    active = true;
    clearTimeout(showTimer);
    clearTimeout(guardTimer);
    // Show the bar only when a load takes a moment, so fast clicks do not flash.
    showTimer = setTimeout(() => {
      if (!active) return;
      const el = ensureBar();
      if (el) el.classList.add('is-active');
    }, 120);
    // If no page change follows, hide the bar again.
    guardTimer = setTimeout(stop, 15000);
  }

  function stop() {
    active = false;
    clearTimeout(showTimer);
    clearTimeout(guardTimer);
    if (bar) bar.classList.remove('is-active');
  }

  function samePage(url) {
    return url.pathname === window.location.pathname && url.search === window.location.search;
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
    if (!link) return;
    if (link.hasAttribute('download')) return;
    const target = (link.getAttribute('target') || '').toLowerCase();
    if (target && target !== '_self') return;
    const href = link.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#') return;
    let url;
    try {
      url = new URL(link.href, window.location.href);
    } catch (err) {
      return;
    }
    if (url.origin !== window.location.origin) return;
    // A link to another spot on the same page does not load a page.
    if (samePage(url) && url.hash) return;
    start();
  });

  document.addEventListener('submit', (event) => {
    if (event.defaultPrevented) return;
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const target = (form.getAttribute('target') || '').toLowerCase();
    if (target && target !== '_self') return;
    start();
  });

  window.addEventListener('pagehide', () => clearTimeout(showTimer));
  window.addEventListener('pageshow', stop);

  window.AAmusementNav = { start: start, stop: stop };
})();
