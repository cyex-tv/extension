// What a click on a chatter's name does, per way of clicking (cyex deck's "Name clicks"): a plain
// click, Ctrl or Cmd, Shift, or the middle button, each one of: the site's own user card (the
// default; the click is left to the site), reply, mention, copy the name, time them out (mods
// only, the first timeout length), open their card at its logs, or nothing. Only the click is
// taken; the name and the site's handlers stay as they are.
import { insertAtCaret } from '../composer/editor';
import { type ModAction, command, describeWhom, timeoutLength, validLogin } from '../moderation/commands';
import { RoleWatch, isProtected } from '../moderation/roles';
import { chatSender, sayNotSent, sendOrSay } from '../moderation/send';
import { loginFromPath } from '../../sites/index';
import { ownNames } from '../highlights/match';
import type { ClickKey, NameClick } from '../chat-settings';
import type { Feature, FeatureContext } from '../types';

/** Asked of the user card logs (features/people) once the site's card is open: show that person's logs. */
export const LOGS_EVENT = 'cyextv:usercard-logs';
/** How long the site's card gets to open before the logs are asked for. */
export const LOGS_DELAY_MS = 250;

const REPLY_BUTTONS = [
  'button[data-a-target="chat-reply-button"]',
  'button[data-test-selector="chat-reply-button"]',
  'button[aria-label^="Click to reply" i]',
  'button[aria-label*="reply" i]',
];

/** Which way of clicking this is. */
export function clickKey(e: Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): ClickKey {
  if (e.button === 1) return 'middle';
  if (e.ctrlKey || e.metaKey) return 'ctrl';
  if (e.shiftKey) return 'shift';
  return 'plain';
}

const BAN_STYLE = 'cyextv-ban-ask-style';
// The mod panels' look (moderation/style.ts), the danger red only on the button that bans.
const BAN_CSS = `.cyextv-ban-ask{position:fixed;z-index:2147483000;display:flex;align-items:center;gap:6px;padding:10px 12px;border-radius:var(--cx-r-s);background:var(--cx-surface);color:var(--cx-text);border:1px solid var(--cx-border);font:13px/1.45 Inter,system-ui,sans-serif;box-shadow:var(--cx-lift)}
.cyextv-ban-ask button{font:inherit;color:inherit;background:transparent;border:1px solid var(--cx-border);border-radius:var(--cx-r-c);min-height:28px;padding:3px 10px;cursor:pointer}
.cyextv-ban-ask button:hover{background:var(--cx-over)}
.cyextv-ban-ask button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.cyextv-ban-ask .cyextv-ban-yes{background:var(--cx-danger-fill);border-color:var(--cx-danger-fill);color:#fff}
.cyextv-ban-ask button:active{opacity:.6}`;

/** Events we send ourselves (opening the card for "logs"): our own handler lets them through. */
const ours = new WeakSet<Event>();

