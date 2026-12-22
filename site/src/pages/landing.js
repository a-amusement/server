// Landing page, copied from index.php.

import { pageStart, pageEnd, heroSvg, landingCss, themeToggle } from '../layout.js';
import { e } from '../util.js';
import { defaultCards } from '../cards.js';

export function landingPage(user, csrf, cards = null) {
  const actions = user
    ? `<a href="/home" class="btn btn-primary">Open your feed</a>
      <a href="/profile.php?u=${e(user.username)}" class="btn btn-ghost">Your profile</a>`
    : `<a href="/register.php" class="btn btn-primary">Join for free</a>
      <a href="/login.php" class="btn btn-ghost">Log in</a>`;

  const cta = user
    ? '<a href="/home" class="btn btn-primary">Go to your feed</a>'
    : `<a href="/register.php" class="btn btn-primary">Create your account</a>
      <a href="/login.php" class="btn btn-ghost">Already have one? Log in</a>`;

  const head = `<style>
${landingCss}
</style>`;

  const featureCards = cards === null ? defaultCards() : cards;
  const features = featureCards.length
    ? `<!-- FEATURES -->
<section>
  <p class="section-label">What you can do</p>
  <h2 class="section-title">The features this site has today</h2>
  <p class="section-desc">No hidden extras. This is the whole list.</p>

  <div class="feature-grid">
${featureCards
  .map(
    (card) => `    <div class="feature-card">
      ${card.icon ? `<div class="feature-icon" aria-hidden="true">${e(card.icon)}</div>` : ''}
      <h3>${e(card.title)}</h3>
      ${card.body ? `<p>${e(card.body)}</p>` : ''}
    </div>`
  )
  .join('\n')}
  </div>
</section>`
    : '';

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

${features}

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
