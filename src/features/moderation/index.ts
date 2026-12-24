import { arrangeCard, cardBody } from '../people/card-layout';
// Mod tools: buttons and a slider at the start of each chat line, a mod bar on the site's user
// card, a chat mode menu by the message box, /nuke, and mod-only highlights. Every action is a
// chat command typed into the site's own message box (commands.ts, send.ts); there is no token
// and no API call. Nothing shows until the viewer is known to moderate this chat (roles.ts).
import type { ModButton, ModSettings } from '../../settings';
import { loginFromPath } from '../../sites/index';
import { ownNames } from '../highlights/match';
import { watchCard } from '../people/card-watch';
import type { Feature, FeatureContext, HeardInfo, MessageInfo } from '../types';
import { type ChatMode, type ModAction, MODE_LABEL, command, describe, formatDuration, supports, validLogin } from './commands';
import { type NukeCommand, SEEN_MAX, SeenLog, type Seen, nukeMatcher, nukeTargets, parseNuke } from './nuke';
import { CommandQueue, type Progress } from './queue';
import { RoleWatch, type Role, isProtected } from './roles';
import { boxText, chatSender, setBox } from './send';
import { type SliderPick, sliderPick, sliderSteps, stepOffset } from './slider';
import { ICONS, modCss, svg } from './style';
import type { Matcher } from '../highlights/match';
import { pinFromMenu } from './pin';
import { closeToast, siteToast } from '../../ui/site-toast';
import { COULD_NOT_SAVE, type Settings, merge, trySave } from '../../settings';
import { ext } from '../../ext';

export { keepOnClear } from './keep';

const MOD = 'data-cyextv-mod';
const ACT = 'data-cyextv-mod-act';
const BAR = 'data-cyextv-modbar';
const CARDED = 'data-cyextv-carded';
const FLAG = 'data-cyextv-modflag';
const HEAD = 'data-cyextv-modhead';
const NOTE = 'cyextv-mod-note';
const TOAST = 'cyextv-mod-toast';
const CHECK_MS = 1000;
const TOAST_MS = 5000;
/** An action that has to wait longer than this for the site's send limit says so. */
const WAIT_NOTE_MS = 1000;
const CLEAR_AGAIN = 'Click again to clear';

const BUTTON_LABEL: Record<ModButton, string> = { delete: 'Delete message', timeout: 'Time out', ban: 'Ban', warn: 'Warn', unban: 'Unban', pin: 'Pin message' };

const pickLabel = (p: SliderPick) => (p.kind === 'ban' ? 'Ban' : p.kind === 'timeout' ? `Time out ${formatDuration(p.seconds)}` : 'Cancel');

export type ModerationDeps = {
  /** How commands reach the site; the message box by default. Tests pass their own. */
  sender?: (ctx: FeatureContext) => ConstructorParameters<typeof CommandQueue>[0];
  timers?: ConstructorParameters<typeof CommandQueue>[2];
  /** Saves a settings change made from chat (mod tools off in a channel); synced storage by default. */
  save?: (change: (s: Settings) => Settings) => Promise<boolean>;
  /** Pins a line through the site's own menu; Twitch's by default. */
  pin?: (doc: Document, msg: Element) => Promise<boolean>;
};

/** Reads the stored settings fresh, changes them and saves them (the content script restarts on the change). */
async function saveSynced(change: (s: Settings) => Settings): Promise<boolean> {
  try {
    const area = ext().storage.sync;
    const key = 'settings';
    const stored = merge((await area.get(key))[key]);
    return (await trySave(area, change(stored))).ok;
  } catch {
    return false;
  }
}

