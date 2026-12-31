// Mod tools: buttons and a slider at the start of each chat line, a mod bar on the site's user
// card, a chat mode menu by the message box, /nuke, and mod-only highlights. Every action is a
// chat command typed into the site's own message box (commands.ts, send.ts); there is no token
// and no API call. Nothing shows until the viewer is known to moderate this chat (roles.ts).
// This file knows the chat, the role and the send queue; each tool has its own.
import type { ModSettings, Settings } from '../../settings';
import { loginFromPath } from '../../sites/index';
import { closeToast, siteToast } from '../../ui/site-toast';
import { ById, idOf as sentId } from '../by-id';
import { ownNames } from '../highlights/match';
import type { Feature, FeatureContext, HeardInfo, MessageInfo } from '../types';
import { count } from '../people/card-data';
import { cardBar } from './card-bar';
import { type ModAction, command, describe, describeWhom, formatDuration, timeoutLength } from './commands';
import { HEAD, MOD, lineButtons } from './line-buttons';
import { lineSlider } from './line-slider';
import type { Mod } from './mod';
import { chatModes } from './modes';
import { SEEN_MAX, SeenLog, type Seen } from './nuke';
import { nukes } from './nukes';
import { type Panels, floatingPanels } from './panels';
import { CommandQueue } from './queue';
import { RoleWatch, type Role, isProtected } from './roles';
import { chatSender, sayNotSent, sendClicked } from './send';
import { modCss, MODDED } from './style';

export { keepOnClear } from './keep';

const FLAG = 'data-cyextv-modflag';
const NOTE = 'cyextv-mod-note';
const TOAST = 'cyextv-mod-toast';
const CHECK_MS = 1000;
const TOAST_MS = 5000;
/** An action that has to wait longer than this for the site's send limit says so. */
const WAIT_NOTE_MS = 1000;
const FLAG_LABEL = { monitored: 'Monitored', restricted: 'Restricted', raider: 'Raider', returning: 'Returning' } as const;

export type ModerationDeps = {
  /** How commands reach the site; the message box by default. Tests pass their own. */
  sender?: (ctx: FeatureContext) => ConstructorParameters<typeof CommandQueue>[0];
  timers?: ConstructorParameters<typeof CommandQueue>[2];
  /** Saves a settings change made from chat (mod tools off in a channel); synced storage by default. */
  save?: (change: (s: Settings) => Settings) => Promise<boolean>;
  /** Pins a line through the site's own menu; Twitch's by default. */
  pin?: (doc: Document, msg: Element) => Promise<boolean>;
};

