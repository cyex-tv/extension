// Smaller looks for chat lines, each its own switch:
// - day separators: a thin line with the date (2026/11/30) on the first message of a new day;
// - /me style: Twitch draws /me lines in the chatter's colour; italic, both, or neither instead;
// - mention style: @mentions in the mentioned chatter's colour, or with their name paint;
// - hide shared chat: Twitch lines from the other channels of a shared chat session.
// Only our own nodes, attributes, inline custom properties and CSS: the site's text is untouched.
import { EMOTE_CLASS } from '../../chat/render';
import { swap, unswap } from '../../chat/text';
import { setFont } from '../../cosmetics/name-fonts';
import { ById } from '../by-id';
import type { MeStyle } from '../chat-settings';
import type { Feature, FeatureContext, MessageInfo } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');
/** The cyex date format: 2026/11/30. */
export const dayLabel = (d: Date) => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
};

const DAY_CLASS = 'cyextv-day';
const DAY_CSS = `.${DAY_CLASS}{display:flex;align-items:center;gap:8px;margin:6px 0 4px;color:color-mix(in srgb,currentColor 60%,transparent);font-size:.75em;font-weight:600;font-variant-numeric:tabular-nums}.${DAY_CLASS}::before,.${DAY_CLASS}::after{content:"";flex:1;border-top:1px solid color-mix(in srgb,currentColor 20%,transparent)}`;

/** The separators given, for rows the site makes anew (Kick). */
const days = new ById<string>(50);

