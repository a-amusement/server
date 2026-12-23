// Cards in the "What you can do" grid on the landing page.
// The Admin page can add, edit, hide and delete them. The defaults match the
// cards that used to be written in the page code.

export const DEFAULT_CARDS = [
  {
    icon: '📷',
    title: 'Text and photo posts',
    body: 'Write up to 2000 characters. Add a JPEG, PNG, GIF or WebP photo up to 5 MB. A photo on its own is fine too.',
  },
  {
    icon: '💬',
    title: 'Comments',
    body: 'Reply under a post with up to 500 characters. Comments show in the order they were written.',
  },
  {
    icon: '♥',
    title: 'Likes',
    body: 'One like per person per post. Tap again to take it back. Each post shows its like count.',
  },
  {
    icon: '📈',
    title: 'Trends',
    body: 'Hashtags and topics in new posts build the trends list. Open a trend to see the posts about it.',
  },
  {
    icon: '👤',
    title: 'Your profile',
    body: 'Set a display name, a short bio and an avatar. Your profile page lists your posts.',
  },
  {
    icon: '🌗',
    title: 'Light and dark',
    body: 'Pick light, dark or your system setting. The site keeps your choice on your account.',
  },
  {
    icon: '🛡️',
    title: 'Moderators',
    body: 'Admins and moderators can delete posts and comments. Users can report content, and admins can suspend accounts. The feed shows new posts first, with no ranking.',
  },
];

const MAX_ICON = 8;
const MAX_TITLE = 80;
const MAX_BODY = 300;

export function defaultCards() {
  return DEFAULT_CARDS.map((card, index) => ({
    id: 0,
    icon: card.icon,
    title: card.title,
    body: card.body,
    sort_order: (index + 1) * 10,
    visible: true,
  }));
}

/** All cards, or only the shown cards for the landing page. */
export async function listCards(env, { visibleOnly = false } = {}) {
  const where = visibleOnly ? 'WHERE visible = 1' : '';
  const { results } = await env.DB.prepare(
    `SELECT id, icon, title, body, sort_order, visible, created_at, updated_at
     FROM cards ${where}
     ORDER BY sort_order ASC, id ASC`
  ).all();

  return (results || []).map((row) => ({
    id: Number(row.id),
    icon: row.icon || '',
    title: row.title || '',
    body: row.body || '',
    sort_order: Number(row.sort_order) || 0,
    visible: Boolean(Number(row.visible)),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

/** The values typed in a card form, for a second try after an error. */
export function rawCard(form) {
  return {
    icon: String(form.get('icon') || ''),
    title: String(form.get('title') || ''),
    body: String(form.get('body') || ''),
    sort_order: String(form.get('sort_order') ?? ''),
    visible: Boolean(form.get('visible')),
  };
}

/** Check a card form. Returns { card } or { error }. */
export function cleanCardInput(form) {
  const icon = String(form.get('icon') || '').trim();
  const title = String(form.get('title') || '').replace(/\s+/g, ' ').trim();
  const body = String(form.get('body') || '').trim();
  const orderRaw = String(form.get('sort_order') ?? '').trim();
  const order = orderRaw === '' ? 100 : Number(orderRaw);
  const visible = Boolean(form.get('visible'));

  if ([...icon].length > MAX_ICON) {
    return { error: `Icon is too long (max ${MAX_ICON} characters).` };
  }
  if (title === '') {
    return { error: 'Add a card title.' };
  }
  if ([...title].length > MAX_TITLE) {
    return { error: `Card title is too long (max ${MAX_TITLE} characters).` };
  }
  if ([...body].length > MAX_BODY) {
    return { error: `Card text is too long (max ${MAX_BODY} characters).` };
  }
  if (!Number.isFinite(order) || order < 0 || order > 9999 || Math.trunc(order) !== order) {
    return { error: 'Order must be a whole number from 0 to 9999.' };
  }

  return { card: { icon, title, body, sort_order: order, visible } };
}