export function moderation(deps: ModerationDeps = {}): Feature {
  let ctx: FeatureContext | null = null;
  let m: ModSettings;
  let roles: RoleWatch;
  let queue: CommandQueue;
  const seen = new SeenLog();
  let style: HTMLStyleElement | null = null;
  let pinTemplate: HTMLButtonElement | null = null;
  let template: HTMLElement | null = null;
  let htmlObserver: MutationObserver | null = null;
  let stopCardWatch: (() => void) | null = null;
  let checkTimer: ReturnType<typeof setInterval> | null = null;
  let frame = 0;
  let on = false;
  let channelLogin: string | null = null;
  let channelPath = '';
  let own: Set<string> = new Set();
  let cardLogin: string | null = null;
  let modesButton: HTMLButtonElement | null = null;
  let panel: { el: HTMLElement; close: () => void; from: Element | null } | null = null;
  let lastNuke: { logins: string[]; action: 'delete' | 'timeout' | 'ban' } | null = null;
  /** What was done to whom, by message ID: Kick makes a line anew each time it draws it. */
  const notes = new Map<string, string>();
  /** Set while the queue is dropped: what doesn't go out any more. */
  let lost: string[] | null = null;
  /** The nuke that keeps watching: what was sent `from` then on. */
  let live: { match: Matcher; from: number; until: number; hit: Set<string>; action: ModAction['kind']; seconds: number; group: string } | null = null;
  let drag: { message: Element; login: string | null; grip: HTMLElement; x: number; width: number; pick: SliderPick; overlay: HTMLElement; id: number } | null = null;

  const platform = () => ctx!.site.platform;
  const doc = () => ctx!.doc;

  // --- Who ------------------------------------------------------------------------------------

  /** Never acted on: the viewer, the broadcaster, and anyone wearing a mod (or staff) badge. */
  function protectedLogin(login: string, badges: readonly string[] = []): boolean {
    if (own.has(login) || login === channelLogin) return true;
    return isProtected(badges) || isProtected(seen.badgesOf(login) ?? []);
  }

  function refreshChannel() {
    const ch = ctx?.channel() ?? null;
    const login = ch?.login ?? null;
    if (login !== channelLogin) {
      const unsent = dropQueue();
      closePanel();
      // Before the first channel there is nothing of ours, but maybe what the last run couldn't send.
      if (ctx && channelLogin !== null) closeToast(ctx.doc, TOAST);
      sayUnsent(unsent);
      channelPath = ctx?.doc.location?.pathname ?? '';
      channelLogin = login;
      seen.clear();
      notes.clear();
      lastNuke = null;
      live = null;
    }
    roles.setChannel(login);
  }

  const role = (): Role | null => roles.role();

  /** Mod tools switched off for this channel (deck's mod mode, per chat); the mode menu still offers them back. */
  const offHere = () => !!channelLogin && !!ctx?.settings.modPlus.offIn.includes(channelLogin);
  /** You moderate here and mod tools are on: the mode menu shows even where the rest is off. */
  const moderates = () => !!ctx && m.enabled && role() !== null;

  /** Turns the tools on or off as the role becomes known (or the channel changes). */
  function updateActive() {
    if (!ctx) return;
    refreshChannel();
    if (offHere()) ensureModesButton();
    const now = moderates() && !offHere();
    if (now === on) return;
    on = now;
    if (on) {
      const list = ctx.site.chatList(ctx.doc);
      if (list) for (const msg of ctx.site.messages(list)) decorate(msg);
      ensureModesButton();
      scheduleCard();
    } else {
      live = null;
      const unsent = dropQueue();
      removeAll();
      sayUnsent(unsent);
    }
  }

  function removeAll() {
    const d = ctx?.doc;
    if (!d) return;
    d.querySelectorAll('.cyextv-protected-action').forEach(el => el.classList.remove('cyextv-protected-action'));
    d.querySelectorAll(`[${MOD}], [data-cyextv-pin], [${BAR}], .cyextv-mod-flag, .cyextv-mod-slide, .${NOTE}`).forEach((n) => n.remove());
    d.querySelectorAll('[data-cyextv-pinnable]').forEach((n) => n.removeAttribute('data-cyextv-pinnable'));
    d.querySelectorAll(`[${HEAD}]`).forEach((n) => n.removeAttribute(HEAD));
    d.querySelectorAll(`[${CARDED}], [${FLAG}], [data-cyextv-sliding]`).forEach((n) => {
      n.removeAttribute(CARDED);
      n.removeAttribute(FLAG);
      n.removeAttribute('data-cyextv-sliding');
    });
    if (!(ctx && moderates() && offHere())) modesButton?.remove();
    closePanel();
    notes.clear();
    cardLogin = null;
  }

  // --- Sending --------------------------------------------------------------------------------

  function toast(text: string, undo?: { label: string; run: () => void }) {
    if (ctx) siteToast(ctx.doc, TOAST, text, { ms: TOAST_MS, action: undo });
  }

  /** Empties the queue (another channel, no longer a mod, new settings); returns what won't be sent. */
  function dropQueue(): string[] {
    lost = [];
    queue.stop();
    const all = lost;
    lost = null;
    return all;
  }

  function sayUnsent(all: string[]) {
    if (all.length) toast(`Not sent: ${all[0]}${all.length > 1 ? ` and ${all.length - 1} more` : ''}`);
  }

  function placeNote(msg: Element, text: string) {
    const body = ctx?.site.body(msg);
    if (!ctx || !body) return;
    let note = msg.querySelector<HTMLElement>(`.${NOTE}`);
    if (!note) {
      note = ctx.doc.createElement('span');
      note.className = NOTE;
      body.after(note);
    }
    note.textContent = `(${text})`;
  }

  /** Notes on a person's lines what was done ("timed out 10m", "banned"), also on those not drawn now. */
  function noteLines(login: string, text: string) {
    if (!ctx || !m.reasonLines) return;
    for (const id of seen.idsOf(login)) {
      notes.delete(id);
      notes.set(id, text);
      if (notes.size > SEEN_MAX) notes.delete(notes.keys().next().value!);
    }
    const list = ctx.site.chatList(ctx.doc);
    if (list) for (const msg of ctx.site.messages(list)) if (ctx.site.login(msg) === login) placeNote(msg, text);
  }

  const idOf = (msg: Element, info: MessageInfo) => info.id ?? ctx!.site.messageId(msg);

  /** A line made anew (or rewritten) says again what was done. */
  function noteAgain(msg: Element, info: MessageInfo) {
    const id = notes.size ? idOf(msg, info) : null;
    const text = id ? notes.get(id) : undefined;
    if (text) placeNote(msg, text);
  }

  /** Sends one action now (through the queue); once it went, says so, with an undo for timeouts and bans (or in the words of `sent`). */
  function run(action: ModAction, sent?: string): boolean {
    if (!ctx || !on) return false;
    const text = command(platform(), action);
    if (!text) {
      toast(`${describe(action)} isn’t possible here.`);
      return false;
    }
    const what = nameOf(action);
    const wait = queue.waiting ? Infinity : queue.delay();
    queue.push([text], 'single', (ok) => {
      if (!ok) {
        if (lost) lost.push(what);
        else toast(`Not sent: ${what}`);
      } else if (sent) toast(`Sent: ${sent}`);
      else said(action);
    });
    if (wait > WAIT_NOTE_MS && queue.waiting) toast(`Waiting to send: ${what}`);
    return true;
  }

  const nameOf = (action: ModAction) => ('login' in action ? `${describe(action)}: ${action.login}` : describe(action));

  function said(action: ModAction) {
    if (action.kind === 'timeout' || action.kind === 'ban') {
      const login = action.login;
      noteLines(login, action.kind === 'ban' ? 'banned' : `timed out ${formatDuration(action.seconds)}`);
      const undo: ModAction = action.kind === 'ban' ? { kind: 'unban', login } : { kind: 'untimeout', login };
      toast(`${describe(action)}: ${login}`, { label: 'Undo', run: () => run(undo) });
    } else if (action.kind === 'warn' || action.kind === 'unban' || action.kind === 'untimeout') toast(`${describe(action)}: ${action.login}`);
    else toast(`Sent: ${describe(action)}`);
  }

  // --- Line buttons and slider ----------------------------------------------------------------

  function buildTemplate(): HTMLElement | null {
    const d = doc();
    pinTemplate = null;
    const buttons = m.buttons.filter((b) => supports(platform(), b));
    if (!buttons.length && !m.slider) return null;
    const wrap = d.createElement('span');
    wrap.className = 'cyextv-mod';
    wrap.setAttribute(MOD, '');
    if (m.slider) {
      const grip = d.createElement('span');
      grip.className = 'cyextv-mod-grip';
      grip.tabIndex = 0;
      grip.setAttribute('role', 'slider');
      grip.setAttribute('aria-label', 'Mod slider: drag right to time out, all the way to ban');
      grip.setAttribute('aria-valuetext', 'Nothing');
      grip.title = 'Drag right: longer timeout, all the way bans. Esc cancels.';
      grip.append(svg(d, ICONS.grip));
      wrap.append(grip);
    }
    for (const b of buttons) {
      const btn = d.createElement('button');
      btn.type = 'button';
      btn.className = 'cyextv-mod-btn';
      btn.setAttribute(ACT, b);
      const label = b === 'timeout' ? `Time out ${formatDuration(m.timeouts[0] ?? 600)}` : BUTTON_LABEL[b];
      btn.setAttribute('aria-label', label);
      // The tooltip goes on the button's face, not the button: Kick's adapter finds the sender's
      // name as the line's first `button[title]`.
      const face = d.createElement('span');
      face.className = 'cyextv-mod-face';
      face.title = label;
      face.append(svg(d, ICONS[b]));
      btn.append(face);
      if (b === 'pin') {
        btn.setAttribute('data-cyextv-pin', '');
        btn.setAttribute('data-cyextv', '');
        pinTemplate = btn;
      } else wrap.append(btn);
    }
    return wrap.childElementCount ? wrap : null;
  }

  function decorate(msg: Element) {
    if (!ctx || !on || (!template && !pinTemplate) || msg.querySelector(`[${MOD}], [data-cyextv-pin]`)) return;
    const login = ctx.site.login(msg);
    if (!login || !validLogin(platform(), login)) return;
    // Pin is a message action. Even a moderator's own line can be pinned.
    if (pinTemplate && ctx.site.body(msg) && !ctx.site.replay?.(msg)) {
      msg.append(pinTemplate.cloneNode(true));
      msg.setAttribute('data-cyextv-pinnable', ''); // For the styles: cheaper than `:has()` on every row.
    }
    if (!template || protectedLogin(login, ctx.site.badges(msg))) return;
    const slot = ctx.site.timeSlot(msg);
    if (!slot) return;
    // Ahead of our own timestamp, when there is one.
    const before = slot.previousElementSibling?.classList.contains('cyextv-time') ? slot.previousElementSibling : slot;
    before.before(template.cloneNode(true));
    if (platform() === 'kick' && before.parentElement !== msg) before.parentElement?.setAttribute(HEAD, '');
  }

  function lineAct(msg: Element, act: ModButton, anchor: HTMLElement) {
    if (!ctx) return;
    const login = ctx.site.login(msg);
    if (!login) return;
    switch (act) {
      case 'delete': {
        const id = ctx.site.messageId(msg);
        if (!id) return toast('This message can’t be deleted from here yet. Try again in a moment.');
        run({ kind: 'delete', id });
        return;
      }
      case 'timeout':
        if (protectedLogin(login, ctx.site.badges(msg))) return;
        run({ kind: 'timeout', login, seconds: m.timeouts[0] ?? 600 });
        return;
      case 'ban':
        if (protectedLogin(login, ctx.site.badges(msg))) return;
        run({ kind: 'ban', login });
        return;
      case 'unban':
        run({ kind: 'unban', login });
        return;
      case 'warn':
        warnPrompt(login, anchor);
        return;
      case 'pin': {
        const direct = ctx.site.lineButton?.(msg, 'pin');
        if (direct && !deps.pin) {
          direct.click();
          return;
        }
        const pin = deps.pin ?? ((doc: Document, m: Element) => pinFromMenu(doc, m, undefined, platform() !== 'twitch'));
        void pin(ctx.doc, msg).then((ok) => toast(ok ? `Pinned: ${login}’s message` : `${platform() === 'kick' ? 'Kick' : 'Twitch'}’s pin isn’t reachable on this line. Use its own menu.`));
        return;
      }
    }
  }

  /** `from`: whose line it was when the slider was taken; a line that is someone else's by now is left alone. */
  function slidePick(p: SliderPick, msg: Element, from: string | null) {
    const login = ctx?.site.login(msg);
    if (!ctx || !login || login !== from || p.kind === 'none' || protectedLogin(login, ctx.site.badges(msg))) return;
    if (p.kind === 'ban') run({ kind: 'ban', login });
    else run({ kind: 'timeout', login, seconds: p.seconds });
  }

  function showSlide(msg: Element, x: number, p: SliderPick): HTMLElement {
    let overlay = msg.querySelector<HTMLElement>('.cyextv-mod-slide');
    if (!overlay) {
      msg.setAttribute('data-cyextv-sliding', '');
      overlay = doc().createElement('div');
      overlay.className = 'cyextv-mod-slide';
      overlay.setAttribute('aria-hidden', 'true');
      msg.append(overlay);
    }
    overlay.style.width = `${Math.max(0, Math.round(x))}px`;
    overlay.dataset.pick = p.kind;
    const label = overlay.firstElementChild ?? overlay.appendChild(doc().createElement('span'));
    label.textContent = pickLabel(p);
    return overlay;
  }

  function hideSlide(msg: Element) {
    msg.querySelector('.cyextv-mod-slide')?.remove();
    msg.removeAttribute('data-cyextv-sliding');
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!ctx || !on || e.button !== 0) return;
    const grip = e.target instanceof Element ? e.target.closest<HTMLElement>('.cyextv-mod-grip') : null;
    const msg = grip?.closest(ctx.site.messageSelector);
    if (!grip || !msg) return;
    e.preventDefault();
    const width = msg.getBoundingClientRect().width || 300;
    drag = { message: msg, login: ctx.site.login(msg), grip, x: e.clientX, width, pick: { kind: 'none' }, overlay: showSlide(msg, 0, { kind: 'none' }), id: e.pointerId };
    grip.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    drag.pick = sliderPick(dx, drag.width, m.timeouts);
    showSlide(drag.message, dx, drag.pick);
    drag.grip.setAttribute('aria-valuetext', pickLabel(drag.pick));
  };

  const endDrag = (send: boolean) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideSlide(d.message);
    d.grip.setAttribute('aria-valuetext', 'Nothing');
    if (send) slidePick(d.pick, d.message, d.login);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) endDrag(true);
  };
  const onPointerCancel = () => endDrag(false);

  /** Keyboard use of a focused handle: arrows step, Enter sends, Escape cancels. */
  const keySteps = new WeakMap<Element, { step: number; login: string | null }>();
  function gripKey(e: KeyboardEvent, grip: HTMLElement) {
    const msg = grip.closest(ctx!.site.messageSelector);
    if (!msg) return;
    const steps = sliderSteps(m.timeouts);
    const held = keySteps.get(grip);
    const login = held ? held.login : ctx!.site.login(msg);
    let i = held?.step ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = Math.min(steps.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = steps.length - 1;
    else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      keySteps.delete(grip);
      hideSlide(msg);
      grip.setAttribute('aria-valuetext', 'Nothing');
      slidePick(steps[i]!, msg, login);
      return;
    } else if (e.key === 'Escape') {
      keySteps.delete(grip);
      hideSlide(msg);
      grip.setAttribute('aria-valuetext', 'Nothing');
      e.stopPropagation();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    keySteps.set(grip, { step: i, login });
    const pick = steps[i]!;
    grip.setAttribute('aria-valuetext', pickLabel(pick));
    if (i === 0) hideSlide(msg);
    else showSlide(msg, stepOffset(i, steps.length, msg.getBoundingClientRect().width || 300), pick);
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!ctx || e.isComposing) return;
    if (e.key === 'Escape' && drag) {
      e.stopPropagation();
      endDrag(false);
      return;
    }
    const t = e.target instanceof Element ? e.target : null;
    const grip = t?.closest<HTMLElement>('.cyextv-mod-grip');
    if (grip && on) return gripKey(e, grip);
    if (e.key === 'Escape' && panel) {
      e.stopPropagation();
      closePanel(true);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !(e as KeyboardEvent & { cyextv?: boolean }).cyextv) catchNuke(e);
  };

  const onFocusOut = (e: FocusEvent) => {
    const grip = e.target instanceof Element ? e.target.closest<HTMLElement>('.cyextv-mod-grip') : null;
    if (!grip || !keySteps.has(grip)) return;
    keySteps.delete(grip);
    const msg = grip.closest(ctx!.site.messageSelector);
    if (msg) hideSlide(msg);
    grip.setAttribute('aria-valuetext', 'Nothing');
  };

  const onClick = (e: MouseEvent) => {
    if (!ctx) return;
    const t = e.target instanceof Element ? e.target : null;
    if (panel && t && !panel.el.contains(t) && t !== modesButton && !modesButton?.contains(t)) closePanel();
    if (!on) return;
    const btn = t?.closest<HTMLElement>(`[${ACT}]`);
    const msg = btn?.closest(ctx.site.messageSelector);
    if (!btn || !msg) return;
    e.preventDefault();
    e.stopPropagation();
    lineAct(msg, btn.getAttribute(ACT) as ModButton, btn);
  };

  // --- Floating panels (warn reason, modes, nuke) ---------------------------------------------

  function closePanel(refocus = false) {
    if (!panel) return;
    const p = panel;
    panel = null;
    p.close();
    p.el.remove();
    // Escape and Cancel hand focus back to where it was, not to the page's body.
    if (refocus && p.from instanceof HTMLElement && p.from.isConnected) p.from.focus({ preventScroll: true });
  }

  /**
   * A floating card above `anchor` (or the message box), below it where that has more room (a line at
   * the top of chat). Always inside the window: taller than its room, it scrolls.
   */
  function openPanel(el: HTMLElement, anchor: Element | null, close: () => void = () => {}) {
    const d = doc();
    const from = d.activeElement === d.body ? null : d.activeElement;
    closePanel();
    el.classList.add('cyextv-mp');
    el.setAttribute('data-cyextv', '');
    // The site's own shortcuts stay out of our fields.
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
    });
    d.body.append(el);
    const win = d.defaultView;
    const place = () => {
      const rect = (anchor?.isConnected ? anchor : ctx?.site.chatInput(d))?.getBoundingClientRect();
      const vw = win?.innerWidth ?? 1024;
      const vh = win?.innerHeight ?? 768;
      el.style.maxHeight = '';
      const above = (rect?.top ?? vh) - 14;
      const below = rect ? vh - rect.bottom - 14 : 0;
      const down = el.offsetHeight > above && below > above;
      el.style.left = `${rect ? Math.max(8, Math.min(rect.left, vw - (el.offsetWidth || 320) - 8)) : 8}px`;
      el.style.top = down ? `${rect!.bottom + 6}px` : 'auto';
      el.style.bottom = down ? 'auto' : `${Math.max(8, vh - (rect?.top ?? vh) + 6)}px`;
      el.style.maxHeight = `${Math.max(120, Math.min(vh - 16, down ? below : above))}px`;
    };
    place();
    win?.addEventListener('resize', place);
    panel = {
      el,
      from,
      close: () => {
        win?.removeEventListener('resize', place);
        close();
      },
    };
  }

  function button(text: string, onclick: () => void, cls = '', label?: string): HTMLButtonElement {
    const b = doc().createElement('button');
    b.type = 'button';
    b.textContent = text;
    if (cls) b.className = cls;
    if (label) {
      b.title = label;
      b.setAttribute('aria-label', label);
    }
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      onclick();
    });
    return b;
  }

  function div(cls: string, text?: string): HTMLDivElement {
    const el = doc().createElement('div');
    el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function warnPrompt(login: string, anchor: Element | null) {
    if (!supports(platform(), 'warn')) return toast('Warnings aren’t possible here.');
    const card = div('');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', `Warn ${login}`);
    const title = div('cyextv-mp-title', `Warn ${login}`);
    const input = doc().createElement('input');
    input.type = 'text';
    input.maxLength = 200;
    input.placeholder = 'Reason';
    input.setAttribute('aria-label', 'Reason');
    const send = () => {
      const reason = input.value.trim();
      if (!reason) return void input.focus();
      run({ kind: 'warn', login, reason });
      closePanel();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        send();
      }
    });
    const row = div('cyextv-mp-row');
    row.append(button('Warn', send, 'cyextv-mp-primary'), button('Cancel', () => closePanel(true)));
    card.append(title, input, div('cyextv-mp-hint', 'They must accept it to chat again.'), row);
    openPanel(card, anchor);
    input.focus();
  }

  // --- Chat modes -----------------------------------------------------------------------------

  function ensureModesButton() {
    if (!ctx || !(on || (moderates() && offHere())) || !m.modesMenu) return;
    // Beside our emote button, which finds the row's place itself (Kick's isn't the element after the box).
    const slot = ctx.doc.querySelector('button.cyextv-em-btn') ?? ctx.site.inputButtonSlot(ctx.doc);
    if (!slot?.parentNode) return;
    // The emote button owns the last position. Don't move both buttons every second.
    if (slot === modesButton || (modesButton?.isConnected && modesButton.parentNode === slot.parentNode)) return;
    if (!modesButton) {
      const b = ctx.doc.createElement('button');
      b.type = 'button';
      b.className = 'cyextv-modes-btn';
      b.title = 'Chat modes';
      b.setAttribute('aria-label', 'Chat modes');
      b.setAttribute('aria-haspopup', 'dialog');
      b.setAttribute('aria-expanded', 'false');
      b.setAttribute('data-cyextv', '');
      b.append(svg(ctx.doc, ICONS.shield));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (panel?.el.dataset.kind === 'modes') closePanel();
        else openModes();
      });
      modesButton = b;
    }
    slot.parentNode.insertBefore(modesButton, slot);
  }

  function modeAction(mode: ChatMode, on: boolean, value?: number) {
    run({ kind: 'mode', mode, on, value }, `${MODE_LABEL[mode]} ${on ? (value !== undefined ? (mode === 'slow' ? formatDuration(value) : value === 0 ? 'any follower' : formatDuration(value * 60)) : 'on') : 'off'}`);
  }

  /** Mod tools off (or back on) in this channel, saved with the settings. */
  function setOffHere(off: boolean) {
    const login = channelLogin;
    if (!login) return;
    const save = deps.save ?? saveSynced;
    void save((s) => ({ ...s, modPlus: { ...s.modPlus, offIn: off ? [...new Set([...s.modPlus.offIn, login])] : s.modPlus.offIn.filter((c) => c !== login) } })).then((ok) => {
      toast(!ok ? COULD_NOT_SAVE : off ? `Mod tools off in ${login}` : `Mod tools on in ${login}`);
    });
    closePanel();
  }

  function openModes() {
    if (!ctx || !modesButton) return;
    const card = div('');
    card.dataset.kind = 'modes';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Chat modes');
    if (offHere()) {
      card.append(div('cyextv-mp-title', 'Mod tools are off here'), div('cyextv-mp-hint', 'Line buttons, the slider and the card’s mod bar stay hidden in this channel.'));
      const row = div('cyextv-mp-row');
      row.append(button('Turn them on here', () => setOffHere(false), 'cyextv-mp-primary'));
      card.append(row);
      modesButton.setAttribute('aria-expanded', 'true');
      const b0 = modesButton;
      openPanel(card, b0, () => b0.setAttribute('aria-expanded', 'false'));
      card.querySelector<HTMLButtonElement>('button')?.focus();
      return;
    }
    const grid = div('cyextv-mp-modes');
    const line = (mode: ChatMode, chips: HTMLButtonElement[]) => {
      if (!supports(platform(), mode)) return;
      const row = div('cyextv-mp-row');
      row.append(...chips, button('Off', () => modeAction(mode, false), '', `${MODE_LABEL[mode]} off`));
      grid.append(div('cyextv-mp-label', MODE_LABEL[mode]), row);
    };
    line('slow', m.slowPresets.map((s) => button(formatDuration(s), () => modeAction('slow', true, s), '', `Slow mode, ${formatDuration(s)}`)));
    line(
      'followers',
      m.followerPresets.map((min) => button(min === 0 ? 'Any' : formatDuration(min * 60), () => modeAction('followers', true, min), '', min === 0 ? 'Followers-only, any follower' : `Followers-only, followed ${formatDuration(min * 60)}`)),
    );
    line('subscribers', [button('On', () => modeAction('subscribers', true), '', 'Subscribers-only on')]);
    line('emoteonly', [button('On', () => modeAction('emoteonly', true), '', 'Emote-only on')]);
    line('uniquechat', [button('On', () => modeAction('uniquechat', true), '', 'Unique chat on')]);
    // Ad breaks: the broadcaster only (Twitch's /commercial).
    const plus = ctx.settings.modPlus;
    if (plus.commercial && role() === 'broadcaster' && supports(platform(), 'commercial')) {
      const row = div('cyextv-mp-row');
      for (const secs of plus.adPresets)
        row.append(
          button(formatDuration(secs), () => {
            run({ kind: 'commercial', seconds: secs }, `Ad break ${formatDuration(secs)}`);
          }, '', `Run a ${formatDuration(secs)} ad break`),
        );
      grid.append(div('cyextv-mp-label', 'Ad break'), row);
    }
    const clear = button('Clear chat', () => {
      if (!clear.hasAttribute('data-armed')) {
        clear.setAttribute('data-armed', '');
        clear.textContent = CLEAR_AGAIN;
        return;
      }
      run({ kind: 'clear' }, 'Clear chat');
      closePanel();
    });
    clear.dataset.wide = CLEAR_AGAIN;
    const foot = div('cyextv-mp-row');
    foot.append(clear, button('Mod tools off here', () => setOffHere(true), '', 'Hide line buttons, the slider and the card’s mod bar in this channel'));
    card.append(div('cyextv-mp-title', 'Chat modes'), grid, foot, div('cyextv-mp-hint', 'Each one is sent as its chat command.'));
    modesButton.setAttribute('aria-expanded', 'true');
    const b = modesButton;
    openPanel(card, b, () => b.setAttribute('aria-expanded', 'false'));
    card.querySelector<HTMLButtonElement>('button')?.focus();
  }

  // --- /nuke ----------------------------------------------------------------------------------

  function catchNuke(e: KeyboardEvent) {
    if (!ctx || !on || !m.nuke) return;
    const box = ctx.site.chatInput(ctx.doc);
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return;
    const text = boxText(box).trim();
    if (!/^\/nuke(?:\s|$)/i.test(text)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setBox(ctx.doc, box, '');
    nuke(parseNuke(text, m));
  }

  function nuke(c: NukeCommand | null) {
    if (!ctx || !c) return;
    if (c.kind === 'error') return toast(c.message);
    if (c.kind === 'undo') return undoNuke();
    if (c.action === 'delete' && !supports(platform(), 'delete')) return toast('Deleting messages isn’t possible here; use timeout or ban.');
    const match = nukeMatcher(c);
    if (!match) return toast('That pattern can’t be used.');
    const now = ctx.now();
    const targets = nukeTargets(seen.since(now - c.lookback * 1000), match, (s: Seen) => !!s.backlog || protectedLogin(s.login, s.badges));
    if (!targets.length && !c.ahead) return toast(`Nobody said that in the last ${formatDuration(c.lookback)}.`);

    const what = c.action === 'ban' ? 'Ban' : c.action === 'delete' ? 'Delete the messages of' : `Timeout ${formatDuration(c.seconds)} for`;
    const card = div('');
    card.dataset.kind = 'nuke';
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-label', 'Confirm nuke');
    const title = div('cyextv-mp-title', 'Nuke');
    const chip = doc().createElement('span');
    chip.className = 'cyextv-mp-chip';
    chip.textContent = 'Powerful';
    title.append(chip);
    const people = targets.length === 1 ? '1 person' : `${targets.length} people`;
    const ahead = c.ahead ? `, and anyone who says it in the next ${formatDuration(c.ahead)}` : '';
    const summary = div('', targets.length
      ? `${what} ${people} who said “${c.pattern}” in the last ${formatDuration(c.lookback)}${ahead}.`
      : `Nobody said “${c.pattern}” in the last ${formatDuration(c.lookback)}. ${what} anyone who says it in the next ${formatDuration(c.ahead)}.`);
    const names = div('cyextv-mp-names', targets.slice(0, 12).map((t) => t.login).join(', ') + (targets.length > 12 ? ` and ${targets.length - 12} more` : ''));
    const hint = div('cyextv-mp-hint', 'Never the broadcaster, mods or you. Sent a few a second; /nuke undo takes it back.');
    const row = div('cyextv-mp-row');
    const go = button(!targets.length ? 'Start' : c.action === 'ban' ? `Ban ${targets.length}` : c.action === 'delete' ? 'Delete' : `Time out ${targets.length}`, () => confirmNuke(c, match, targets.map((t) => t.login), targets.flatMap((t) => t.ids)), 'cyextv-mp-danger');
    const cancel = button('Cancel', () => closePanel(true));
    row.append(go, cancel);
    card.append(title, summary);
    if (targets.length) card.append(names);
    card.append(hint, row);
    openPanel(card, ctx.site.chatInput(ctx.doc));
    // Cancel has focus: Enter right after typing /nuke never confirms by accident.
    cancel.focus();
  }

  function nukeActions(action: ModAction['kind'], logins: string[], ids: string[], seconds: number): ModAction[] {
    if (action === 'delete') return ids.map((id) => ({ kind: 'delete', id }));
    return logins.map((login) => (action === 'ban' ? { kind: 'ban', login, reason: 'nuked' } : { kind: 'timeout', login, seconds, reason: 'nuked' }));
  }

  /** Queues a nuke's (or its undo's) commands; `done` for each person, whether theirs went. False when there are none. */
  function sendGroup(group: string, actions: ModAction[], done: (login: string, ok: boolean) => void): boolean {
    const jobs = actions.flatMap((a) => {
      const text = command(platform(), a);
      return text ? [{ a, text }] : [];
    });
    queue.push(jobs.map((j) => j.text), group, (ok, i) => {
      const { a } = jobs[i]!;
      if (!ok) lost?.push(nameOf(a));
      if ('login' in a) done(a.login, ok);
    });
    return jobs.length > 0;
  }

  /** What a nuke does to people: a line's note only once it went; who wasn't reached is not undone, and may be hit again. */
  function sendNuke(group: string, record: typeof lastNuke, actions: ModAction[], seconds: number): boolean {
    return sendGroup(group, actions, (login, ok) => {
      if (ok) return noteLines(login, record?.action === 'ban' ? 'banned' : `timed out ${formatDuration(seconds)}`);
      if (record) record.logins = record.logins.filter((l) => l !== login);
      if (live?.group === group) live.hit.delete(login);
    });
  }

  function progressCard(group: string, label: string) {
    const card = div('');
    card.dataset.kind = 'progress';
    card.setAttribute('role', 'status');
    const text = div('', `${label}: starting`);
    const bar = div('cyextv-mp-bar');
    const fill = doc().createElement('span');
    fill.style.width = '0%';
    bar.append(fill);
    const row = div('cyextv-mp-row');
    const stop = button('Stop', () => {
      queue.cancel(group);
      live = null;
      closePanel();
      toast(`${label} stopped.`);
    });
    row.append(stop);
    card.append(text, bar, row);
    openPanel(card, ctx!.site.chatInput(doc()));
    return { card, text, fill };
  }

  let progressView: { group: string; label: string; card: HTMLElement; text: HTMLElement; fill: HTMLElement } | null = null;

  function onProgress(p: Progress) {
    if (!progressView || progressView.group !== p.group || !progressView.card.isConnected) return;
    const sent = p.done + p.failed;
    progressView.text.textContent = `${progressView.label}: ${sent} of ${p.total} sent${p.failed ? ` (${p.failed} failed)` : ''}`;
    progressView.fill.style.width = `${p.total ? Math.round((sent / p.total) * 100) : 100}%`;
    if (p.waiting === 0 && !(live && live.group === p.group)) {
      const done = progressView;
      setTimeout(() => {
        if (panel?.el === done.card) closePanel();
      }, 2500);
    }
  }

  let nukeCount = 0;
  function confirmNuke(c: Extract<NukeCommand, { kind: 'nuke' }>, match: Matcher, logins: string[], ids: string[]) {
    if (!ctx) return;
    closePanel();
    const group = `nuke-${++nukeCount}`;
    const record = (lastNuke = { logins: [...logins], action: c.action });
    const label = 'Nuke';
    const view = progressCard(group, label);
    progressView = { group, label, ...view };
    if (c.ahead) {
      live = { match, from: ctx.now(), until: ctx.now() + c.ahead * 1000, hit: new Set(logins), action: c.action, seconds: c.seconds, group };
      setTimeout(() => {
        if (live?.group !== group) return;
        live = null;
        if (progressView?.group === group && !queue.waiting) onProgress({ group, done: 0, failed: 0, total: 0, waiting: 0 });
      }, c.ahead * 1000 + 50);
    }
    if (!sendNuke(group, record, nukeActions(c.action, logins, ids, c.seconds), c.seconds)) onProgress({ group, done: 0, failed: 0, total: 0, waiting: 0 });
  }

  function undoNuke() {
    if (!lastNuke) return toast('No nuke to undo in this chat.');
    if (lastNuke.action === 'delete') return toast('Deleted messages can’t be brought back.');
    const n = lastNuke;
    lastNuke = null;
    live = null;
    const actions = n.logins.map((login): ModAction => (n.action === 'ban' ? { kind: 'unban', login } : { kind: 'untimeout', login }));
    if (!actions.some((a) => command(platform(), a))) return toast('Nothing to undo.');
    const group = `undo-${++nukeCount}`;
    const view = progressCard(group, 'Undo nuke');
    progressView = { group, label: 'Undo nuke', ...view };
    sendGroup(group, actions, (login, ok) => {
      if (ok) noteLines(login, n.action === 'ban' ? 'unbanned' : 'timeout removed');
    });
  }

  /** A message of this chat, drawn or not: logged once, and judged by a nuke that keeps watching. */
  function saw(info: MessageInfo, id: string | null, badges: readonly string[]) {
    if (!ctx || !info.login) return;
    // Lines already on the page at load (at 0) are kept for the card, but no nuke reaches them.
    const s: Seen = { login: info.login, text: info.text, at: info.at || ctx.now(), id, badges, backlog: info.at === 0 };
    if (seen.add(s) && on) nukeLive(s, info.sent);
  }

  /** While a nuke keeps watching: new matches go into the same group. */
  function nukeLive(s: Seen, sent: number | undefined) {
    if (!live || !ctx) return;
    if (ctx.now() > live.until) {
      const g = live.group;
      live = null;
      if (progressView?.group === g && !queue.waiting) onProgress({ group: g, done: 0, failed: 0, total: 0, waiting: 0 });
      return;
    }
    // Not news, or written before the nuke was confirmed (the site's times are whole seconds).
    if (s.backlog || s.at < live.from || (sent !== undefined && sent < Math.floor(live.from / 1000) * 1000)) return;
    if (protectedLogin(s.login, s.badges) || live.match.ranges(s.text).length === 0) return;
    if (live.action === 'delete') {
      if (s.id) sendNuke(live.group, lastNuke, nukeActions('delete', [], [s.id], 0), 0);
      return;
    }
    if (live.hit.has(s.login)) return;
    live.hit.add(s.login);
    lastNuke?.logins.push(s.login);
    sendNuke(live.group, lastNuke, nukeActions(live.action, [s.login], [], live.seconds), live.seconds);
  }

  // --- User card ------------------------------------------------------------------------------

  function setCarded(login: string | null) {
    if (!ctx) return;
    const want = m.cardHighlight && on ? login : null;
    if (want === cardLogin) return;
    cardLogin = want;
    ctx.doc.querySelectorAll(`[${CARDED}]`).forEach((n) => n.removeAttribute(CARDED));
    if (!want) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list) for (const msg of ctx.site.messages(list)) if (ctx.site.login(msg) === want) msg.setAttribute(CARDED, '');
  }

  function buildBar(login: string): HTMLElement {
    const d = doc();
    const bar = d.createElement('div');
    bar.setAttribute(BAR, login);
    bar.setAttribute('data-cyextv', '');
    const label = div('cyextv-mb-label', 'Moderation');
    const reason = d.createElement('input');
    reason.type = 'text';
    reason.maxLength = 200;
    reason.placeholder = supports(platform(), 'warn') ? 'Reason (to warn)' : 'Reason (optional)';
    reason.setAttribute('aria-label', 'Reason');
    reason.addEventListener('keydown', (e) => e.stopPropagation());
    const why = () => reason.value.trim() || undefined;

    const presets = div('cyextv-mb-row');
    for (const s of m.timeouts) presets.append(button(formatDuration(s), () => run({ kind: 'timeout', login, seconds: s, reason: why() }), '', `Time out ${formatDuration(s)}`));
    presets.append(
      button('Ban', () => run({ kind: 'ban', login, reason: why() }), 'cyextv-mb-danger', `Ban ${login}`),
      button('Unban', () => run({ kind: 'unban', login }), '', `Unban ${login} (also ends a timeout)`),
    );

    const row = div('cyextv-mb-row');
    row.append(reason);
    if (supports(platform(), 'warn'))
      row.append(
        button('Warn', () => {
          const r = why();
          if (!r) {
            reason.focus();
            return toast('A warning needs a reason.');
          }
          run({ kind: 'warn', login, reason: r });
        }, '', `Warn ${login}`),
      );
    bar.append(label, presets, row);
    // Mod and VIP: the broadcaster and lead mods (Twitch refuses what their role can't do).
    const r = role();
    if (ctx!.settings.modPlus.roleButtons && (r === 'broadcaster' || r === 'lead') && supports(platform(), 'mod')) {
      const roles = div('cyextv-mb-row');
      roles.append(
        button('Mod', () => run({ kind: 'mod', login }), '', `Make ${login} a mod`),
        button('Unmod', () => run({ kind: 'unmod', login }), '', `Take ${login}’s mod away`),
        button('VIP', () => run({ kind: 'vip', login }), '', `Make ${login} a VIP`),
        button('Un-VIP', () => run({ kind: 'unvip', login }), '', `Take ${login}’s VIP away`),
      );
      bar.append(roles);
    }
    if (supports(platform(), 'delete')) {
      const last = seen.lastOf(login);
      const del = button('Delete last message', () => {
        const now = seen.lastOf(login);
        if (now?.id) run({ kind: 'delete', id: now.id });
      }, '', last ? `Delete: ${last.text.slice(0, 80)}` : 'No message from them seen here');
      if (!last) del.disabled = del.hidden = true;
      const r2 = div('cyextv-mb-row');
      r2.append(del);
      bar.append(r2);
    }
    return bar;
  }

  function protectCard(card: Element, login: string) {
    const link = card.querySelector('.viewer-card-header__display-name a[href]');
    link?.dispatchEvent(new Event('cyextv-public-card', { bubbles: true }));
    const protectedUser = protectedLogin(login) || link?.hasAttribute('data-cyextv-protected') ||
      [...card.querySelectorAll('img[alt],img[title]')].some(img =>
        !img.closest('[data-cyextv-usercard],[role="tabpanel"]') &&
        /^(?:head |lead )?moderator$|^broadcaster$/i.test((img.getAttribute('alt') || img.getAttribute('title') || '').trim()));
    for (const button of card.querySelectorAll('button,[role="button"]')) {
      if (button.closest('[data-cyextv-modbar],[role="menu"],[role="tabpanel"]')) continue;
      const label = [button.getAttribute('aria-label'), button.getAttribute('title'), button.getAttribute('data-a-target'), button.getAttribute('data-test-selector'), button.parentElement?.getAttribute('data-a-target')].join(' ');
      if (/(?:^|[ -])(?:ban|timeout|time out|warn|unban)(?:$|[ -])/i.test(label))
        button.classList.toggle('cyextv-protected-action', !!protectedUser);
    }
    return protectedUser;
  }

  function syncCard() {
    frame = 0;
    if (!ctx) return;
    const found = on && m.usercardBar ? ctx.site.userCard(ctx.doc) : null;
    const existing = ctx.doc.querySelector<HTMLElement>(`[${BAR}]`);
    if (!found || protectCard(found.card, found.login) || !validLogin(platform(), found.login)) {
      existing?.remove();
      setCarded(on && found ? found.login : null);
      return;
    }
    setCarded(found.login);
    if (existing && existing.getAttribute(BAR) === found.login && found.card.contains(existing)) {
      // The last message may have arrived since: keep the delete button's state current.
      const del = existing.querySelector<HTMLButtonElement>('.cyextv-mb-row:last-child button');
      if (del && del.textContent === 'Delete last message') del.disabled = del.hidden = !seen.lastOf(found.login);
      return;
    }
    existing?.remove();
    const bar = buildBar(found.login);
    const first = found.card.querySelector('[data-cyextv-usercard-notes], [data-cyextv-usercard]');
    if (first) first.before(bar);
    else cardBody(found.card).append(bar);
    arrangeCard(found.card);
  }

  function scheduleCard() {
    if (frame || !ctx) return;
    const win = ctx.doc.defaultView;
    if (win) frame = win.requestAnimationFrame(syncCard);
    else syncCard();
  }

  // --- Feature --------------------------------------------------------------------------------

  return {
    id: 'moderation',
    enabled: (s) => s.mod.enabled,
    start(c) {
      ctx = c;
      m = c.settings.mod;
      own = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      roles = new RoleWatch(c.doc, () => own);
      // A command can outlive the chat it was queued in, even before the next role check.
      // Another page of the same channel (/name/videos) keeps its chat.
      const here = () => {
        const path = c.doc.location?.pathname ?? '';
        return path === channelPath || (channelLogin !== null && loginFromPath(path) === channelLogin);
      };
      const current = () => ctx === c && on && here() && (c.channel()?.login ?? null) === channelLogin;
      const send = deps.sender?.(c);
      queue = new CommandQueue((text, done) => {
        if (!current()) return false;
        if (send) return send(text, done);
        const login = channelLogin;
        // Whether it went shows only once Enter is pressed.
        if (!chatSender(c.doc, c.site, undefined, () => current() && channelLogin === login)(text, done)) return false;
      }, onProgress, deps.timers);
      seen.clear();
      on = false;
      channelLogin = null;
      channelPath = c.doc.location?.pathname ?? '';
      template = buildTemplate();
      style = c.doc.createElement('style');
      style.id = 'cyextv-moderation';
      style.textContent = modCss(m) + '.cyextv-protected-action,[data-cyextv-modbar] button[hidden],[data-cyextv-modbar] .cyextv-mb-row:has(>button[hidden]:only-child){display:none!important}';
      c.doc.head.append(style);
      htmlObserver = new MutationObserver(() => updateActive());
      htmlObserver.observe(c.doc.documentElement, { attributes: true, attributeFilter: ['data-cyextv-role'] });
      stopCardWatch = watchCard(c, (records, list) => {
        if (!on) return;
        for (const r of records) {
          if (list && list.contains(r.target)) continue;
          if (r.target instanceof Element && r.target.closest(`[${BAR}], .cyextv-mp, #${TOAST}`)) continue;
          if (r.addedNodes.length || r.removedNodes.length) return scheduleCard();
        }
      });

      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('keydown', onKeyDown, true);
      c.doc.addEventListener('pointerdown', onPointerDown);
      c.doc.addEventListener('pointermove', onPointerMove);
      c.doc.addEventListener('pointerup', onPointerUp);
      c.doc.addEventListener('pointercancel', onPointerCancel);
      c.doc.addEventListener('focusout', onFocusOut);
      checkTimer = setInterval(() => {
        updateActive();
        ensureModesButton();
      }, CHECK_MS);
      updateActive();
    },
    message(msg: Element, info: MessageInfo) {
      if (!ctx || !info.login) return;
      refreshChannel();
      const badges = ctx.site.badges(msg);
      // Without an ID, a message that is heard would count twice.
      if (info.id || !info.told) saw(info, idOf(msg, info), badges);
      if (own.has(info.login) && roles.sawOwnLine(badges)) updateActive();
      if (!on) return;
      decorate(msg);
      noteAgain(msg, info);
      if (cardLogin && info.login === cardLogin) { msg.setAttribute(CARDED, ''); scheduleCard(); }
      const flags = ctx.site.modFlags(msg).filter((f) => m.flags[f as keyof ModSettings['flags']]);
      if (flags.length && !msg.hasAttribute(FLAG)) {
        msg.setAttribute(FLAG, flags[0]!);
        const body = ctx.site.body(msg);
        const chip = ctx.doc.createElement('span');
        chip.className = 'cyextv-mod-flag';
        chip.textContent = FLAG_LABEL[flags[0] as keyof typeof FLAG_LABEL] ?? flags[0]!;
        chip.title = 'Only mods see this';
        body?.before(chip);
      }
    },
    rewritten(msg: Element, info: MessageInfo) {
      if (ctx && on) noteAgain(msg, info);
    },
    // Kick draws only the rows near the view: the rest counts too.
    heard(info: HeardInfo) {
      if (!ctx) return;
      refreshChannel();
      saw(info, info.id, info.badges);
    },
    stop() {
      if (!ctx) return;
      const d = ctx.doc;
      d.removeEventListener('click', onClick, true);
      d.removeEventListener('keydown', onKeyDown, true);
      d.removeEventListener('pointerdown', onPointerDown);
      d.removeEventListener('pointermove', onPointerMove);
      d.removeEventListener('pointerup', onPointerUp);
      d.removeEventListener('pointercancel', onPointerCancel);
      d.removeEventListener('focusout', onFocusOut);
      htmlObserver?.disconnect();
      stopCardWatch?.();
      htmlObserver = null;
      stopCardWatch = null;
      if (checkTimer) clearInterval(checkTimer);
      checkTimer = null;
      if (frame) d.defaultView?.cancelAnimationFrame(frame);
      frame = 0;
      const unsent = dropQueue();
      drag = null;
      removeAll();
      closeToast(d, TOAST);
      sayUnsent(unsent);
      modesButton = null;
      style?.remove();
      style = null;
      seen.clear();
      on = false;
      live = null;
      lastNuke = null;
      ctx = null;
    },
  };
}

const FLAG_LABEL = { monitored: 'Monitored', restricted: 'Restricted', raider: 'Raider', returning: 'Returning' } as const;