export function moderation(deps: ModerationDeps = {}): Feature {
  let ctx: FeatureContext | null = null;
  let m: ModSettings;
  let roles: RoleWatch;
  let queue: CommandQueue;
  const seen = new SeenLog();
  let style: HTMLStyleElement | null = null;
  let htmlObserver: MutationObserver | null = null;
  let checkTimer: ReturnType<typeof setInterval> | null = null;
  let on = false;
  let channelLogin: string | null = null;
  let channelPath = '';
  let own: Set<string> = new Set();
  /** What was done to whom, by message ID: Kick makes a line anew each time it draws it. */
  const notes = new ById<string>(SEEN_MAX);
  /** Set while the queue is dropped: what doesn't go out any more. */
  let lost: string[] | null = null;
  let panels: Panels;
  let buttons: ReturnType<typeof lineButtons>;
  let slider: ReturnType<typeof lineSlider>;
  let modes: ReturnType<typeof chatModes>;
  let nuke: ReturnType<typeof nukes>;
  let card: ReturnType<typeof cardBar>;

  // --- Who ------------------------------------------------------------------------------------

  function protectedLogin(login: string, badges: readonly string[] = []): boolean {
    if (own.has(login) || login === channelLogin) return true;
    return isProtected(badges) || isProtected(seen.badgesOf(login) ?? []);
  }

  function refreshChannel() {
    const ch = ctx?.channel() ?? null;
    const login = ch?.login ?? null;
    if (login !== channelLogin) {
      nuke.forget();
      const unsent = dropQueue();
      panels.close();
      // Before the first channel there is nothing of ours, but maybe what the last run couldn't send.
      if (ctx && channelLogin !== null) closeToast(ctx.doc, TOAST);
      sayUnsent(unsent);
      channelPath = ctx?.doc.location?.pathname ?? '';
      channelLogin = login;
      seen.clear();
      notes.clear();
    }
    roles.setChannel(login);
  }

  const role = (): Role | null => roles.role();

  const offHere = () => !!channelLogin && !!ctx?.settings.modPlus.offIn.includes(channelLogin);
  /** You moderate here and mod tools are on: the mode menu shows even where the rest is off. */
  const moderates = () => !!ctx && m.enabled && role() !== null;

  function placeModes() {
    if (on || (moderates() && offHere())) modes.place();
  }

  /** Turns the tools on or off as the role becomes known (or the channel changes). */
  function updateActive() {
    if (!ctx) return;
    refreshChannel();
    if (offHere()) placeModes();
    const now = moderates() && !offHere();
    if (now === on) return;
    on = now;
    if (on) {
      const list = ctx.site.chatList(ctx.doc);
      if (list) for (const msg of ctx.site.messages(list)) buttons.decorate(msg);
      placeModes();
      card.schedule();
    } else {
      nuke.end();
      const unsent = dropQueue();
      removeAll();
      sayUnsent(unsent);
    }
  }

  function removeAll() {
    const d = ctx?.doc;
    if (!d) return;
    d.querySelectorAll(`[${MOD}], [data-cyextv-pin], .cyextv-mod-flag, .${NOTE}`).forEach((n) => n.remove());
    for (const a of ['data-cyextv-pinnable', MODDED, HEAD, FLAG]) d.querySelectorAll(`[${a}]`).forEach((n) => n.removeAttribute(a));
    slider.clear();
    card.clear();
    if (!(moderates() && offHere())) modes.remove();
    panels.close();
    notes.clear();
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

  function send(actions: ModAction[], group: string, done: (a: ModAction, ok: boolean) => void): boolean {
    if (!ctx) return false;
    const c = ctx;
    const login = channelLogin;
    const jobs = actions.flatMap((a) => {
      const text = command(c.site.platform, a);
      return text ? [{ a, text }] : [];
    });
    queue.push(jobs.map((j) => j.text), group, (ok, i) => {
      const { a } = jobs[i]!;
      if (!ok) lost?.push(describeWhom(a));
      // Entered just before the chat or the settings changed: only a failure is worth saying.
      if (!lost && (ctx !== c || channelLogin !== login || !on)) return void (ok || sayNotSent(c.doc, describeWhom(a)));
      done(a, ok);
    });
    return jobs.length > 0;
  }

  function sayUnsent(all: string[]) {
    if (all.length) toast(`Not sent: ${all[0]}${all.length > 1 ? ` and ${count(all.length - 1)} more` : ''}`);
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
      // Again, so that the newest are the last to go.
      notes.delete(id);
      notes.set(id, text);
    }
    const list = ctx.site.chatList(ctx.doc);
    if (!list) return;
    for (const msg of ctx.site.messages(list)) {
      if (ctx.site.login(msg) !== login) continue;
      placeNote(msg, text);
      // Longer ago than the log goes back: Kick makes this line anew too.
      notes.set(sentId(ctx.site, msg), text);
    }
  }

  const idOf = (msg: Element, info: MessageInfo) => info.id ?? ctx!.site.messageId(msg);

  /** A line made anew (or rewritten) says again what was done. */
  function noteAgain(msg: Element, info: MessageInfo) {
    const text = notes.size ? notes.get(idOf(msg, info)) : undefined;
    if (text) placeNote(msg, text);
  }

  function run(action: ModAction, sent?: string): boolean {
    if (!ctx || !on) return false;
    if (!command(ctx.site.platform, action)) {
      toast(`${describe(action)} isn’t possible here.`);
      return false;
    }
    const what = describeWhom(action);
    const wait = queue.waiting ? Infinity : queue.delay();
    send([action], 'single', (_, ok) => {
      if (!ok) {
        if (!lost) toast(`Not sent: ${what}`);
      } else if (sent) toast(`Sent: ${sent}`);
      else said(action);
    });
    if (wait > WAIT_NOTE_MS && queue.waiting) toast(`Waiting to send: ${what}`);
    return true;
  }

  function said(action: ModAction) {
    if (action.kind === 'timeout' || action.kind === 'ban') {
      const login = action.login;
      noteLines(login, action.kind === 'ban' ? 'banned' : `timed out ${formatDuration(action.seconds)}`);
      const undo: ModAction = action.kind === 'ban' ? { kind: 'unban', login } : { kind: 'untimeout', login };
      toast(`${describe(action)}: ${login}`, { label: 'Undo', run: () => run(undo) });
    } else if (action.kind === 'warn' || action.kind === 'unban' || action.kind === 'untimeout') toast(`${describe(action)}: ${action.login}`);
    else toast(`Sent: ${describe(action)}`);
  }

  // --- Input ----------------------------------------------------------------------------------

  const onKeyDown = (e: KeyboardEvent) => {
    if (!ctx || e.isComposing) return;
    if (slider.key(e, e.target instanceof Element ? e.target : null)) return;
    if (e.key === 'Escape' && panels.dismiss(true)) {
      e.stopPropagation();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !(e as KeyboardEvent & { cyextv?: boolean }).cyextv) nuke.onEnter(e);
  };

  const onClick = (e: MouseEvent) => {
    if (!ctx) return;
    const t = e.target instanceof Element ? e.target : null;
    if (t && !panels.current()?.contains(t) && !modes.owns(t)) panels.dismiss();
    const box = e.defaultPrevented ? null : sendClicked(e, ctx.doc, ctx.site);
    if (box) nuke.onSend(e, box);
    if (on) buttons.click(e, t);
  };

  // --- Messages -------------------------------------------------------------------------------

  /** A message of this chat, drawn or not: logged once, and judged by a nuke that keeps watching. */
  function saw(info: MessageInfo, id: string | null, badges: readonly string[]) {
    if (!ctx || !info.login) return;
    // Lines already on the page at load (at 0) are kept for the card, but no nuke reaches them.
    const s: Seen = { login: info.login, text: info.text, at: info.at || ctx.now(), id, badges, backlog: info.at === 0 };
    if (seen.add(s) && on) nuke.judge(s, info.sent);
  }

  // --- Feature --------------------------------------------------------------------------------

  return {
    id: 'moderation',
    enabled: (s) => s.mod.enabled,
    start(c) {
      ctx = c;
      const length = (s: number) => timeoutLength(c.site.platform, s);
      m = { ...c.settings.mod, timeouts: [...new Set(c.settings.mod.timeouts.map(length))] };
      own = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      roles = new RoleWatch(c.doc, () => own);
      // A command can outlive the chat it was queued in, even before the next role check.
      // Another page of the same channel (/name/videos) keeps its chat.
      const here = () => {
        const path = c.doc.location?.pathname ?? '';
        return path === channelPath || (channelLogin !== null && loginFromPath(path) === channelLogin);
      };
      const current = () => ctx === c && on && here() && (c.channel()?.login ?? null) === channelLogin;
      const sender = deps.sender?.(c);
      queue = new CommandQueue((text, done, entered) => {
        if (!current()) return false;
        if (sender) return sender(text, done, entered);
        const login = channelLogin;
        if (!chatSender(c.doc, c.site, undefined, () => current() && channelLogin === login)(text, done, entered)) return false;
      }, (p) => nuke.onProgress(p), deps.timers);
      seen.clear();
      on = false;
      channelLogin = null;
      channelPath = c.doc.location?.pathname ?? '';
      panels = floatingPanels(c);
      const mod: Mod = { ctx: c, m, panels, active: () => ctx === c && on, role, channel: () => channelLogin, offHere, protectedLogin, run, send, toast };
      buttons = lineButtons(mod, deps.pin);
      slider = lineSlider(mod);
      modes = chatModes(mod, deps.save);
      nuke = nukes(mod, queue, seen, noteLines);
      card = cardBar(mod, seen, TOAST);
      style = c.doc.createElement('style');
      style.id = 'cyextv-moderation';
      style.textContent = modCss(m) + '.cyextv-protected-action,[data-cyextv-modbar] button[hidden],[data-cyextv-modbar] .cyextv-mb-row:has(>button[hidden]:only-child){display:none!important}';
      c.doc.head.append(style);
      htmlObserver = new MutationObserver(() => updateActive());
      htmlObserver.observe(c.doc.documentElement, { attributes: true, attributeFilter: ['data-cyextv-role'] });
      c.doc.addEventListener('click', onClick, true);
      c.doc.addEventListener('keydown', onKeyDown, true);
      checkTimer = setInterval(() => {
        updateActive();
        placeModes();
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
      buttons.decorate(msg);
      noteAgain(msg, info);
      card.line(msg, info.login);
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
      if (info.login && own.has(info.login) && roles.sawOwnLine(info.badges)) updateActive();
    },
    stop() {
      if (!ctx) return;
      const d = ctx.doc;
      d.removeEventListener('click', onClick, true);
      d.removeEventListener('keydown', onKeyDown, true);
      htmlObserver?.disconnect();
      htmlObserver = null;
      if (checkTimer) clearInterval(checkTimer);
      checkTimer = null;
      card.stop();
      slider.stop();
      nuke.forget();
      roles.leave();
      const unsent = dropQueue();
      removeAll();
      modes.remove();
      closeToast(d, TOAST);
      sayUnsent(unsent);
      style?.remove();
      style = null;
      seen.clear();
      on = false;
      ctx = null;
    },
  };
}
