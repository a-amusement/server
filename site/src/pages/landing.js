// Landing page, copied from index.php.

import { pageStart, pageEnd, heroSvg, landingCss, themeToggle } from '../layout.js';
import { e } from '../util.js';

export function landingPage(user, csrf) {
  const actions = user
    ? `<a href="/home" class="btn btn-primary">Open your feed</a>
      <a href="/profile.php?u=${e(user.username)}" class="btn btn-ghost">Your profile</a>`
    : `<a href="/register.php" class="btn btn-primary">Join for free</a>
      <a href="/login.php" class="btn btn-ghost">Log in</a>`;

  const cta = user
    ? '<a href="/home" class="btn btn-primary">Go to your feed</a>'
    : `<a href="/register.php" class="btn btn-primary">Create your account</a>
      <a href="/login.php" class="btn btn-ghost">Already have one? Log in</a>`;

  const head = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<style>
${landingCss}
</style>`;

  return (
    pageStart({ title: 'a social space for everyone', bodyClass: 'landing-page', user, head, csrf }) +
    `
<!-- HERO -->
<header class="hero">
  <div class="hero-inner">
    <div class="hero-logo" role="img" aria-label="a-amusement">
      ${heroSvg}
    </div>

    <p class="hero-tagline">
      The social space that puts <em>you</em> first.
    </p>
    <p class="hero-sub">
      Post text and photos, comment and like. New posts come first, and there are no ads.
    </p>

    <div class="hero-actions">
      ${actions}
      ${themeToggle}
    </div>

    <!-- UK Banner — shown below hero CTAs -->
    <div style="margin-top:2.5rem;">
      <div class="uk-banner">
        <span class="uk-banner-label">🇬🇧 UK social media ban</span>
        <h2>Under-16 ban incoming? You still have a place here.</h2>
        <p>When platforms start locking out under-16s, a-amusement stays open — a welcoming community built on safety, not surveillance. No dark patterns. No ad-driven feeds. Just people and their posts.</p>
      </div>
    </div>
  </div>
</header>

<!-- FEATURES -->
<section>
  <p class="section-label">What you can do</p>
  <h2 class="section-title">The features this site has today</h2>
  <p class="section-desc">No hidden extras. This is the whole list.</p>

  <div class="feature-grid">
    <div class="feature-card">
      <div class="feature-icon">📷</div>
      <h3>Text and photo posts</h3>
      <p>Write up to 2000 characters. Add a JPEG, PNG, GIF or WebP photo up to 5 MB. A photo on its own is fine too.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon">💬</div>
      <h3>Comments</h3>
      <p>Reply under a post with up to 500 characters. Comments show in the order they were written.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon">♥</div>
      <h3>Likes</h3>
      <p>One like per person per post. Tap again to take it back. Each post shows its like count.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon">👤</div>
      <h3>Your profile</h3>
      <p>Set a display name, a short bio and an avatar. Your profile page lists your posts.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon">🌗</div>
      <h3>Light and dark</h3>
      <p>Pick light, dark or your system setting. The site keeps your choice on your account.</p>
    </div>
    <div class="feature-card">
      <div class="feature-icon">🛡️</div>
      <h3>Moderators</h3>
      <p>Admins and moderators can delete a post. The feed shows new posts first, with no ranking.</p>
    </div>
  </div>
</section>

<!-- CTA -->
<section>
  <div class="cta-section">
    <h2>Ready to find your people?</h2>
    <p>Create an account and post something. It is free.</p>
    <div class="cta-actions">
      ${cta}
    </div>
  </div>
</section>

<footer>
  <p>© ${new Date().getUTCFullYear()} The OneLyte Association &nbsp;·&nbsp; <a href="/about.php">About</a></p>
</footer>

` +
    pageEnd()
  );
}
