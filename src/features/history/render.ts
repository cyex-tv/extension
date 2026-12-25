// History lines as Twitch-shaped chat lines: the same hooks Twitch's own lines have (the
// message target, the name, the body), so the app draws our emotes, badges and paints on them
// like on any line, and Twitch's own styles give them its look. Every string goes in with
// textContent; Twitch emotes are pictures from Twitch's own CDN by checked ID. Each line carries
// `data-cyextv-history`, which makes it count like the backlog at load: no chime, no mentions
// list, no notification, no repeat counting.
import type { DeletedStyle } from '../../settings';
import { type HistoryLine, clean, fragments } from './irc';

export const HISTORY_CLASS = 'cyextv-history';

export const HISTORY_CSS = `
.${HISTORY_CLASS} { padding: 4px 0 2px; }
.${HISTORY_CLASS}-head, .${HISTORY_CLASS}-foot { display: flex; align-items: center; gap: 8px; padding: 2px 20px; color: color-mix(in srgb, currentColor 62%, transparent); font-size: 12px; line-height: 18px; }
.${HISTORY_CLASS}-head{flex-wrap:wrap}
.${HISTORY_CLASS}-head button{flex-basis:100%;font:600 12px/18px Inter,system-ui,sans-serif;color:inherit;text-decoration:underline;border-radius:var(--cx-r-c);cursor:pointer}
.${HISTORY_CLASS}-head button:not(:disabled):hover{background:color-mix(in srgb,currentColor 12%,transparent)}
.${HISTORY_CLASS}-head button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.${HISTORY_CLASS}-head button:active{opacity:.6}
.${HISTORY_CLASS}[data-needs-history] .${HISTORY_CLASS}-head button{flex-basis:auto}
.${HISTORY_CLASS}-head button:disabled{text-decoration:none;cursor:default}
.${HISTORY_CLASS}-foot::before, .${HISTORY_CLASS}-foot::after { content: ''; flex: 1; border-top: 1px solid color-mix(in srgb, currentColor 22%, transparent); }
.${HISTORY_CLASS} [data-cyextv-history] { opacity: .62; padding: 4px 20px; overflow-wrap: anywhere; }
.${HISTORY_CLASS} [data-cyextv-history]:hover, .${HISTORY_CLASS} [data-cyextv-history]:focus-within { opacity: .9; }
.${HISTORY_CLASS} [data-cyextv-history][data-deleted] [data-a-target="chat-line-message-body"] { text-decoration: line-through; }
.${HISTORY_CLASS} [data-cyextv-history][data-deleted='faded'] [data-a-target="chat-line-message-body"] { text-decoration: none; opacity: .5; }
.${HISTORY_CLASS} .${HISTORY_CLASS}-reply, .${HISTORY_CLASS} .${HISTORY_CLASS}-notice { display: block; font-size: 12px; color: color-mix(in srgb, currentColor 70%, transparent); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.${HISTORY_CLASS} .${HISTORY_CLASS}-emote { display: inline-block; height: 28px; width: auto; margin: -5px 0; vertical-align: middle; }
.${HISTORY_CLASS} .${HISTORY_CLASS}-action [data-a-target="chat-line-message-body"] { font-style: italic; }
`;

const span = (doc: Document, className: string, text?: string) => {
  const s = doc.createElement('span');
  if (className) s.className = className;
  if (text !== undefined) s.textContent = text;
  return s;
};

const time = (at: number) => {
  if (!at) return '';
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** One history line as an element, or null when it shouldn't show (deleted, with deleted messages hidden). */
export function lineElement(doc: Document, l: HistoryLine, deleted: DeletedStyle): HTMLElement | null {
  if (l.deleted && deleted === 'hidden') return null;
  const row = doc.createElement('div');
  row.className = `chat-line__message${l.action ? ` ${HISTORY_CLASS}-action` : ''}`;
  row.setAttribute('data-cyextv-history', '');
  if (l.id) row.setAttribute('data-cyextv-history-id', l.id);
  if (l.deleted) row.setAttribute('data-deleted', deleted === 'faded' ? 'faded' : 'strike');
  if (l.at) row.title = `Earlier message, ${time(l.at)}`;
  if (l.reply) row.append(span(doc, l.kind === 'notice' ? `${HISTORY_CLASS}-notice` : `${HISTORY_CLASS}-reply`, l.reply.login ? `Replying to @${l.reply.login}: ${clean(l.reply.text)}` : clean(l.reply.text)));
  if (l.kind === 'notice' && !l.text) return row;
  if (l.kind === 'message' || l.login) {
    // The hooks the site adapter reads, so the app treats it as a chat line.
    row.setAttribute('data-a-target', 'chat-line-message');
    row.setAttribute('data-a-user', l.login);
    if (l.userId) row.setAttribute('data-cyextv-uid', l.userId);
    const who = span(doc, 'chat-line__username-container');
    const user = span(doc, 'chat-line__username');
    const name = span(doc, 'chat-author__display-name', l.displayName.toLowerCase() === l.login ? l.displayName : l.login);
    name.setAttribute('data-a-user', l.login);
    name.dir = 'auto';
    if (l.color) name.style.color = row.dataset.cyextvChatColor = l.color;
    user.append(name);
    who.append(user);
    const sep = span(doc, '', l.action ? ' ' : ': ');
    sep.setAttribute('aria-hidden', 'true');
    row.append(who, sep);
  }
  const body = span(doc, '');
  body.setAttribute('data-a-target', 'chat-line-message-body');
  if (l.action && l.color) body.style.color = l.color;
  for (const f of fragments(l.text, l.emotes)) {
    if (f.kind === 'text') {
      body.append(span(doc, 'text-fragment', clean(f.text)));
      continue;
    }
    const img = doc.createElement('img');
    img.className = `chat-image ${HISTORY_CLASS}-emote`;
    // IDs are checked (letters, digits, _ and -) in the parser.
    img.src = `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(f.id)}/default/dark/1.0`;
    img.srcset = `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(f.id)}/default/dark/2.0 2x`;
    img.alt = f.name;
    img.title = f.name;
    img.loading = 'lazy';
    img.decoding = 'async';
    body.append(img);
  }
  row.append(body);
  return row;
}

/** The block above live chat: a head, the lines, and a "live chat" rule below them. */
export function historyBlock(doc: Document, lines: readonly HistoryLine[], channel: string, source: string, deleted: DeletedStyle): HTMLElement {
  const block = doc.createElement('div');
  block.className = HISTORY_CLASS;
  block.setAttribute('data-cyextv', '');
  block.dataset.channel = channel;
  block.setAttribute('role', 'log');
  block.setAttribute('aria-label', 'Earlier messages');
  const head = doc.createElement('div');
  head.className = `${HISTORY_CLASS}-head`;
  head.textContent = lines.length ? `Earlier messages, from ${source}` : `No earlier messages from ${source}`;
  block.append(head);
  for (const l of lines) {
    const el = lineElement(doc, l, deleted);
    if (el) block.append(el);
  }
  if (lines.length) {
    const foot = doc.createElement('div');
    foot.className = `${HISTORY_CLASS}-foot`;
    foot.textContent = 'Live chat';
    block.append(foot);
  }
  return block;
}
