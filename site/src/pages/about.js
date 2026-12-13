// About page, copied from about.php.

import { pageStart, pageEnd, aboutCss, themeToggle } from '../layout.js';

export function aboutPage(user, csrf) {
  const nav = user
    ? '<a href="/home" class="btn btn-primary">Feed</a>'
    : `<a href="/register.php" class="btn btn-primary">Join</a>
    <a href="/login.php" class="btn btn-ghost">Log in</a>`;

  const cta = user
    ? '<a href="/home" class="btn btn-primary">Back to your feed</a>'
    : `<a href="/register.php" class="btn btn-primary">Create an account</a>
      <a href="/login.php" class="btn btn-ghost">Log in</a>`;

  const head = `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<style>
${aboutCss}
</style>`;

  return (
    pageStart({ title: 'About', bodyClass: 'about-page', user, head, csrf }) +
    `
<!-- NAV -->
<nav class="topnav" aria-label="Site navigation">
  <a href="/" class="topnav-brand">a&#x2011;amusement <span>·</span> About</a>
  <div class="topnav-right">
    <a href="/" class="nav-link">Home</a>
    <a href="/about" class="nav-link active">About</a>
    ${nav}
    ${themeToggle}
  </div>
</nav>

<!-- PAGE HERO -->
<header class="page-hero">
  <div class="page-hero-inner">
    <div class="eyebrow">About us</div>
    <h1>Built by people who care about <em>the open web</em></h1>
    <p>a-amusement is one part of something bigger — The OneLyte Association, a group dedicated to digital rights, creative media, and a healthier internet for everyone.</p>
  </div>
</header>

<div class="divider"></div>

<!-- ABOUT a-amusement -->
<div class="container">
  <div class="mission-layout">
    <div>
      <p class="section-label">What is a-amusement</p>
      <h2 class="section-title">A social space that belongs to its community</h2>
      <p class="section-body">
        a-amusement is a photo and text social platform designed around what people actually want from social media: real connections, genuine discovery, and the freedom to post without worrying about hidden algorithms or hostile monetisation schemes.
      </p>
      <p class="section-body">
        You can post text and photos, comment and like. The site works in a browser on a desktop or a phone. Pick light, dark or your system theme, and the site keeps your choice on your account.
      </p>
      <p class="section-body">
        We think the internet is better when communities set the rules, not advertisers. That's why a-amusement has no ads, no data selling, and no engagement traps.
      </p>
    </div>
    <div class="mission-values">
      <div class="value-row">
        <div class="value-icon">🌐</div>
        <div class="value-text">
          <h4>Open to read</h4>
          <p>The source code is public on GitHub, so anyone can read how the site works, run it, or copy it for their own community.</p>
        </div>
      </div>
      <div class="value-row">
        <div class="value-icon">🔒</div>
        <div class="value-text">
          <h4>Private by default</h4>
          <p>Your data is yours. We don't sell it, profile you, or monetise your attention.</p>
        </div>
      </div>
      <div class="value-row">
        <div class="value-icon">⚖️</div>
        <div class="value-text">
          <h4>Safe for everyone</h4>
          <p>Admins and moderators can remove any post. Posts and comments have length limits, and there is no ranking system deciding who sees you.</p>
        </div>
      </div>
      <div class="value-row">
        <div class="value-icon">🎮</div>
        <div class="value-text">
          <h4>Free to join</h4>
          <p>All you need is a username, an email address and a password. No phone number and no invite code.</p>
        </div>
      </div>
    </div>
  </div>
</div>

<div class="divider"></div>

<!-- THE ONELYTE ASSOCIATION -->
<div class="container">
  <div class="assoc-hero">
    <div class="assoc-hero-text">
      <div class="eyebrow">Parent organisation</div>
      <h2>The OneLyte Association</h2>
      <p>
        The OneLyte Association is a digital media and rights advocacy group that builds and supports projects at the intersection of community, creativity, and a fair internet. a-amusement is one of its flagship projects.
      </p>
      <p>
        The Association's work spans social platforms, music distribution, and transparency advocacy — united by the belief that digital spaces should serve the people who use them, not the other way around.
      </p>
    </div>
    <div class="assoc-monogram" aria-hidden="true">OL</div>
  </div>

  <p class="section-label" style="margin-top:3.5rem;">Projects under The OneLyte Association</p>
  <h2 class="section-title">One organisation, three projects</h2>

  <div class="org-grid">

    <!-- a-amusement -->
    <div class="org-card card-aa">
      <div class="org-card-icon">💬</div>
      <div class="org-card-meta">
        <p class="org-card-label">Social platform</p>
        <h3>a-amusement</h3>
        <p>A photo and text social space built for real communities. Post, comment and like — with no ads and no ranking.</p>
      </div>
      <span class="org-card-tag">You're here</span>
    </div>

    <!-- Nightedge Recordings -->
    <div class="org-card card-nr">
      <div class="org-card-icon">🎵</div>
      <div class="org-card-meta">
        <p class="org-card-label">Music distribution</p>
        <h3>Nightedge Recordings</h3>
        <p>A music distribution label under The OneLyte Association, helping artists get their work onto streaming platforms and into listeners' hands — with fair terms and artist-first values.</p>
      </div>
      <span class="org-card-tag">Music</span>
    </div>

    <!-- Team ElectroLiner -->
    <div class="org-card card-tel">
      <div class="org-card-icon">🔍</div>
      <div class="org-card-meta">
        <p class="org-card-label">Transparency group</p>
        <h3>Team ElectroLiner</h3>
        <p>The Association's transparency and accountability arm — investigating, documenting, and publishing findings to keep digital platforms and online organisations honest and accountable to their users.</p>
      </div>
      <span class="org-card-tag">Transparency</span>
    </div>

  </div>
</div>

<div class="divider"></div>

<!-- CTA -->
<div class="container">
  <div class="cta-section">
    <h2>Come be part of it</h2>
    <p>a-amusement is free. Create an account and post something.</p>
    <div class="cta-actions">
      ${cta}
    </div>
  </div>
</div>

<footer>
  <p>© ${new Date().getUTCFullYear()} a-amusement &nbsp;·&nbsp; Part of <strong>The OneLyte Association</strong> &nbsp;·&nbsp; <a href="/">Home</a> &nbsp;·&nbsp; <a href="/about">About</a></p>
</footer>

` +
    pageEnd()
  );
}
