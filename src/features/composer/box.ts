// Message box helpers (cyex deck's chat box): asks before a message that cheers many Bits goes
// out, counts characters near Twitch's limit (500, /me 491), counts down slow mode and timeouts
// when Twitch says so in chat, keeps what you were writing per channel (this tab only) and turns
// `:flag_ch:` into the flag. Text goes through the site's own box (moderation/send.ts). One small
// chip above the box's corner shows the count and the countdown; the cheer question is a card.
import { ownNames } from '../highlights/match';
import { formatDuration } from '../moderation/commands';
import { count } from '../people/card-data';
import { loginFromPath } from '../../sites/index';
import { afterCommand, boxText, commandInBox, holdWhileSent, sendClicked, setBox, submit } from '../moderation/send';
import { ById } from '../by-id';
import { Handover } from '../handover';
import { askCss } from '../../ui/site-tokens';
import type { Feature, FeatureContext, MessageInfo } from '../types';

export const LIMIT = 500;
/** `/me` is sent wrapped in ACTION, which takes 9 of the 500. */
export const ME_LIMIT = 491;
/** The count shows from this share of the limit on. */
export const COUNT_FROM = 0.8;
export const DRAFT_MAX = 500;
const TICK_MS = 1000;
const LEAVE_MS = 3000;
const LOOK_MS = 100;

/** Twitch's own cheer words; a channel's own cheermotes start with its login. */
export const CHEER_PREFIXES = [
  'cheer', 'doodlecheer', 'biblethump', 'cheerwhal', 'corgo', 'scoops', 'uni', 'showlove', 'party', 'seemsgood', 'pride', 'kappa',
  'frankerz', 'heyguys', 'dansgame', 'elegiggle', 'trihard', 'kreygasm', '4head', 'swiftrage', 'notlikethis', 'failfish', 'vohiyo',
  'pjsalt', 'mrdestructoid', 'bday', 'ripcheer', 'shamrock', 'bitboss', 'streamlabs', 'muxy', 'holidaycheer', 'goal', 'anon', 'charity',
];

/** The Bits a message cheers: every `prefixN` word with a known prefix (or the channel's login). */
export function cheerBits(text: string, channel: string | null = null): number {
  let total = 0;
  for (const w of text.split(/\s+/)) {
    const m = /^([a-z0-9]+?)(\d+)$/i.exec(w);
    if (!m) continue;
    const prefix = m[1]!.toLowerCase();
    if (!CHEER_PREFIXES.includes(prefix) && prefix !== channel?.toLowerCase()) continue;
    const n = Number(m[2]);
    if (Number.isSafeInteger(n) && n > 0) total += n;
  }
  return total;
}

/** What the count measures: the body of a /me, the whole of a plain message; null for other commands. */
export function measure(text: string): { used: number; limit: number } | null {
  const me = /^\/me\s+([\s\S]*)$/i.exec(text);
  if (me) return { used: [...me[1]!].length, limit: ME_LIMIT };
  if (text.startsWith('/')) return null;
  return { used: [...text].length, limit: LIMIT };
}

/** `:flag_ch:` as the flag (two regional letters); other text as it is. */
export function flagShortcodes(text: string): string {
  return text.replace(/:flag_([a-z]{2}):/gi, (_, code: string) =>
    [...code.toUpperCase()].map((c) => String.fromCodePoint(0x1f1e6 + c.charCodeAt(0) - 65)).join(''),
  );
}

