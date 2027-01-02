(function () {
  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') : '';
  }

  function navStart() {
    if (window.AAmusementNav) window.AAmusementNav.start();
  }

  function navStop() {
    if (window.AAmusementNav) window.AAmusementNav.stop();
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.idleLabel) {
        button.dataset.idleLabel = button.textContent;
      }
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = label || 'Loading…';
    } else {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      if (button.dataset.idleLabel) {
        button.textContent = button.dataset.idleLabel;
        delete button.dataset.idleLabel;
      }
    }
  }

  async function api(url, options) {
    const opts = Object.assign({}, options, {
      headers: Object.assign({}, (options && options.headers) || {}, {
        'X-CSRF-Token': csrfToken(),
      }),
    });
    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || 'Request failed');
    }
    return data;
  }

  function updateCount(btn, value) {
    const count = btn.querySelector('.count');
    if (count) {
      count.textContent = String(value);
    }
  }

  function avatarHtml(url) {
    if (!url || url.indexOf('default-avatar.svg') !== -1) {
      return '<svg class="avatar" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="var(--surface-2)"/><circle cx="32" cy="26" r="10" fill="var(--muted)"/><ellipse cx="32" cy="50" rx="18" ry="12" fill="var(--muted)"/></svg>';
    }
    return '<img src="' + escapeHtml(url) + '" alt="" class="avatar">';
  }

  const VERIFIED_BADGE = '<span class="verified-badge" role="img" aria-label="Verified account" title="Verified account"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="#1d9bf0"/><path fill="#fff" d="m10.7 15.6-3.3-3.3 1.5-1.5 1.8 1.8 4.4-4.4 1.5 1.5-5.9 5.9z"/></svg></span>';
  const STAFF_BADGE = '<span class="verified-badge verified-badge-staff" role="img" aria-label="Verified staff account" title="Verified staff account"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="10" fill="#8b5cf6"/><path fill="#fff" d="m10.7 15.6-3.3-3.3 1.5-1.5 1.8 1.8 4.4-4.4 1.5 1.5-5.9 5.9z"/></svg></span>';

  function badgeFor(user) {
    if (!user) return '';
    if (user.role === 'admin') return STAFF_BADGE;
    return user.verified ? VERIFIED_BADGE : '';
  }

  function renderComment(comment) {
    const el = document.createElement('div');
    el.className = 'comment-item';
    const id = Number(comment.id || 0);
    let actions = '';
    if (id) {
      if (comment.can_delete) {
        actions += '<button type="button" class="comment-action delete-comment" data-comment-id="' + id + '">Delete</button>';
      }
      if (comment.can_report) {
        actions += '<button type="button" class="comment-action report-comment" data-comment-id="' + id + '">Report</button>';
      }
    }
    el.innerHTML = `
      ${avatarHtml(comment.avatar_url)}
      <div class="comment-body">
        <strong>${escapeHtml(comment.display_name || comment.username)}</strong>${badgeFor(comment)}
        <span class="muted">@${escapeHtml(comment.username)} · ${escapeHtml(comment.time_ago)}</span>
        <p>${escapeHtml(comment.content).replace(/\n/g, '<br>')}</p>
        ${actions ? '<div class="comment-actions">' + actions + '</div>' : ''}
      </div>
    `;
    return el;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setupNotifications() {
    const bell = document.querySelector('.notif-bell');
    if (!bell) return;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // The bell and page alerts still work without the service worker.
      });
    }

    const countEl = bell.querySelector('.notif-count');
    const panel = document.createElement('div');
    panel.className = 'notif-panel hidden';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Notifications');
    panel.innerHTML = `
      <div class="notif-head">
        <h2>Notifications</h2>
        <button type="button" class="btn btn-ghost btn-sm notif-mark-all">Mark all read</button>
      </div>
      <div class="notif-alerts"></div>
      <div class="notif-list"></div>
    `;
    document.body.appendChild(panel);

    const listEl = panel.querySelector('.notif-list');
    const alertsEl = panel.querySelector('.notif-alerts');
    const markAllBtn = panel.querySelector('.notif-mark-all');

    let items = [];
    let lastId = 0;
    let toastTimer = null;

    function setUnread(value) {
      const n = Math.max(0, Number(value) || 0);
      countEl.textContent = n > 99 ? '99+' : String(n);
      countEl.hidden = n === 0;
      bell.classList.toggle('has-unread', n > 0);
    }

    function updateAlertsButton() {
      if (!('Notification' in window)) {
        alertsEl.innerHTML = '';
        return;
      }
      const state = Notification.permission;
      if (state === 'granted') {
        alertsEl.innerHTML = '<span class="notif-alert-state">Browser alerts are on.</span>';
        return;
      }
      if (state === 'denied') {
        alertsEl.innerHTML = '<span class="notif-alert-state">Browser alerts are blocked in this browser.</span>';
        return;
      }
      alertsEl.innerHTML = '<button type="button" class="btn btn-ghost btn-sm notif-ask">Turn on browser alerts</button>';
      const ask = alertsEl.querySelector('.notif-ask');
      if (ask) {
        ask.addEventListener('click', async () => {
          try {
            await Notification.requestPermission();
          } catch (err) {
            // Older browsers use a callback only.
          }
          updateAlertsButton();
        });
      }
    }

    function notificationHeading(n) {
      const name = n.actor.display_name || n.actor.username;
      if (n.kind === 'like') return `${name} liked your post`;
      if (n.kind === 'comment') return `${name} commented on your post`;
      return `New post from ${name}`;
    }

    function notificationBody(n) {
      if (n.kind === 'comment') {
        return (n.comment && n.comment.content) || 'Tap to see the comment';
      }
      const postText = (n.post && n.post.content) || '';
      if (n.kind === 'like') return postText || 'Tap to see your post';
      return postText || 'Shared a photo';
    }

    function notificationText(n) {
      const postText = (n.post && n.post.content) || '';
      if (n.kind === 'like') return postText ? `Liked your post: ${postText}` : 'Liked your post';
      if (n.kind === 'comment') {
        const commentText = (n.comment && n.comment.content) || '';
        return commentText ? `Commented: ${commentText}` : 'Commented on your post';
      }
      return postText || 'Shared a photo';
    }

    function renderList() {
      if (!items.length) {
        listEl.innerHTML = '<p class="notif-empty">No notifications yet. Likes, comments and new posts will show here.</p>';
        markAllBtn.disabled = true;
        return;
      }
      markAllBtn.disabled = false;
      listEl.innerHTML = items
        .map((n) => {
          const name = n.actor.display_name || n.actor.username;
          const text = notificationText(n);
          const href = escapeHtml(n.post.url);
          return `<a class="notif-item${n.read ? '' : ' unread'}" href="${href}" data-notif-id="${Number(n.id)}">
        ${avatarHtml(n.actor.avatar_url)}
        <span class="notif-item-body">
            <span class="notif-item-meta"><strong>${escapeHtml(name)}</strong>${badgeFor(n.actor)} · ${escapeHtml(n.time_ago || '')}</span>
            <span class="notif-item-text">${escapeHtml(text.length > 90 ? text.slice(0, 90) + '…' : text)}</span>
        </span>
      </a>`;
        })
        .join('');
    }

    function showToast(n) {
      document.querySelectorAll('.notif-toast').forEach((el) => el.remove());
      const toast = document.createElement('a');
      toast.className = 'notif-toast';
      toast.href = n.post.url;
      toast.innerHTML = `<strong>${escapeHtml(notificationHeading(n))}</strong><span>${escapeHtml(notificationBody(n).slice(0, 80))}</span>`;
      toast.addEventListener('click', async (event) => {
        event.preventDefault();
        await markRead(n);
        navStart();
        window.location.href = n.post.url;
      });
      document.body.appendChild(toast);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toast.remove(), 7000);
    }

    function pushNotify(n) {
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      try {
        const note = new Notification(notificationHeading(n), {
          body: notificationBody(n).slice(0, 120),
          icon: '/assets/img/logo.svg',
          tag: 'aa-notif-' + Number(n.id),
        });
        note.onclick = async () => {
          window.focus();
          await markRead(n);
          navStart();
          window.location.href = n.post.url;
        };
      } catch (err) {
        // The bell and toast still update when the browser blocks page notifications.
      }
    }

    async function markRead(notification) {
      if (notification.read) return;
      try {
        const data = await api('/api/notifications.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'mark_read', id: notification.id }),
        });
        notification.read = true;
        setUnread(data.unread);
        renderList();
      } catch (err) {
        // Keep the link working even when the mark fails.
      }
    }

    async function refresh(after, announce) {
      try {
        const query = after > 0 ? `?after=${Number(after)}&limit=20` : '?limit=20';
        const data = await api('/api/notifications.php' + query);
        setUnread(data.unread);
        const fresh = Array.isArray(data.notifications) ? data.notifications : [];
        if (after > 0) {
          if (fresh.length) {
            items = fresh.concat(items).slice(0, 20);
            renderList();
            if (announce) {
              fresh.slice().reverse().forEach(pushNotify);
              showToast(fresh[0]);
            }
          }
          lastId = Math.max(lastId, Number(data.latest_id) || 0);
        } else {
          items = fresh;
          lastId = Number(data.latest_id) || 0;
          renderList();
        }
      } catch (err) {
        // A failed poll is quiet; the next poll tries again.
      }
    }

    bell.addEventListener('click', (event) => {
      event.stopPropagation();
      const opening = panel.classList.contains('hidden');
      panel.classList.toggle('hidden');
      bell.setAttribute('aria-expanded', opening ? 'true' : 'false');
      if (opening) refresh(0, false);
    });

    panel.addEventListener('click', (event) => {
      event.stopPropagation();
    });

    document.addEventListener('click', () => {
      if (!panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        bell.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        bell.setAttribute('aria-expanded', 'false');
      }
    });

    listEl.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('.notif-item') : null;
      if (!link) return;
      event.preventDefault();
      const id = Number(link.dataset.notifId || 0);
      const item = items.find((n) => Number(n.id) === id);
      if (item) markRead(item);
      navStart();
      window.location.href = link.getAttribute('href') || '/home';
    });

    markAllBtn.addEventListener('click', async () => {
      try {
        const data = await api('/api/notifications.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'mark_all' }),
        });
        items = items.map((n) => Object.assign({}, n, { read: true }));
        setUnread(data.unread);
        renderList();
      } catch (err) {
        alert(err.message);
      }
    });

    updateAlertsButton();
    renderList();
    refresh(0, false);

    setInterval(() => {
      if (document.visibilityState === 'visible') {
        refresh(lastId, true);
      }
    }, 15000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        refresh(lastId, true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const composeForm = document.getElementById('compose-form');
    const previewWrap = document.getElementById('compose-preview');
    const imageInput = document.getElementById('post-image');

    if (imageInput && previewWrap) {
      imageInput.addEventListener('change', () => {
        previewWrap.innerHTML = '';
        const file = imageInput.files && imageInput.files[0];
        if (!file) {
          previewWrap.classList.add('hidden');
          return;
        }
        const img = document.createElement('img');
        img.src = URL.createObjectURL(file);
        img.alt = 'Preview';
        previewWrap.appendChild(img);
        previewWrap.classList.remove('hidden');
      });
    }

    if (composeForm) {
      composeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (composeForm.classList.contains('is-posting')) return;
        const formData = new FormData(composeForm);
        const submitBtn = composeForm.querySelector('button[type="submit"]');
        const card = composeForm.closest('.compose-card');
        composeForm.classList.add('is-posting');
        composeForm.setAttribute('aria-busy', 'true');
        if (card) card.classList.add('is-posting');
        setBusy(submitBtn, true, 'Posting…');
        navStart();
        try {
          await api('/api/posts.php', { method: 'POST', body: formData });
          window.location.href = '/home';
        } catch (err) {
          composeForm.classList.remove('is-posting');
          composeForm.removeAttribute('aria-busy');
          if (card) card.classList.remove('is-posting');
          setBusy(submitBtn, false);
          navStop();
          alert(err.message);
        }
      });
    }

    // Bound again for cards added later by "Load older posts".
    function bindPostActions(root) {
      root.querySelectorAll('.like-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const postId = btn.dataset.postId;
          try {
            const data = await api('/api/like.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId) }),
            });
            document.querySelectorAll(`.like-btn[data-post-id="${postId}"]`).forEach((other) => {
              other.classList.toggle('active', data.liked);
              updateCount(other, data.likes);
            });
          } catch (err) {
            alert(err.message);
          }
        });
      });

      root.querySelectorAll('.repost-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const postId = btn.dataset.postId;
          try {
            const data = await api('/api/repost.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId) }),
            });
            document.querySelectorAll(`.repost-btn[data-post-id="${postId}"]`).forEach((other) => {
              other.classList.toggle('active', data.reposted);
              updateCount(other, data.reposts);
            });
          } catch (err) {
            alert(err.message);
          }
        });
      });

      root.querySelectorAll('.comment-toggle').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const postId = btn.dataset.postId;
          const card = btn.closest('.post-card');
          const panel = card ? card.querySelector('.comments-panel') : document.querySelector(`.comments-panel[data-post-id="${postId}"]`);
          if (!panel) return;
          const opening = panel.classList.contains('hidden');
          panel.classList.toggle('hidden');
          if (opening) {
            const list = panel.querySelector('.comments-list');
            list.innerHTML = '<p class="muted">Loading...</p>';
            try {
              const data = await api(`/api/comments.php?post_id=${postId}`);
              list.innerHTML = '';
              if (!data.comments.length) {
                list.innerHTML = '<p class="muted">No comments yet.</p>';
              } else {
                data.comments.forEach((comment) => list.appendChild(renderComment(comment)));
              }
            } catch (err) {
              list.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
            }
          }
        });
      });

      root.querySelectorAll('.comment-form').forEach((form) => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          if (form.classList.contains('is-posting')) return;
          const postId = form.dataset.postId;
          const textarea = form.querySelector('textarea');
          const content = textarea.value.trim();
          if (!content) return;
          const submitBtn = form.querySelector('button[type="submit"]');
          form.classList.add('is-posting');
          form.setAttribute('aria-busy', 'true');
          setBusy(submitBtn, true, 'Posting…');
          try {
            const data = await api('/api/comments.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId), content }),
            });
            textarea.value = '';
            const panel = form.closest('.comments-panel');
            const list = panel.querySelector('.comments-list');
            if (list.querySelector('.muted')) {
              list.innerHTML = '';
            }
            list.appendChild(renderComment(data.comment));
            const card = form.closest('.post-card');
            const toggle = (card || document).querySelector(`.comment-toggle[data-post-id="${postId}"] .count`);
            if (toggle) {
              toggle.textContent = String(data.comments);
            }
          } catch (err) {
            alert(err.message);
          } finally {
            form.classList.remove('is-posting');
            form.removeAttribute('aria-busy');
            setBusy(submitBtn, false);
          }
        });
      });

      root.querySelectorAll('.report-post').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const postId = btn.dataset.postId;
          const reason = prompt('Why do you report this post? (optional)');
          if (reason === null) return;
          try {
            const data = await api('/api/report.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId), reason }),
            });
            btn.disabled = true;
            btn.classList.add('reported');
            alert(data.message || 'Thank you. A moderator will look at it.');
          } catch (err) {
            alert(err.message);
          }
        });
      });

      root.querySelectorAll('.delete-post').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this post?')) return;
          const postId = btn.dataset.postId;
          try {
            await api('/api/delete-post.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId) }),
            });
            if (window.location.pathname === '/post.php') {
              navStart();
              window.location.href = '/home';
              return;
            }
            btn.closest('.post-card')?.remove();
          } catch (err) {
            alert(err.message);
          }
        });
      });
    }

    // Comments are drawn after the page loads, so one listener handles their buttons.
    document.addEventListener('click', async (event) => {
      const target = event.target instanceof Element ? event.target.closest('.delete-comment, .report-comment') : null;
      if (!target) return;
      const commentId = Number(target.dataset.commentId || 0);
      if (!commentId) return;

      if (target.classList.contains('report-comment')) {
        const reason = prompt('Why do you report this comment? (optional)');
        if (reason === null) return;
        try {
          const data = await api('/api/report.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ comment_id: commentId, reason }),
          });
          target.disabled = true;
          target.textContent = 'Reported';
          alert(data.message || 'Thank you. A moderator will look at it.');
        } catch (err) {
          alert(err.message);
        }
        return;
      }

      if (!confirm('Delete this comment?')) return;
      const panel = target.closest('.comments-panel');
      const postId = panel ? panel.dataset.postId : '';
      try {
        const data = await api('/api/delete-comment.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ comment_id: commentId }),
        });
        const item = target.closest('.comment-item');
        if (item) item.remove();
        if (panel) {
          const list = panel.querySelector('.comments-list');
          if (list && !list.querySelector('.comment-item')) {
            list.innerHTML = '<p class="muted">No comments yet.</p>';
          }
          const card = panel ? panel.closest('.post-card') : null;
          const count = (card || document).querySelector(`.comment-toggle[data-post-id="${postId}"] .count`);
          if (count && typeof data.comments === 'number') {
            count.textContent = String(data.comments);
          }
        }
      } catch (err) {
        alert(err.message);
      }
    });

    // Follow or unfollow an account from a profile page.
    document.addEventListener('click', async (event) => {
      const btn = event.target instanceof Element ? event.target.closest('.follow-btn') : null;
      if (!btn || btn.disabled) return;
      event.preventDefault();
      const username = btn.dataset.username || '';
      if (!username) return;
      btn.disabled = true;
      try {
        const data = await api('/api/follow.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        });
        const following = Boolean(data.following);
        btn.dataset.following = following ? '1' : '0';
        btn.setAttribute('aria-pressed', following ? 'true' : 'false');
        btn.classList.toggle('btn-primary', !following);
        btn.classList.toggle('btn-ghost', following);
        btn.classList.toggle('is-following', following);
        btn.textContent = following ? 'Following' : 'Follow';
        document.querySelectorAll('[data-followers-count]').forEach((el) => {
          el.textContent = String(data.followers);
        });
      } catch (err) {
        alert(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Block or mute an account from a profile or settings page.
    document.addEventListener('click', async (event) => {
      const btn = event.target instanceof Element ? event.target.closest('.block-btn, .mute-btn') : null;
      if (!btn || btn.disabled) return;
      event.preventDefault();
      const isBlock = btn.classList.contains('block-btn');
      const kind = isBlock ? 'block' : 'mute';
      const username = btn.dataset.username || '';
      if (!username) return;
      btn.disabled = true;
      try {
        const data = await api('/api/' + kind + '.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username }),
        });
        const active = Boolean(isBlock ? data.blocked : data.muted);
        btn.dataset[isBlock ? 'blocking' : 'muted'] = active ? '1' : '0';
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.classList.toggle(isBlock ? 'is-blocking' : 'is-muted', active);
        btn.textContent = isBlock ? (active ? 'Unblock' : 'Block') : (active ? 'Unmute' : 'Mute');
        if (btn.dataset.removeRow === '1') {
          const row = btn.closest('.relation-row');
          const list = row ? row.parentNode : null;
          if (row) row.remove();
          if (list && !list.querySelector('.relation-row')) {
            const p = document.createElement('p');
            p.className = 'muted relation-empty';
            p.textContent = isBlock ? 'No blocked accounts.' : 'No muted accounts.';
            list.appendChild(p);
          }
        } else if (btn.dataset.reload === '1') {
          navStart();
          window.location.reload();
          return;
        }
      } catch (err) {
        alert(err.message);
      } finally {
        btn.disabled = false;
      }
    });

    // Open a post page when a post is clicked. Buttons, links, forms and the comments stay as they are.
    document.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (target.closest('a, button, input, textarea, select, label, form, .comments-panel')) return;
      const selection = window.getSelection ? String(window.getSelection()) : '';
      if (selection) return;
      const quote = target.closest('.quote-card');
      if (quote && quote.closest('.compose-quote')) return;
      const card = quote ? null : target.closest('.post-card');
      const id = quote ? quote.dataset.quoteId : card ? card.dataset.postId : '';
      if (!id) return;
      const url = '/post.php?id=' + encodeURIComponent(id);
      if (window.location.pathname + window.location.search === url) return;
      navStart();
      window.location.href = url;
    });

    // A page can come back from the browser cache in the middle of a post. Reset it.
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return;
      document.querySelectorAll('.is-posting').forEach((el) => el.classList.remove('is-posting'));
      document.querySelectorAll('[aria-busy="true"]').forEach((el) => el.removeAttribute('aria-busy'));
      document.querySelectorAll('button[data-idle-label]').forEach((btn) => {
        btn.disabled = false;
        btn.textContent = btn.dataset.idleLabel;
        delete btn.dataset.idleLabel;
      });
      navStop();
    });

    setupNotifications();
    bindPostActions(document);

    const loadMore = document.getElementById('load-more');
    let olderPromise = null;

    async function fetchOlderPage() {
      if (!loadMore || !loadMore.isConnected) return false;
      const cursor = loadMore.dataset.cursor || '';
      const user = loadMore.dataset.user || '';
      const wrap = loadMore.closest('.load-more-wrap');
      if (!wrap || !cursor) return false;
      loadMore.disabled = true;
      let added = false;
      try {
        const url = `/api/feed.php?before=${encodeURIComponent(cursor)}` + (user ? `&user=${encodeURIComponent(user)}` : '');
        const data = await api(url);
        const holder = document.createElement('div');
        holder.innerHTML = data.html;
        [...holder.children].forEach((card) => {
          wrap.parentNode.insertBefore(card, wrap);
          bindPostActions(card);
          added = true;
        });
        // Stop when the server says there is no more, or when the cursor did not move.
        if (data.has_more && data.next_cursor && data.next_cursor !== cursor) {
          loadMore.dataset.cursor = data.next_cursor;
          loadMore.disabled = false;
        } else {
          wrap.remove();
        }
      } catch (err) {
        loadMore.disabled = false;
        throw err;
      }
      return added;
    }

    function loadOlderPage() {
      if (!olderPromise) {
        olderPromise = fetchOlderPage().finally(() => {
          olderPromise = null;
        });
      }
      return olderPromise;
    }

    if (loadMore) {
      loadMore.addEventListener('click', async () => {
        try {
          await loadOlderPage();
        } catch (err) {
          alert(err.message);
        }
      });
    }

    // Open a /home#post-N link when the post is on an older feed page.
    let hashLoad = 0;

    function findHashPost(id) {
      return document.getElementById('post-' + id);
    }

    function postIsNewerThanFeed(id) {
      const first = document.querySelector('.post-card[data-post-id]');
      return Boolean(first && Number(id) > Number(first.dataset.postId));
    }

    async function openHashPost() {
      if (window.location.pathname !== '/home') return;
      const match = /^#post-(\d+)$/.exec(window.location.hash || '');
      if (!match) return;
      const run = ++hashLoad;
      while (!findHashPost(match[1]) && run === hashLoad) {
        let added = false;
        try {
          added = await loadOlderPage();
        } catch (err) {
          return;
        }
        if (!added) return;
      }
      const post = findHashPost(match[1]);
      if (post && run === hashLoad) {
        post.scrollIntoView({ block: 'center' });
      }
    }

    window.addEventListener('hashchange', () => {
      // A post added after the feed loaded is not on the page yet. Reload to get it.
      const match = /^#post-(\d+)$/.exec(window.location.hash || '');
      if (match && !findHashPost(match[1]) && postIsNewerThanFeed(match[1])) {
        navStart();
        window.location.reload();
        return;
      }
      openHashPost();
    });
    openHashPost();

    // On a narrow screen the welcome card sits above the feed. Slide it away after a short scroll.
    const welcomeCard = document.querySelector('.welcome-card');
    if (welcomeCard) {
      const shell = welcomeCard.closest('.page-shell');
      const narrow = window.matchMedia('(max-width: 960px)');
      let stowed = false;
      const applyStow = (hide) => {
        if (hide === stowed) {
          return;
        }
        stowed = hide;
        if (hide) {
          // Pin the real height first, so the box can animate down to 0.
          welcomeCard.style.height = welcomeCard.offsetHeight + 'px';
          welcomeCard.classList.add('is-stowed');
          if (shell) {
            shell.classList.add('welcome-stowed');
          }
          requestAnimationFrame(() => {
            welcomeCard.style.height = '0px';
          });
        } else {
          welcomeCard.classList.remove('is-stowed');
          if (shell) {
            shell.classList.remove('welcome-stowed');
          }
          welcomeCard.style.height = '';
          const full = welcomeCard.offsetHeight;
          welcomeCard.style.height = '0px';
          void welcomeCard.offsetHeight;
          welcomeCard.style.height = full + 'px';
        }
      };
      welcomeCard.addEventListener('transitionend', (event) => {
        if (event.propertyName === 'height' && !stowed) {
          welcomeCard.style.height = '';
        }
      });
      const syncWelcome = () => {
        const limit = stowed ? 40 : 80;
        applyStow(narrow.matches && window.scrollY > limit);
      };
      window.addEventListener('scroll', syncWelcome, { passive: true });
      narrow.addEventListener('change', syncWelcome);
      syncWelcome();
    }
  });
})();
