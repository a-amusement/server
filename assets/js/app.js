(function () {
  function csrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') : '';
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

  function renderComment(comment) {
    const el = document.createElement('div');
    el.className = 'comment-item';
    el.innerHTML = `
      ${avatarHtml(comment.avatar_url)}
      <div class="comment-body">
        <strong>${escapeHtml(comment.display_name || comment.username)}</strong>
        <span class="muted">@${escapeHtml(comment.username)} · ${escapeHtml(comment.time_ago)}</span>
        <p>${escapeHtml(comment.content).replace(/\n/g, '<br>')}</p>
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
        const formData = new FormData(composeForm);
        const submitBtn = composeForm.querySelector('button[type="submit"]');
        submitBtn.disabled = true;
        try {
          await api('/api/posts.php', { method: 'POST', body: formData });
          window.location.reload();
        } catch (err) {
          alert(err.message);
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    // Bound again for cards added later by "Load older posts".
    function bindPostActions(root) {
      document.querySelectorAll('.like-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (btn.disabled) return;
          const postId = btn.dataset.postId;
          try {
            const data = await api('/api/like.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId) }),
            });
            btn.classList.toggle('active', data.liked);
            updateCount(btn, data.likes);
          } catch (err) {
            alert(err.message);
          }
        });
      });

      document.querySelectorAll('.comment-toggle').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const postId = btn.dataset.postId;
          const panel = document.querySelector(`.comments-panel[data-post-id="${postId}"]`);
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

      document.querySelectorAll('.comment-form').forEach((form) => {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const postId = form.dataset.postId;
          const textarea = form.querySelector('textarea');
          const content = textarea.value.trim();
          if (!content) return;
          const submitBtn = form.querySelector('button[type="submit"]');
          submitBtn.disabled = true;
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
            const toggle = document.querySelector(`.comment-toggle[data-post-id="${postId}"] .count`);
            if (toggle) {
              toggle.textContent = String(data.comments);
            }
          } catch (err) {
            alert(err.message);
          } finally {
            submitBtn.disabled = false;
          }
        });
      });

      document.querySelectorAll('.delete-post').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (!confirm('Delete this post?')) return;
          const postId = btn.dataset.postId;
          try {
            await api('/api/delete-post.php', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ post_id: Number(postId) }),
            });
            btn.closest('.post-card')?.remove();
          } catch (err) {
            alert(err.message);
          }
        });
      });
    }

    bindPostActions(document);

    const loadMore = document.getElementById('load-more');
    if (loadMore) {
      loadMore.addEventListener('click', async () => {
        const cursor = loadMore.dataset.cursor || '';
        const user = loadMore.dataset.user || '';
        const wrap = loadMore.closest('.load-more-wrap');
        loadMore.disabled = true;
        try {
          const url = `/api/feed.php?before=${encodeURIComponent(cursor)}` + (user ? `&user=${encodeURIComponent(user)}` : '');
          const data = await api(url);
          const holder = document.createElement('div');
          holder.innerHTML = data.html;
          [...holder.children].forEach((card) => {
            wrap.parentNode.insertBefore(card, wrap);
            bindPostActions(card);
          });
          // Stop when the server says there is no more, or when the cursor did not move.
          if (data.has_more && data.next_cursor && data.next_cursor !== cursor) {
            loadMore.dataset.cursor = data.next_cursor;
            loadMore.disabled = false;
          } else {
            wrap.remove();
          }
        } catch (err) {
          alert(err.message);
          loadMore.disabled = false;
        }
      });
    }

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