export function nameClicks(): Feature {
  let ctx: FeatureContext | null = null;
  let roles: RoleWatch | null = null;
  let mine = new Set<string>();

  const nameAt = (target: EventTarget | null): { message: Element; name: HTMLElement; login: string } | null => {
    if (!ctx || !(target instanceof Element)) return null;
    const message = target.closest(ctx.site.messageSelector);
    if (!message) return null;
    const name = ctx.site.nameElement(message);
    if (!name || !name.contains(target)) return null;
    const login = ctx.site.login(message);
    return login ? { message, name, login } : null;
  };

  /** Whether the action can run here; false leaves the click to the site. */
  const can = (action: NameClick, message: Element): boolean => {
    if (!ctx) return false;
    if (action === 'card') return false;
    if (action === 'timeout' || action === 'ban') {
      if (!ctx.settings.mod.enabled || !roles?.role()) return false;
      return !isProtected(ctx.site.badges(message));
    }
    return true;
  };

  const send = (action: ModAction) => {
    if (!ctx) return;
    const text = command(ctx.site.platform, action);
    if (text) sendOrSay(ctx.doc, text, describeWhom(action), chatSender(ctx.doc, ctx.site));
  };

  const run = (action: NameClick, hit: { message: Element; name: HTMLElement; login: string }) => {
    if (!ctx) return;
    const { doc, site } = ctx;
    switch (action) {
      case 'none':
        return;
      case 'mention': {
        const box = site.chatInput(doc);
        if (box) insertAtCaret(doc, box, `@${hit.login} `);
        return;
      }
      case 'reply': {
        const button = REPLY_BUTTONS.flatMap((s) => [...hit.message.querySelectorAll<HTMLElement>(s)]).find((b) => !b.closest('[data-cyextv]'));
        if (button) button.click();
        else {
          const box = site.chatInput(doc);
          if (box) insertAtCaret(doc, box, `@${hit.login} `);
        }
        return;
      }
      case 'copy': {
        const text = hit.name.textContent?.trim() || hit.login;
        void doc.defaultView?.navigator.clipboard?.writeText(text).catch(() => {});
        return;
      }
      case 'timeout': {
        const seconds = timeoutLength(site.platform, ctx.settings.mod.timeouts[0] ?? 600);
        if (validLogin(site.platform, hit.login)) send({ kind: 'timeout', login: hit.login, seconds });
        return;
      }
      case 'ban':
        if (validLogin(site.platform, hit.login)) confirmBan(hit.login, hit.name);
        return;
      case 'logs': {
        // The site's card first (a click of our own, which this handler lets through), then the logs.
        const Ev = doc.defaultView?.MouseEvent ?? MouseEvent;
        const open = new Ev('click', { bubbles: true, cancelable: true, button: 0 });
        ours.add(open);
        hit.name.dispatchEvent(open);
        const login = hit.login;
        setTimeout(() => doc.dispatchEvent(new CustomEvent(LOGS_EVENT, { detail: { login } })), LOGS_DELAY_MS);
        return;
      }
      case 'card':
        return;
    }
  };

  /** "Ban name?" next to the name: Ban sends /ban, anything else (Cancel, Esc, a click away) drops it. */
  const confirmBan = (login: string, anchor: HTMLElement) => {
    if (!ctx) return;
    const { doc } = ctx;
    closeConfirm();
    const where = () => loginFromPath(doc.location?.pathname ?? '');
    const asked = where();
    const card = doc.createElement('div');
    card.className = 'cyextv-ban-ask';
    card.setAttribute('data-cyextv', '');
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', `Ban ${login}?`);
    const q = doc.createElement('span');
    q.textContent = `Ban ${login}?`;
    const mk = (text: string, fn: () => void, primary = false) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = text;
      if (primary) b.className = 'cyextv-ban-yes';
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
      return b;
    };
    const yes = mk('Ban', () => {
      closeConfirm();
      // Asked in another channel (a raid, the back button): not here.
      if (where() !== asked) sayNotSent(doc, describeWhom({ kind: 'ban', login }));
      else send({ kind: 'ban', login });
    }, true);
    const no = mk('Cancel', () => closeConfirm());
    card.append(q, yes, no);
    card.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') closeConfirm();
    });
    const r = anchor.getBoundingClientRect();
    const vw = doc.defaultView?.innerWidth ?? 1024;
    card.style.left = `${Math.max(8, Math.min(r.left, vw - 240))}px`;
    card.style.top = `${Math.max(8, r.bottom + 4)}px`;
    doc.body.append(card);
    confirm = card;
    no.focus();
  };
  let confirm: HTMLElement | null = null;
  const closeConfirm = () => {
    confirm?.remove();
    confirm = null;
  };
  const onAway = (e: Event) => {
    if (confirm && e.target instanceof Node && !confirm.contains(e.target)) closeConfirm();
  };

  const onClick = (e: MouseEvent) => {
    if (!ctx || ours.has(e) || (e.type === 'click' && e.button !== 0)) return;
    const key = clickKey(e);
    if (e.type === 'auxclick' && key !== 'middle') return;
    const hit = nameAt(e.target);
    if (!hit) return;
    const action = ctx.settings.names.click[key];
    if (!can(action, hit.message)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run(action, hit);
  };

  // The middle button scrolls the page by default (autoscroll); not on a name it acts on.
  const onDown = (e: MouseEvent) => {
    if (!ctx || e.button !== 1) return;
    const hit = nameAt(e.target);
    if (hit && can(ctx.settings.names.click.middle, hit.message)) e.preventDefault();
  };

  return {
    id: 'nameClicks',
    enabled: (s) => Object.values(s.names.click).some((a) => a !== 'card'),
    start(c) {
      ctx = c;
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      roles = new RoleWatch(c.doc, () => mine);
      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('auxclick', onClick, true);
      c.doc.addEventListener('mousedown', onDown, true);
      c.doc.addEventListener('pointerdown', onAway, true);
      if (!c.doc.getElementById(BAN_STYLE)) {
        const st = c.doc.createElement('style');
        st.id = BAN_STYLE;
        st.textContent = BAN_CSS;
        c.doc.head.append(st);
      }
    },
    message(message, info) {
      if (!ctx || !roles) return;
      roles.setChannel(ctx.channel()?.login ?? null);
      if (info.login && mine.has(info.login)) roles.sawOwnLine(ctx.site.badges(message));
    },
    stop() {
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx?.doc.removeEventListener('auxclick', onClick, true);
      ctx?.doc.removeEventListener('mousedown', onDown, true);
      ctx?.doc.removeEventListener('pointerdown', onAway, true);
      ctx?.doc.getElementById(BAN_STYLE)?.remove();
      closeConfirm();
      roles = null;
      ctx = null;
    },
  };
}