/** Seconds per unit, by its first letter (s, sec, seconds; m, min; h, hr; d, day). */
const UNIT: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
const DURATION = String.raw`(\d{1,7}) ?(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)\b`;
const SLOW_OFF = /no longer in slow mode|slow mode (?:is |has been |was )?(?:now )?(?:off\b|disabled|turned off|deactivated)|\bdisabled slow mode/i;
const TIMED_OUT = new RegExp(String.raw`(?:you(?:['’]| a)re|you have been|you['’]ve been|you were) timed out(?: from (?:this )?(?:chat|channel))?(?: for)?(?: another)? ${DURATION}`, 'i');
const WAIT = new RegExp(String.raw`\bwait (?:another )?${DURATION}(?: more)?(?=$|[.!]| before\b| until\b| to\b)`, 'i');
const SLOW_EVERY = new RegExp(String.raw`slow mode.*?every ${DURATION}`, 'i');
const SLOW_SHORT = new RegExp(String.raw`slow mode\b[^\d]{0,40}?${DURATION}`, 'i');

const seconds = (m: RegExpExecArray) => Number(m[1]) * UNIT[m[2]![0]!.toLowerCase()]!;

/**
 * What a chat notice from Twitch or Kick says about waiting: slow mode on or off, a timeout, or
 * a wait before the next message. Kick's wording is not confirmed: English patterns only.
 */
export function readNotice(text: string): { slow: number } | { timeout: number } | { wait: number } | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length > 300) return null;
  if (SLOW_OFF.test(t)) return { slow: 0 };
  const out = TIMED_OUT.exec(t);
  if (out) return { timeout: seconds(out) };
  const wait = WAIT.exec(t);
  if (wait) return { wait: seconds(wait) };
  const slow = SLOW_EVERY.exec(t) ?? SLOW_SHORT.exec(t);
  return slow ? { slow: seconds(slow) } : null;
}

/** Roles slow mode doesn't apply to. */
const EXEMPT = new Set(['broadcaster', 'moderator', 'lead_moderator', 'vip', 'staff', 'admin', 'global_mod']);

const CSS = `
.cyextv-boxinfo{position:fixed;z-index:2147483000;pointer-events:none;padding:1px 6px;border-radius:var(--cx-r-c);background:var(--cx-surface);color:var(--cx-text);border:1px solid var(--cx-border);font:11px/1.5 Inter,system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap}
.cyextv-boxinfo[data-over]{border-color:var(--cx-danger)}
.cyextv-boxinfo[data-over] [data-count]{color:var(--cx-danger)}
${askCss('.cyextv-cheer-ask', '.cyextv-cheer-yes', 'var(--cx-text)', 'var(--cx-surface)')}
.cyextv-cheer-ask{display:grid}
.cyextv-cheer-ask div{display:flex;gap:6px}
`;

/** Kick's times are whole seconds, and messages can come slightly out of order. */
const NOTICE_LATE_MS = 5000;

type Later = (fn: () => void, ms: number) => void;

/** Whether the caret is on the first line drawn of the box (true where that can't be measured). */
function onFirstLine(doc: Document, box: HTMLElement): boolean {
  const sel = doc.getSelection();
  if (!sel?.rangeCount || !box.contains(sel.anchorNode)) return true;
  const caret = sel.getRangeAt(0);
  const top = doc.createRange();
  top.selectNodeContents(box);
  const at = caret.getClientRects?.()[0];
  const first = top.getClientRects?.()[0];
  return !at?.height || !first || at.top - first.top < at.height / 2;
}

export type BoxDeps = { storage?: Storage | null; later?: Later };

/** What the message box keeps over a settings change: the messages sent here and the countdown. */
const handover = new Handover<{ channel: string | null; sent: string[]; since: number; slow: number; waitUntil: number; waitWhy: 'slow' | 'timeout'; exempt: boolean; noticed: ById<true>; newest: number }>();

