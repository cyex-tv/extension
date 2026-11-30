// Smaller looks for chat lines, each its own switch:
// - day separators: a thin line with the date (2026/11/30) on the first message of a new day;
// - /me style: Twitch draws /me lines in the chatter's colour; italic, both, or neither instead;
// - mention style: @mentions in the mentioned chatter's colour, or with their name paint;
// - copy button: in the line's hover row, copies the text (Shift: "[14:03] Name: text");
// - hide shared chat: Twitch lines from the other channels of a shared chat session.
// Only our own nodes, attributes, inline custom properties and CSS: the site's text is untouched.
import { EMOTE_CLASS } from '../../chat/render';
import { addAction, removeActions, useActionStyles } from '../actions/row';
import type { MeStyle } from '../chat-settings';
import type { Feature, FeatureContext } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');
/** The cyex date format: 2026/11/30. */
export const dayLabel = (d: Date) => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
};

const DAY_CLASS = 'cyextv-day';
const DAY_CSS = `.${DAY_CLASS}{display:flex;align-items:center;gap:8px;margin:6px 0 4px;color:color-mix(in srgb,currentColor 60%,transparent);font-size:.75em;font-weight:600;font-variant-numeric:tabular-nums}.${DAY_CLASS}::before,.${DAY_CLASS}::after{content:"";flex:1;border-top:1px solid color-mix(in srgb,currentColor 20%,transparent)}`;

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
      if (!ctx || info.at === 0) return;
      const day = dayOf(info.at);
      const before = lastDay;
      lastDay = day;
      // The first live line only sets the day: the lines above it are from today too.
      if (!before || before === day || message.querySelector(`:scope > .${DAY_CLASS}`)) return;
      const row = ctx.doc.createElement('div');
      row.className = DAY_CLASS;
      row.setAttribute('data-cyextv', '');
      row.setAttribute('role', 'separator');
      row.textContent = dayLabel(new Date(info.at));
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

type Look = { color: string; paint: string; filter: string };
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

export function mentionStyle(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  const seen = new Map<string, Look>();
  return {
    id: 'mentionStyle',
    enabled: (s) => s.lines.mentionStyle !== 'default',
    start(c) {
      ctx = c;
      seen.clear();
      style = c.doc.createElement('style');
      style.id = 'cyextv-mentions';
      style.textContent = MENTION_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    // After the paints and readable colours: the name element carries its final look.
    message(message, info) {
      if (!ctx?.site.mentions) return;
      const name = ctx.site.nameElement(message);
      const look = name ? lookOf(name) : null;
      if (look && info.login) {
        seen.delete(info.login);
        seen.set(info.login, look);
        if (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value as string);
      }
      const painted = ctx.settings.lines.mentionStyle === 'painted';
      for (const m of ctx.site.mentions(message)) {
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
      }
    },
    stop() {
      ctx?.doc.querySelectorAll<HTMLElement>(`[${MENTION}]`).forEach((n) => {
        n.removeAttribute(MENTION);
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
    if (n instanceof Element && n.classList.contains(EMOTE_CLASS)) out += (n as HTMLElement).dataset.text ?? '';
    else if (n instanceof Element && n.hasAttribute('data-cyextv')) return;
    else if (n instanceof HTMLImageElement) out += n.alt;
    else if (n.nodeType === 3) out += n.nodeValue ?? '';
    else n.childNodes.forEach(walk);
  };
  walk(body);
  return out.replace(/\s+/g, ' ').trim();
}

/** What Shift+copy gives: `[14:03] Name: text`. */
export function fullLine(at: number, name: string, text: string): string {
  const d = new Date(at);
  return `[${pad(d.getHours())}:${pad(d.getMinutes())}] ${name}: ${text}`;
}

const COPY_ICON = 'M8 8h12v12H8zM16 8V4H4v12h4';
const DONE_ICON = 'M20 6 9 17l-5-5';

export function copyButton(): Feature {
  let ctx: FeatureContext | null = null;
  const times = new WeakMap<Element, number>();
  return {
    id: 'copyButton',
    enabled: (s) => s.lines.copyButton,
    start(c) {
      ctx = c;
      useActionStyles(c.doc, c.site.messageSelector);
    },
    message(message, info) {
      if (!ctx || !ctx.site.body(message)) return;
      times.set(message, info.at);
      const button = addAction(message, {
        id: 'copy',
        label: 'Copy message (Shift: with time and name)',
        icon: COPY_ICON,
        run: () => {},
      });
      // The row's own click handler runs `run`; this one sees Shift.
      button.addEventListener('click', (e) => {
        if (!ctx) return;
        const body = ctx.site.body(message);
        if (!body) return;
        const text = lineText(body);
        const name = ctx.site.nameElement(message)?.textContent?.trim() || ctx.site.login(message) || '';
        const out = e.shiftKey ? fullLine(times.get(message) || ctx.now(), name, text) : text;
        void ctx.doc.defaultView?.navigator.clipboard?.writeText(out).then(
          () => {
            const path = button.querySelector('path');
            path?.setAttribute('d', DONE_ICON);
            button.setAttribute('aria-label', 'Copied');
            setTimeout(() => {
              path?.setAttribute('d', COPY_ICON);
              button.setAttribute('aria-label', 'Copy message (Shift: with time and name)');
            }, 1200);
          },
          () => {},
        );
      });
    },
    stop() {
      if (ctx) removeActions(ctx.doc, 'copy');
      ctx = null;
    },
  };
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