/** A separator goes on a live line whose day isn't the last live line's. */
export function daySeparators(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let lastDay = 0;
  return {
    id: 'daySeparators',
    enabled: (s) => s.lines.daySeparators,
    start(c) {
      ctx = c;
      lastDay = 0;
      style = c.doc.createElement('style');
      style.id = 'cyextv-days';
      style.textContent = DAY_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    message(message, info) {
      if (!ctx) return;
      let label = days.get(info.id);
      if (info.at) {
        const day = dayOf(info.at);
        // The first live line only sets the day: the lines above it are from today too.
        if (lastDay && lastDay !== day) label ??= dayLabel(new Date(info.at));
        lastDay = day;
      }
      if (!label || message.querySelector(`:scope > .${DAY_CLASS}`)) return;
      days.set(info.id, label);
      const row = ctx.doc.createElement('div');
      row.className = DAY_CLASS;
      row.setAttribute('data-cyextv', '');
      row.setAttribute('role', 'separator');
      row.textContent = label;
      message.prepend(row);
    },
    stop() {
      ctx?.doc.querySelectorAll(`.${DAY_CLASS}`).forEach((n) => n.remove());
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}

const ME = 'data-cyextv-me';
export function meCss(style: MeStyle, messageSelector: string): string {
  const body = `:is(${messageSelector})[${ME}] [data-a-target="chat-line-message-body"]`;
  const italic = style === 'italic' || style === 'both' ? 'font-style:italic' : 'font-style:normal';
  const colour = style === 'colored' || style === 'both' ? '' : ';color:inherit!important';
  return `${body}{${italic}${colour}}`;
}

/** /me lines get the chosen look; "colored" is Twitch's own, so nothing runs then. */
export function meStyle(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  return {
    id: 'meStyle',
    enabled: (s) => s.lines.meStyle !== 'colored',
    start(c) {
      ctx = c;
      style = c.doc.createElement('style');
      style.id = 'cyextv-me';
      style.textContent = meCss(c.settings.lines.meStyle, c.site.messageSelector);
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    message(message) {
      if (ctx?.site.isAction?.(message)) message.setAttribute(ME, '');
    },
    stop() {
      ctx?.doc.querySelectorAll(`[${ME}]`).forEach((n) => n.removeAttribute(ME));
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}

type Look = { color: string; paint: string; filter: string; sender?: string | null };
const MENTION = 'data-cyextv-mention';
const MENTION_CSS = `[${MENTION}]{color:var(--cyextv-mc)!important}[${MENTION}="paint"]{background-image:var(--cyextv-mp);background-size:cover;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;filter:var(--cyextv-mf,none)}`;
const SEEN_MAX = 2000;

/** The colour (and paint) a name element carries inline: the site's colour, readable colours, a paint. */
export function lookOf(name: HTMLElement): Look | null {
  const color = name.style.color;
  const paint = name.dataset.cyextvPaint && name.style.backgroundImage ? name.style.backgroundImage : '';
  const filter = paint ? name.style.filter : '';
  return color || paint ? { color: color === 'transparent' ? '' : color, paint, filter } : null;
}


/** Keep native fragments and link only plain @tokens, never emote names or links. */
export function linkMentions(body: Element) {
  const doc = body.ownerDocument;
  const walker = doc.createTreeWalker(body, 4);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue?.includes('@') && !node.parentElement?.closest('a,button,[role="button"],[data-cyextv],code,.cyextv-zw')) nodes.push(node as Text);
  }
  for (const node of nodes) {
    const parts: (ChildNode | string)[] = [];
    let offset = 0;
    for (const match of node.data.matchAll(/(?:^|[\s([,>])@([a-z0-9_]{1,25})(?![\p{L}\p{N}_])/giu)) {
      const login = match[1]!;
      const end = match.index! + match[0].length;
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.cyextvAt = login.toLowerCase();
      button.textContent = '@' + login;
      parts.push(node.data.slice(offset, end - login.length - 1), button);
      offset = end;
    }
    if (offset) swap(node, ...parts, node.data.slice(offset));
  }
}

const AT = 'data-cyextv-mn';

/**
 * The @mentions in a line: the site's own, or (Kick, whose mention markup isn't known yet) plain
 * `@name` words in the text, wrapped once in a span of ours so they can take a colour.
 */
function mentionsIn(ctx: FeatureContext, message: Element, text: string): Element[] {
  if (ctx.site.mentions) {
    const found = ctx.site.mentions(message);
    if (found.length || ctx.site.platform !== 'kick') return found;
  }
  if (!text.includes('@')) return [];
  const body = ctx.site.body(message);
  if (!body) return [];
  if (!body.querySelector(`span[${AT}]`)) wrapMentions(body, ctx.site.skip);
  return [...body.querySelectorAll(`span[${AT}]`)];
}

/** Wraps plain `@name` words of the text (never inside emotes, links or buttons) in `<span data-cyextv-mn>`. */
export function wrapMentions(body: Element, skip: string) {
  const doc = body.ownerDocument;
  const walker = doc.createTreeWalker(body, 4);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (node.nodeValue?.includes('@') && !parent?.closest(`${skip},[data-cyextv],[${AT}],code,.cyextv-zw`)) nodes.push(node as Text);
  }
  for (const node of nodes) {
    const parts: (ChildNode | string)[] = [];
    let offset = 0;
    for (const match of node.data.matchAll(/(?:^|[\s([,>])(@[a-z0-9_]{1,25})(?![\p{L}\p{N}_])/giu)) {
      const word = match[1]!;
      const start = match.index! + match[0].length - word.length;
      const span = doc.createElement('span');
      span.setAttribute(AT, word.slice(1).toLowerCase());
      span.textContent = word;
      parts.push(node.data.slice(offset, start), span);
      offset = start + word.length;
    }
    if (offset) swap(node, ...parts, node.data.slice(offset));
  }
}

export function mentionStyle(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  const seen = new Map<string, Look>();
  // After the paints and readable colours: the name element carries its final look.
  const draw = (message: Element, info: MessageInfo) => {
    if (!ctx) return;
    if (!ctx.site.mentions && ctx.site.platform !== 'kick') return;
    if (ctx.site.platform === 'twitch' && info.text.includes('@')) {
      const body = ctx.site.body(message);
      if (body) linkMentions(body);
    }
    if (ctx.settings.lines.mentionStyle === 'default') return;
    const name = ctx.site.nameElement(message);
    const look = name ? lookOf(name) : null;
    if (look && info.login) {
      seen.delete(info.login);
      seen.set(info.login, { ...look, sender: info.sender });
      if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value as string);
    }
    const painted = ctx.settings.lines.mentionStyle === 'painted';
    for (const m of mentionsIn(ctx, message, info.text)) {
      const who = (m.textContent ?? '').trim().replace(/^@/, '').replace(/[^a-z0-9_]+$/i, '').toLowerCase();
      const l = seen.get(who);
      if (!l) continue;
      const el = m as HTMLElement;
      if (l.color) el.style.setProperty('--cyextv-mc', l.color);
      if (painted && l.paint) {
        el.style.setProperty('--cyextv-mp', l.paint);
        if (l.filter) el.style.setProperty('--cyextv-mf', l.filter);
        el.setAttribute(MENTION, 'paint');
      } else if (l.color) el.setAttribute(MENTION, 'color');
      const font = painted && l.sender ? ctx.nameFont?.(l.sender) : null;
      if (font && !el.hasAttribute('data-cyextv-font')) {
        // The fonts have no "@": it keeps the line's own.
        const own = ctx.doc.defaultView?.getComputedStyle(el).fontFamily;
        setFont(el, own ? `${font}, ${own}` : font);
      }
    }
  };
  return {
    id: 'mentionStyle',
    enabled: () => true,
    start(c) {
      ctx = c;
      seen.clear();
      style = c.doc.createElement('style');
      style.id = 'cyextv-mentions';
      style.textContent = MENTION_CSS + `
        button[data-cyextv-at]{appearance:none;display:inline;background:none;border:0;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer;-webkit-text-fill-color:inherit}
        button[data-cyextv-at]:is(:hover,:focus-visible){text-decoration:underline}
      `;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    message: draw,
    rewritten: draw,
    stop() {
      ctx?.doc.querySelectorAll('button[data-cyextv-at]').forEach(n => unswap(n, n.textContent ?? ''));
      ctx?.doc.querySelectorAll(`span[${AT}]`).forEach((n) => unswap(n, n.textContent ?? ''));
      ctx?.doc.querySelectorAll<HTMLElement>(`[${MENTION}]`).forEach((n) => {
        n.removeAttribute(MENTION);
        setFont(n, null);
        for (const p of ['--cyextv-mc', '--cyextv-mp', '--cyextv-mf']) n.style.removeProperty(p);
      });
      style?.remove();
      style = null;
      seen.clear();
      ctx = null;
    },
  };
}

/** A line's text as typed: our emotes count as their names, the site's pictures as their alt text. */
export function lineText(body: Element): string {
  let out = '';
  const walk = (n: Node) => {
    if (n instanceof Element && (n.classList.contains(EMOTE_CLASS) || n.classList.contains('cyextv-zw'))) out += (n as HTMLElement).dataset.text ?? '';
    else if (n instanceof Element && n.hasAttribute('data-cyextv')) return;
    else if (n instanceof HTMLImageElement) out += n.alt;
    else if (n.nodeType === 3) out += n.nodeValue ?? '';
    else n.childNodes.forEach(walk);
  };
  walk(body);
  return out.replace(/\s+/g, ' ').trim();
}

const SHARED_CSS = '[data-cyextv-shared]{display:none!important}';

/** CSS only: the page script marks the lines (Twitch), the sheet hides them. */
export function hideShared(): Feature {
  let style: HTMLStyleElement | null = null;
  return {
    id: 'hideShared',
    enabled: (s) => s.lines.hideShared,
    start(c) {
      if (c.site.platform !== 'twitch') return;
      style = c.doc.createElement('style');
      style.id = 'cyextv-shared';
      style.textContent = SHARED_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    stop() {
      style?.remove();
      style = null;
    },
  };
}