export function chatBox(deps: BoxDeps = {}): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let chip: HTMLElement | null = null;
  let ask: HTMLElement | null = null;
  let observer: MutationObserver | null = null;
  /** Notice rows already read (Kick), so a row whose parts arrive one by one counts once. */
  let read = new WeakSet<Element>();
  /**
   * Whether a Kick row is new rather than an old one drawn again on scrolling back up: a new row
   * comes at the bottom, its `data-index` at least every other row's. Kick may cap its list and
   * number rows from the top, so the index alone isn't compared with earlier ones.
   */
  const fresh = (el: Element): boolean => {
    const row = el.closest('[data-index]');
    if (!row) return true;
    if (read.has(row)) return false;
    read.add(row);
    const at = Number(row.getAttribute('data-index'));
    if (!Number.isFinite(at)) return true;
    for (const other of row.parentElement?.children ?? []) {
      if (other !== row && Number(other.getAttribute('data-index')) > at) return false;
    }
    return true;
  };
  /** Notices drawn before (Kick makes rows anew), by their place and what they said. */
  let noticed = new ById<true>(50);
  /** When the newest message of someone else was sent (yours go from the list with a timeout). */
  let newest = 0;
  const sawSent = (info: MessageInfo) => {
    if (info.sent && info.sent > newest && !(info.login && mine.has(info.login))) newest = info.sent;
  };
  /** Where a Kick notice is: the message above it and how many rows down. Null where Kick's rows have no IDs. */
  const placeOf = (row: Element, site: FeatureContext['site']): { key: string; at: number } | null => {
    let down = 1;
    for (let above = row.previousElementSibling; above; above = above.previousElementSibling, down++) {
      if (site.login(above) === null) continue;
      if (!site.sent?.(above)) site.tagNow?.(above);
      const tag = site.sent?.(above);
      return tag ? { key: `${tag.id} ${down}`, at: tag.at } : null;
    }
    return null;
  };
  /** The chat list the countdown watches for notices. */
  let watched: Element | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let channel: string | null = null;
  let navigation: EventTarget | null = null;
  /** Kick draws a new box for a new channel a moment after the address changed: until then (ms) the old one is left alone. */
  let leaving = 0;
  let soon: ReturnType<typeof setTimeout> | null = null;
  /** The box last looked at and what it held, so a change without an input event is saved as well. */
  let known: HTMLElement | null = null;
  let seen = '';
  /** What each box held last, and in which channel: the sites may keep a box through a channel change. */
  let held = new WeakMap<HTMLElement, { login: string; text: string }>();
  /** Slow mode's seconds here, as Twitch last said (0: off or unknown). */
  let slow = 0;
  /** Until when you can't send (ms). */
  let waitUntil = 0;
  let waitWhy: 'slow' | 'timeout' = 'slow';
  let exempt = false;
  /** Your names here, looked up each second. */
  let mine = new Set<string>();
  /** Your last messages: Kick makes a row anew (yours with its confirmed ID), which is no new message. */
  const mineSeen = new ById<true>(20);
  const later: Later = deps.later ?? ((fn, ms) => void setTimeout(fn, ms));

  const store = (): Storage | null => {
    if (deps.storage !== undefined) return deps.storage;
    try {
      return ctx?.doc.defaultView?.sessionStorage ?? null;
    } catch {
      return null;
    }
  };
  const draftKey = (ch: string) => `cyextv-draft:${ch}`;
  const getDraft = (ch: string) => {
    try {
      return store()?.getItem(draftKey(ch)) ?? '';
    } catch {
      return '';
    }
  };
  const putDraft = (ch: string, text: string) => {
    try {
      const s = store();
      if (!s) return;
      const t = text.slice(0, DRAFT_MAX);
      if (t.trim()) s.setItem(draftKey(ch), t);
      else s.removeItem(draftKey(ch));
    } catch {
      /* storage full or blocked: drafts just aren't kept */
    }
  };

  /** The chip's text now: the countdown, then the count. */
  function draw(): void {
    const c = ctx;
    if (!c) return;
    const b = c.settings.box;
    const box = c.site.chatInput(c.doc);
    const parts: Node[] = [];
    let over = false;
    const left = Math.ceil((waitUntil - c.now()) / 1000);
    if (b.countdown && left > 0) parts.push(c.doc.createTextNode(`${waitWhy === 'timeout' ? 'Timed out' : 'Slow mode'}: ${formatDuration(left)}`));
    if (b.counter && box) {
      const m = measure(boxText(box));
      if (m && m.used >= m.limit * COUNT_FROM) {
        const used = c.doc.createElement('span');
        used.dataset.count = '';
        used.textContent = `${m.used}/${m.limit}`;
        parts.push(used);
        over = m.used > m.limit;
      }
    }
    if (!parts.length || !box) {
      chip?.remove();
      chip = null;
      return;
    }
    if (!chip) {
      chip = c.doc.createElement('div');
      chip.className = 'cyextv-boxinfo';
      chip.setAttribute('data-cyextv', '');
      // Changes each second or with each key: read when looked for, never announced.
      chip.setAttribute('role', 'timer');
      c.doc.body.append(chip);
    }
    chip.replaceChildren(...parts.flatMap((p, i) => (i ? [' · ', p] : [p])));
    chip.toggleAttribute('data-over', over);
    const r = box.getBoundingClientRect();
    const vw = c.doc.defaultView?.innerWidth ?? 1024;
    chip.style.right = `${Math.max(8, vw - r.right)}px`;
    chip.style.bottom = `${Math.max(8, (c.doc.defaultView?.innerHeight ?? 768) - r.top + 4)}px`;
  }

  function closeAsk() {
    ask?.remove();
    ask = null;
  }

  /** While a message goes out whose Bits were just agreed to. */
  let approved = false;

  function askCheer(box: HTMLElement, bits: number) {
    const c = ctx!;
    const text = boxText(box);
    const path = c.doc.location?.pathname;
    const login = c.channel()?.login;
    closeAsk();
    const card = c.doc.createElement('div');
    card.className = 'cyextv-cheer-ask';
    card.setAttribute('data-cyextv', '');
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', `Send ${count(bits)} Bits?`);
    const q = c.doc.createElement('span');
    q.textContent = `This cheers ${count(bits)} Bits. Send it?`;
    const row = c.doc.createElement('div');
    const mk = (text: string, fn: () => void, cls = '') => {
      const b = c.doc.createElement('button');
      b.type = 'button';
      b.textContent = text;
      if (cls) b.className = cls;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fn();
      });
      return b;
    };
    const no = mk('Cancel', () => {
      closeAsk();
      box.focus?.();
    });
    row.append(
      mk('Send', () => {
        if (ask !== card) return;
        closeAsk();
        if (c.site.chatInput(c.doc) === box && boxText(box) === text && c.doc.location?.pathname === path && c.channel()?.login === login) {
          approved = true;
          try {
            submit(c.doc, c.site, box);
          } finally {
            approved = false;
          }
        }
      }, 'cyextv-cheer-yes'),
      no,
    );
    card.append(q, row);
    card.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') no.click();
    });
    const r = box.getBoundingClientRect();
    const vw = c.doc.defaultView?.innerWidth ?? 1024;
    card.style.left = `${Math.max(8, Math.min(r.left, vw - 330))}px`;
    card.style.bottom = `${Math.max(8, (c.doc.defaultView?.innerHeight ?? 768) - r.top + 6)}px`;
    c.doc.body.append(card);
    ask = card;
    no.focus();
  }

  const inBox = (e: Event): HTMLElement | null => {
    const box = ctx?.site.chatInput(ctx.doc) ?? null;
    return box && e.target instanceof Node && box.contains(e.target) ? box : null;
  };

  // Session only. A local echo confirms the message was actually sent. Never retain commands.
  let sent: string[] = [];
  /** Lines up to here are in `sent` already: a new start goes over the lines on screen again. */
  let since = 0;
  let cursor = -1;
  let draft = '';
  let recalled = '';
  function recall(e: KeyboardEvent, c: FeatureContext) {
    if (e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey ||
        !sent.length || c.channel()?.login !== channel) return;
    const box = inBox(e);
    if (!box || box.getAttribute('aria-expanded') === 'true' ||
        c.doc.querySelector('#cyextv-suggest,[data-a-target="chat-input-suggestions"],.chat-input-tray__open [role="listbox"]')) return;
    const text = boxText(box);
    // Kick adds a space after an emote at the end.
    if (text.trimEnd() !== recalled.trimEnd()) cursor = -1;
    // In a message that wraps, the arrows move the caret until it is on the first line.
    if (cursor < 0 && text && !onFirstLine(c.doc, box)) return;
    if (cursor < 0 && (e.key === 'ArrowDown' || text.includes('\n'))) return;
    if (cursor < 0) draft = text;
    cursor = Math.min(sent.length - 1, cursor + (e.key === 'ArrowUp' ? 1 : -1));
    recalled = sent[cursor] ?? draft;
    e.preventDefault();
    e.stopImmediatePropagation();
    setBox(c.doc, box, recalled);
  }

  /** The site's send button: the same as Enter. */
  const onClick = (e: MouseEvent) => {
    const box = ctx && !e.defaultPrevented ? sendClicked(e, ctx.doc, ctx.site) : null;
    if (box) going(e, box, false);
  };

  const onKey = (e: KeyboardEvent) => {
    const c = ctx;
    if (c && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return recall(e, c);
    if (!c || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    const box = inBox(e);
    if (box) going(e, box, !!(e as KeyboardEvent & { cyextv?: boolean }).cyextv);
  };

  /** A message on its way out. `ours`: sent by us (a custom command's words, a mod command). */
  const going = (e: Event, box: HTMLElement, ours: boolean) => {
    const c = ctx;
    if (!c) return;
    let text = boxText(box).trim();
    if (!text) return;
    const b = c.settings.box;
    if (b.flags && !ours) {
      const flagged = flagShortcodes(text);
      if (flagged !== text) {
        setBox(c.doc, box, flagged);
        text = flagged;
      }
    }
    if (b.cheerConfirm > 0 && !approved && c.site.platform === 'twitch') {
      const bits = cheerBits(text, channel);
      if (bits >= b.cheerConfirm) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!(e as KeyboardEvent).repeat) askCheer(box, bits);
        return;
      }
    }
    // No mod command goes in before it left. (A command of ours, or a custom one's words, has the box already.)
    if (!ours || approved) holdWhileSent(c.doc, box, text);
    // Going out: the draft goes, and slow mode starts counting (for those it applies to).
    if (!ours) {
      if (channel) putDraft(channel, '');
      // Should the site refuse it, what is left in the box is a draft again.
      seen = '';
    }
    // Still counting (but for a second, as the site's clock isn't ours): it is refused, and nothing starts over.
    if (slow > 0 && !exempt && !text.startsWith('/') && waitUntil - c.now() <= 1000) {
      waitUntil = c.now() + slow * 1000;
      waitWhy = 'slow';
    }
    later(draw, 50);
  };

  const onInput = (e: Event) => {
    const c = ctx;
    const box = inBox(e);
    if (!c || !box) return;
    follow(c);
    closeAsk();
    if (c.settings.box.drafts) keepDraft(c, box, true);
    draw();
  };

  /** Keeps the notice observer on the chat list drawn now (it mounts late and gets replaced). */
  function watch() {
    if (!ctx || !observer) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list === watched) return;
    observer.disconnect();
    watched = list;
    read = new WeakSet();
    if (list) observer.observe(list, { childList: true, subtree: true });
  }

  function save(box: HTMLElement, login: string, text: string) {
    seen = text;
    held.set(box, { login, text });
    putDraft(login, text);
  }

  /**
   * Puts the draft back in a box that just appeared or changed channel (minus what the last channel
   * left in it, never what was typed since), else saves what changed. Kick's editor clears the box
   * (a delete, the send button) without an input event, or before its text is up to date.
   */
  function keepDraft(c: FeatureContext, box: HTMLElement | null, typed = false) {
    // A command of ours in the box is no draft; what was one is put back after it.
    if (!box || !channel || commandInBox(c.doc)) return;
    if (!typed && c.now() < leaving && held.get(box)?.login !== channel && held.has(box)) return;
    const text = boxText(box);
    if (box === known) {
      if (text !== seen) save(box, channel, text);
      return;
    }
    known = box;
    const last = held.get(box);
    const mine = last && last.login !== channel && text.startsWith(last.text) ? text.slice(last.text.length) : text;
    const want = mine.trim() ? mine : getDraft(channel);
    if (want.trim()) save(box, channel, want);
    else held.set(box, { login: channel, text: (seen = '') });
    if (want === text || !(want.trim() || text.trim())) return;
    const focused = c.doc.activeElement as HTMLElement | null;
    setBox(c.doc, box, want);
    // The page keeps its keys (space pauses the player): the draft only waits in the box.
    if (focused !== box) {
      box.blur();
      if (focused && focused !== c.doc.body) focused.focus?.();
    }
  }

  /** Notices another channel: by the address, as the channel's own lookup answers later. */
  function follow(c: FeatureContext) {
    const now = loginFromPath(c.doc.location?.pathname ?? '') ?? c.channel()?.login ?? null;
    if (now === channel) return;
    closeAsk();
    sent.length = 0;
    cursor = -1;
    draft = recalled = '';
    channel = now;
    slow = 0;
    waitUntil = 0;
    exempt = false;
    newest = 0;
    known = null;
  }

  /** The address changed: what the box holds is still the last channel's, so it is saved there first. */
  const onNavigate = () => {
    const c = ctx;
    if (!c) return;
    if (c.settings.box.drafts && channel && known?.isConnected && !commandInBox(c.doc) && boxText(known) !== seen) save(known, channel, boxText(known));
    follow(c);
    if (!c.settings.box.drafts) return;
    leaving = c.site.platform === 'kick' ? c.now() + LEAVE_MS : 0;
    afterCommand(c.doc, () => void (ctx === c && keepDraft(c, c.site.chatInput(c.doc))));
    // The new channel's box gets its draft as it appears, not at the next tick.
    const look = () => {
      soon = null;
      if (ctx !== c || c.now() >= leaving) return;
      if (known === null) keepDraft(c, c.site.chatInput(c.doc));
      soon = setTimeout(look, LOOK_MS);
    };
    if (!soon && leaving) soon = setTimeout(look, LOOK_MS);
  };

  /** Each second: the channel (to swap drafts), the countdown and the chip's place. */
  function tick() {
    const c = ctx;
    if (!c) return;
    // Where the site doesn't tell who is signed in, "Your other names" does. Not per message: it reads cookies.
    const self = c.site.self(c.doc);
    mine = ownNames(self, self ? [] : c.settings.chat.myNames);
    watch();
    follow(c);
    if (c.settings.box.drafts) keepDraft(c, c.site.chatInput(c.doc));
    draw();
  }

  return {
    id: 'chatBox',
    enabled: () => true,
    start(c) {
      ctx = c;
      const was = handover.take();
      channel = null;
      if (was) ({ channel, sent, since, slow, waitUntil, waitWhy, exempt, noticed, newest } = was);
      known = null;
      held = new WeakMap();
      style = c.doc.createElement('style');
      style.id = 'cyextv-chatbox';
      style.textContent = CSS;
      c.doc.head.append(style);
      c.doc.addEventListener('keydown', onKey, true);
      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('input', onInput, true);
      navigation = (c.doc.defaultView as (Window & { navigation?: EventTarget }) | null)?.navigation ?? null;
      navigation?.addEventListener('currententrychange', onNavigate);
      // The site's own notices in chat (slow mode, timeouts) are lines that aren't messages. Kick
      // puts every row under the message selector, so there a row without a sender is one.
      if (c.settings.box.countdown)
        observer = new MutationObserver((records) => {
          // Kick makes rows anew: a notice that went and came in one go was read before.
          const went: string[] = [];
          if (c.site.platform === 'kick')
            for (const r of records)
              // Out of the list, so the message selector (which names the list) no longer finds it.
              for (const n of r.removedNodes) if (n instanceof Element && n.hasAttribute('data-index') && c.site.login(n) === null && n.textContent) went.push(n.textContent);
          for (const r of records)
            for (const n of r.addedNodes) {
              if (!(n instanceof Element)) continue;
              const row = n.closest(c.site.messageSelector) ?? n.querySelector(c.site.messageSelector);
              if (row && (c.site.platform === 'twitch' || c.site.login(row) !== null)) continue;
              // Kick draws old rows again when scrolling back up: only a row at the bottom counts.
              const at = row ?? n;
              const same = went.length ? went.indexOf(at.textContent ?? '') : -1;
              if (same >= 0) {
                went.splice(same, 1);
                read.add(at);
                continue;
              }
              const last = fresh(at);
              // The whole row: Kick can draw a notice's parts one by one. Not read until it says something.
              const said = readNotice(at.textContent ?? '');
              if (!said) {
                const kept = last && at.closest('[data-index]');
                if (kept) read.delete(kept);
                continue;
              }
              const place = c.site.platform === 'kick' ? placeOf(at, c.site) : null;
              const key = place && `${place.key} ${JSON.stringify(said)}`;
              const before = noticed.get(key);
              noticed.set(key, true);
              // An old one can be the last row drawn too, after a jump up the list: read before, or
              // under a message that isn't the latest any more.
              if (!last || before || (place && place.at < newest - NOTICE_LATE_MS)) continue;
              if ('slow' in said) {
                slow = said.slow;
                if (!slow && waitWhy === 'slow') waitUntil = 0;
              } else if ('timeout' in said) {
                waitUntil = c.now() + said.timeout * 1000;
                waitWhy = 'timeout';
              } else if (waitWhy !== 'timeout' || waitUntil <= c.now()) {
                waitUntil = c.now() + said.wait * 1000;
                waitWhy = 'slow';
              }
              draw();
            }
        });
      tick();
      timer = setInterval(tick, TICK_MS);
    },
    message(m, info) {
      const c = ctx;
      sawSent(info);
      if (!c || !info.login || !mine.has(info.login)) return;
      const again = mineSeen.get(info.id);
      mineSeen.set(info.id, true);
      if (!again && !m.hasAttribute('data-cyextv-history') && info.at > since && info.text && info.text.length <= 2000 &&
          !info.text.startsWith('/') && info.text !== sent[0] && channel === c.channel()?.login) {
        sent.unshift(info.text);
        if (sent.length > 100) sent.pop();
        cursor = -1;
      }
      exempt = c.site.badges(m).some((b) => EXEMPT.has(b));
    },
    // Also the ones Kick doesn't draw, scrolled up.
    heard: (info) => sawSent(info),
    stop() {
      // The same channel's sent messages and countdown go on after a settings change.
      if (ctx) handover.leave({ channel, sent, since: ctx.now(), slow, waitUntil, waitWhy, exempt, noticed, newest });
      noticed = new ById(50);
      newest = 0;
      sent = [];
      since = 0;
      draft = recalled = '';
      cursor = -1;
      ctx?.doc.removeEventListener('keydown', onKey, true);
      ctx?.doc.removeEventListener('click', onClick, true);
      ctx?.doc.removeEventListener('input', onInput, true);
      navigation?.removeEventListener('currententrychange', onNavigate);
      navigation = null;
      if (soon) clearTimeout(soon);
      soon = null;
      leaving = 0;
      observer?.disconnect();
      observer = null;
      watched = null;
      if (timer) clearInterval(timer);
      timer = null;
      chip?.remove();
      chip = null;
      closeAsk();
      style?.remove();
      style = null;
      ctx = null;
    },
  };
}
