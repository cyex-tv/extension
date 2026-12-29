// @vitest-environment jsdom
// Mod tools: command building, /nuke parsing and targets, the send queue's limit, who counts as a
// mod, the slider's thresholds, the line buttons, the user card bar, the modes menu, and that
// nothing shows for someone who doesn't moderate the chat.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanReason, command, formatDuration, supports } from '../src/features/moderation/commands';
import { keepOnClear, moderation } from '../src/features/moderation/index';
import { SeenLog, nukeMatcher, nukeTargets, parseNuke } from '../src/features/moderation/nuke';
import { CommandQueue, type Timers } from '../src/features/moderation/queue';
import { RoleWatch, isProtected, pageRole, roleFromBadges } from '../src/features/moderation/roles';
import { MODERATION_SECTIONS } from '../src/features/moderation/schema';
import { boxText, chatSender, freeBox } from '../src/features/moderation/send';
import { BAN_FROM, DEAD_ZONE, sliderPick, sliderSteps } from '../src/features/moderation/slider';
import type { Feature, FeatureContext, HeardInfo, MessageInfo } from '../src/features/types';
import { getPath } from '../src/options/schema';
import { DEFAULTS, MOD_DEFAULTS, type Settings, merge, mergeMod, parseDuration } from '../src/settings';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';
import type { Site } from '../src/sites/index';
import { kickChatList } from './site-fixtures';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('commands', () => {
  it('builds Twitch commands', () => {
    expect(command('twitch', { kind: 'timeout', login: 'nora', seconds: 600 })).toBe('/timeout nora 600');
    expect(command('twitch', { kind: 'timeout', login: 'nora', seconds: 600, reason: 'spam\nlinks' })).toBe('/timeout nora 600 spam links');
    expect(command('twitch', { kind: 'timeout', login: 'nora', seconds: 99_999_999 })).toBe('/timeout nora 1209600');
    expect(command('twitch', { kind: 'ban', login: 'nora', reason: 'bot' })).toBe('/ban nora bot');
    expect(command('twitch', { kind: 'unban', login: 'nora' })).toBe('/unban nora');
    expect(command('twitch', { kind: 'untimeout', login: 'nora' })).toBe('/untimeout nora');
    expect(command('twitch', { kind: 'warn', login: 'nora', reason: 'be kind' })).toBe('/warn nora be kind');
    expect(command('twitch', { kind: 'delete', id: ID(1) })).toBe(`/delete ${ID(1)}`);
    expect(command('twitch', { kind: 'clear' })).toBe('/clear');
  });
  it('builds Twitch chat modes', () => {
    expect(command('twitch', { kind: 'mode', mode: 'slow', on: true, value: 30 })).toBe('/slow 30');
    expect(command('twitch', { kind: 'mode', mode: 'slow', on: false })).toBe('/slowoff');
    expect(command('twitch', { kind: 'mode', mode: 'followers', on: true, value: 0 })).toBe('/followers 0m');
    expect(command('twitch', { kind: 'mode', mode: 'followers', on: true, value: 30 })).toBe('/followers 30m');
    expect(command('twitch', { kind: 'mode', mode: 'followers', on: true, value: 1440 })).toBe('/followers 1d');
    expect(command('twitch', { kind: 'mode', mode: 'followers', on: true, value: 10080 })).toBe('/followers 1w');
    expect(command('twitch', { kind: 'mode', mode: 'followers', on: false })).toBe('/followersoff');
    expect(command('twitch', { kind: 'mode', mode: 'subscribers', on: true })).toBe('/subscribers');
    expect(command('twitch', { kind: 'mode', mode: 'emoteonly', on: false })).toBe('/emoteonlyoff');
    expect(command('twitch', { kind: 'mode', mode: 'uniquechat', on: true })).toBe('/uniquechat');
  });
  it('builds Kick commands, in minutes, and refuses what Kick lacks', () => {
    expect(command('kick', { kind: 'timeout', login: 'no-ra', seconds: 600, reason: 'spam' })).toBe('/timeout no-ra 10 spam');
    expect(command('kick', { kind: 'timeout', login: 'nora', seconds: 30 })).toBe('/timeout nora 1');
    expect(command('kick', { kind: 'ban', login: 'nora' })).toBe('/ban nora');
    expect(command('kick', { kind: 'untimeout', login: 'nora' })).toBe('/unban nora');
    expect(command('kick', { kind: 'mode', mode: 'slow', on: true, value: 10 })).toBe('/slow on 10');
    expect(command('kick', { kind: 'mode', mode: 'followers', on: false })).toBe('/followonly off');
    expect(command('kick', { kind: 'mode', mode: 'subscribers', on: true })).toBe('/subonly on');
    expect(command('kick', { kind: 'warn', login: 'nora', reason: 'x' })).toBeNull();
    expect(command('kick', { kind: 'delete', id: ID(1) })).toBeNull();
    expect(command('kick', { kind: 'mode', mode: 'uniquechat', on: true })).toBeNull();
    expect(supports('kick', 'warn')).toBe(false);
    expect(supports('kick', 'ban')).toBe(true);
  });
  it('never builds a command from odd input', () => {
    expect(command('twitch', { kind: 'ban', login: 'nora /ban everyone' })).toBeNull();
    expect(command('twitch', { kind: 'ban', login: '' })).toBeNull();
    expect(command('twitch', { kind: 'timeout', login: 'no-ra', seconds: 60 })).toBeNull();
    expect(command('twitch', { kind: 'timeout', login: 'nora', seconds: Number.NaN })).toBeNull();
    expect(command('twitch', { kind: 'delete', id: 'abc' })).toBeNull();
    expect(command('twitch', { kind: 'warn', login: 'nora', reason: '   ' })).toBeNull();
    // A reason can't smuggle a second command.
    expect(cleanReason('/ban other')).toBe('ban other');
    expect(cleanReason('a b\u0007c')).toBe('a b c');
    expect(cleanReason('x'.repeat(300))).toHaveLength(200);
  });
  it('formats lengths', () => {
    expect(formatDuration(45)).toBe('45s');
    expect([7, 14, 30, 90].map((d) => formatDuration(d * 86400))).toEqual(['1w', '2w', '30d', '90d']);
    expect(formatDuration(600)).toBe('10m');
    expect(formatDuration(5400)).toBe('1h 30m');
    expect(formatDuration(86400)).toBe('1d');
  });
});

describe('mod settings', () => {
  it('defaults: tools on, slider on, nuke off', () => {
    expect(DEFAULTS.mod.enabled).toBe(true);
    expect(DEFAULTS.mod.slider).toBe(true);
    expect(DEFAULTS.mod.nuke).toBe(false);
    expect(DEFAULTS.mod.timeouts).toEqual([60, 600, 3600, 86400]);
    expect(merge(undefined).mod).toEqual(MOD_DEFAULTS);
  });
  it('validates strictly', () => {
    const m = mergeMod({
      enabled: 'yes',
      buttons: ['ban', 'ban', 'nuke', 'delete', 3],
      timeouts: ['10m', 30, '1h30m', 'later', -5, 0, 2_000_000, '30s', 30, 1, 2, 3, 4, 5, 6],
      slowPresets: 'fast',
      followerPresets: ['1d', 0, '10'],
      nukeAction: 'explode',
      nukeDuration: '5m',
      nukeLookback: 9999,
      nukeForward: 0,
      flags: { monitored: false, raider: 'no' },
      flagColors: { monitored: '#ABCDEF', raider: 'red' },
    });
    expect(m.enabled).toBe(true);
    expect(m.buttons).toEqual(['ban', 'delete']);
    expect(m.timeouts).toEqual([600, 30, 5400, 1, 2, 3, 4, 5]);
    expect(m.slowPresets).toEqual(MOD_DEFAULTS.slowPresets);
    expect(m.followerPresets).toEqual([1440, 0, 10]);
    expect(m.nukeAction).toBe('timeout');
    expect(m.nukeDuration).toBe(300);
    expect(m.nukeLookback).toBe(300);
    expect(m.nukeForward).toBe(0);
    expect(m.flags.monitored).toBe(false);
    expect(m.flags.raider).toBe(true);
    expect(m.flagColors.monitored).toBe('#abcdef');
    expect(m.flagColors.raider).toBe(MOD_DEFAULTS.flagColors.raider);
    expect(mergeMod({ buttons: [] }).buttons).toEqual([]);
    expect(mergeMod({ timeouts: [] }).timeouts).toEqual(MOD_DEFAULTS.timeouts);
  });
  it('reads durations', () => {
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('10m')).toBe(600);
    expect(parseDuration('1h30m')).toBe(5400);
    expect(parseDuration('1w')).toBe(604800);
    expect(parseDuration('10 m')).toBeNull();
    expect(parseDuration('0')).toBeNull();
    expect(parseDuration('-1')).toBeNull();
  });
  it('the settings page items all point at real settings', () => {
    for (const s of MODERATION_SECTIONS)
      for (const i of s.items) {
        if ('key' in i) expect(getPath(DEFAULTS, i.key), i.key).not.toBeUndefined();
        if ('hint' in i && i.hint) expect(i.hint.length, i.hint).toBeLessThan(160);
      }
  });
});

describe('/nuke parsing', () => {
  const d = MOD_DEFAULTS;
  it('reads words with the defaults', () => {
    expect(parseNuke('/nuke buy followers', d)).toEqual({ kind: 'nuke', pattern: 'buy followers', regex: false, matchCase: false, action: 'timeout', seconds: 60, lookback: 30, ahead: 0 });
  });
  it('reads an action, a length and a window', () => {
    expect(parseNuke('/nuke spam timeout 10m 2m', d)).toMatchObject({ pattern: 'spam', action: 'timeout', seconds: 600, lookback: 120, ahead: 0 });
    expect(parseNuke('/nuke spam timeout 10m', d)).toMatchObject({ seconds: 600, lookback: 30 });
    expect(parseNuke('/nuke spam ban 60s+30s', d)).toMatchObject({ action: 'ban', lookback: 60, ahead: 30 });
    expect(parseNuke('/nuke spam delete', d)).toMatchObject({ action: 'delete' });
    expect(parseNuke('/nuke spam ban 1h', d)).toMatchObject({ action: 'ban', lookback: 300 });
  });
  it('lets a phrase contain an action word', () => {
    expect(parseNuke('/nuke please ban me', d)).toMatchObject({ pattern: 'please ban me', action: 'timeout' });
    expect(parseNuke('/nuke ban this timeout 5m', d)).toMatchObject({ pattern: 'ban this', action: 'timeout', seconds: 300 });
  });
  it('reads a /regex/', () => {
    expect(parseNuke('/nuke /fr[e3]{2} v-?bucks/i ban', d)).toMatchObject({ pattern: 'fr[e3]{2} v-?bucks', regex: true, matchCase: false, action: 'ban' });
    expect(parseNuke('/nuke /Spam/', d)).toMatchObject({ regex: true, matchCase: true });
    expect(parseNuke('/nuke /a(?=b)/', d)).toMatchObject({ kind: 'error' });
    expect(parseNuke('/nuke /a/g', d)).toMatchObject({ kind: 'error' });
  });
  it('knows undo and refuses nonsense', () => {
    expect(parseNuke('/nuke undo', d)).toEqual({ kind: 'undo' });
    expect(parseNuke('/nuke', d)).toMatchObject({ kind: 'error' });
    expect(parseNuke('/nuke a', d)).toMatchObject({ kind: 'error' });
    expect(parseNuke('/nuke ban', d)).toMatchObject({ kind: 'error' });
    expect(parseNuke('/nuker x', d)).toBeNull();
    expect(parseNuke('hello', d)).toBeNull();
  });
  it('finds targets, never protected people, once each', () => {
    const log = new SeenLog();
    const say = (login: string, text: string, at: number, badges: string[] = [], id: string | null = null) => log.add({ login, text, at, id, badges });
    say('a', 'BUY FOLLOWERS now', 1000, [], ID(1));
    say('a', 'buy followers again', 2000, [], ID(2));
    say('b', 'hello', 3000);
    say('modguy', 'buy followers', 4000, ['moderator']);
    say('chan', 'buy followers', 5000, ['broadcaster']);
    say('me', 'buy followers', 6000);
    say('c', 'cheap buy followers', 7000);
    const c = parseNuke('/nuke buy followers', MOD_DEFAULTS);
    if (c?.kind !== 'nuke') throw new Error('parse');
    const skip = (s: { login: string; badges: readonly string[] }) => s.login === 'me' || isProtected(s.badges);
    const t = nukeTargets(log.since(0), nukeMatcher(c)!, skip);
    expect(t).toEqual([
      { login: 'a', ids: [ID(1), ID(2)] },
      { login: 'c', ids: [] },
    ]);
    expect(nukeTargets(log.since(6500), nukeMatcher(c)!, skip).map((x) => x.login)).toEqual(['c']);
  });
  it('keeps five minutes of messages', () => {
    const log = new SeenLog();
    log.add({ login: 'a', text: 'x', at: 0, id: null, badges: [] });
    log.add({ login: 'b', text: 'x', at: 301_000, id: null, badges: [] });
    expect(log.size).toBe(1);
  });
});

describe('send queue', () => {
  function fakeTimers() {
    let now = 0;
    let tasks: { at: number; fn: () => void; id: number }[] = [];
    let next = 1;
    const t: Timers & { advance(ms: number): void } = {
      now: () => now,
      set: (fn, ms) => {
        const id = next++;
        tasks.push({ at: now + ms, fn, id });
        return id;
      },
      clear: (id) => {
        tasks = tasks.filter((x) => x.id !== id);
      },
      advance(ms) {
        const end = now + ms;
        for (;;) {
          tasks.sort((a, b) => a.at - b.at);
          const due = tasks[0];
          if (!due || due.at > end) break;
          tasks.shift();
          now = due.at;
          due.fn();
        }
        now = end;
      },
    };
    return t;
  }

  it('sends one at a time, at least 350 ms apart, at most 40 in 30 seconds', () => {
    const timers = fakeTimers();
    const sent: [number, string][] = [];
    const progress: number[] = [];
    const q = new CommandQueue((text) => (sent.push([timers.now(), text]), true), (p) => progress.push(p.done), timers);
    q.push(Array.from({ length: 50 }, (_, i) => `/ban u${i}`), 'nuke');
    expect(sent).toHaveLength(1);
    timers.advance(349);
    expect(sent).toHaveLength(1);
    timers.advance(1);
    expect(sent).toHaveLength(2);
    timers.advance(20_000);
    expect(sent).toHaveLength(40);
    expect(q.waiting).toBe(10);
    // The 41st waits until the first leaves the 30 second window.
    timers.advance(9_000);
    expect(sent).toHaveLength(40);
    timers.advance(700);
    expect(sent).toHaveLength(41);
    timers.advance(60_000);
    expect(sent).toHaveLength(50);
    for (let i = 1; i < sent.length; i++) expect(sent[i]![0] - sent[i - 1]![0]).toBeGreaterThanOrEqual(350);
    for (const [t] of sent) expect(sent.filter(([u]) => u > t - 30_000 && u <= t).length).toBeLessThanOrEqual(40);
    expect(progress.at(-1)).toBe(50);
  });

  it('cancels what is waiting', () => {
    const timers = fakeTimers();
    const sent: string[] = [];
    let last = { done: 0, total: 0 };
    const q = new CommandQueue((t) => (sent.push(t), true), (p) => (last = p), timers);
    q.push(['/a', '/b', '/c'], 'g');
    expect(q.cancel('g')).toBe(2);
    timers.advance(10_000);
    expect(sent).toEqual(['/a']);
    expect(last).toMatchObject({ done: 1, total: 1 });
  });

  it('counts a send that found no message box as failed', () => {
    const timers = fakeTimers();
    let last = { failed: 0 };
    const q = new CommandQueue(() => false, (p) => (last = p), timers);
    q.push(['/a']);
    expect(last.failed).toBe(1);
  });
});

describe('mod detection', () => {
  afterEach(() => delete document.documentElement.dataset.cyextvRole);
  it('reads the page script, the broadcaster, and the viewer’s own badges', () => {
    const own = new Set(['me']);
    const w = new RoleWatch(document, () => own);
    w.setChannel('chan');
    expect(w.role()).toBeNull();
    document.documentElement.dataset.cyextvRole = 'none';
    expect(pageRole(document)).toBeNull();
    expect(w.role()).toBeNull();
    expect(w.sawOwnLine(['subscriber'])).toBe(false);
    expect(w.role()).toBeNull();
    expect(w.sawOwnLine(['lead_moderator', 'subscriber'])).toBe(true);
    expect(w.role()).toBe('lead');
    w.setChannel('other');
    expect(w.role()).toBeNull();
    document.documentElement.dataset.cyextvRole = 'mod';
    expect(w.role()).toBe('mod');
    w.setChannel('me');
    expect(w.role()).toBe('broadcaster');
    expect(roleFromBadges(['vip'])).toBeNull();
    expect(roleFromBadges(['moderator'])).toBe('mod');
  });
  it('reads badges from the page script, or Twitch’s badge pictures', () => {
    document.body.innerHTML =
      '<div data-a-target="chat-line-message" data-cyextv-badges="moderator,Sub scriber,vip"></div>' +
      '<div data-a-target="chat-line-message"><span class="chat-line__username-container"><img class="chat-badge" alt="Lead Moderator"></span></div>';
    const [a, b] = twitch.messages(document);
    expect(twitch.badges(a!)).toEqual(['moderator', 'vip']);
    expect(twitch.badges(b!)).toEqual(['lead_moderator']);
  });
});

describe('slider', () => {
  const t = [60, 600, 3600, 86400];
  it('does nothing in the first 16 px', () => {
    expect(sliderPick(0, 400, t)).toEqual({ kind: 'none' });
    expect(sliderPick(DEAD_ZONE, 400, t)).toEqual({ kind: 'none' });
    expect(sliderPick(-50, 400, t)).toEqual({ kind: 'none' });
  });
  it('goes from the shortest timeout to a ban', () => {
    const track = 400 - DEAD_ZONE;
    const at = (share: number) => DEAD_ZONE + share * track;
    expect(sliderPick(at(0.01), 400, t)).toEqual({ kind: 'timeout', seconds: 60 });
    expect(sliderPick(at(0.3), 400, t)).toEqual({ kind: 'timeout', seconds: 600 });
    expect(sliderPick(at(0.5), 400, t)).toEqual({ kind: 'timeout', seconds: 3600 });
    expect(sliderPick(at(0.89), 400, t)).toEqual({ kind: 'timeout', seconds: 86400 });
    expect(sliderPick(at(BAN_FROM), 400, t)).toEqual({ kind: 'ban' });
    expect(sliderPick(2000, 400, t)).toEqual({ kind: 'ban' });
    // Unsorted lengths still go shortest first.
    expect(sliderPick(at(0.01), 400, [600, 60])).toEqual({ kind: 'timeout', seconds: 60 });
  });
  it('has the same steps for the keyboard', () => {
    expect(sliderSteps([600, 60]).map((s) => (s.kind === 'timeout' ? s.seconds : s.kind))).toEqual(['none', 60, 600, 'ban']);
  });
});

// --- The feature on a page -------------------------------------------------------------------

const line = (login: string, text: string, n: number, badges = '') =>
  `<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="${login}" data-cyextv-msgid="${ID(n)}"${badges ? ` data-cyextv-badges="${badges}"` : ''}><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}">${login}</span></span></span><span aria-hidden="true">: </span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;

const PAGE = (lines: string) =>
  `<div data-test-selector="chat-scrollable-area__message-container">${lines}</div><div><button data-a-target="emote-picker-button"></button></div><div data-a-target="chat-input" contenteditable="true"></div><button data-a-target="chat-send-button">Chat</button>`;

let now = 100_000;
let sent: string[] = [];
let feature: Feature | null = null;

function settingsWith(over: Partial<Settings['mod']> = {}): Settings {
  return { ...DEFAULTS, chat: { ...DEFAULTS.chat, myNames: ['me'] }, mod: { ...DEFAULTS.mod, ...over } };
}

function ctx(settings: Settings, site: Site = twitch): FeatureContext {
  return { doc: document, site, settings, index: undefined as never, now: () => now, channel: () => ({ platform: site.platform, id: '1', login: 'chan' }), others: () => [], local: null };
}

function start(settings = settingsWith(), site: Site = twitch): Feature {
  // Time moves on by itself, so the queue's spacing doesn't hold the next send back.
  let clock = 0;
  const timers = { now: () => clock, set: (fn: () => void, ms: number) => ((clock += ms), fn(), null), clear: () => {} };
  feature = moderation({ sender: () => (t) => (sent.push(t), true), timers });
  feature.start!(ctx(settings, site));
  return feature;
}

/** Feeds every line on the page to the feature, as the app does. */
function feed(f: Feature, site: Site = twitch) {
  for (const m of site.messages(document)) {
    const info: MessageInfo = { sender: null, login: site.login(m), text: site.body(m)?.textContent ?? '', at: now };
    f.message!(m, info);
  }
}

const raf = async () => {
  await Promise.resolve();
  await new Promise((r) => requestAnimationFrame(() => r(null)));
};

beforeEach(() => {
  freeBox(document);
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  delete document.documentElement.dataset.cyextvRole;
  sent = [];
  now = 100_000;
});
afterEach(() => {
  feature?.stop?.();
  feature = null;
  delete document.documentElement.dataset.cyextvRole;
});

describe('for someone who isn’t a mod', () => {
  it('shows nothing at all: no line buttons, no card bar, no modes button, no /nuke', async () => {
    document.documentElement.dataset.cyextvRole = 'none';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + '<div data-a-target="viewer-card"><h4><a href="/nora">nora</a></h4></div>';
    const f = start(settingsWith({ nuke: true }));
    feed(f);
    await raf();
    expect(document.querySelector('[data-cyextv-mod]')).toBeNull();
    expect(document.querySelector('[data-cyextv-modbar]')).toBeNull();
    expect(document.querySelector('.cyextv-modes-btn')).toBeNull();
    const box = twitch.chatInput(document)!;
    box.textContent = '/nuke hi';
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    box.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(document.querySelector('.cyextv-mp')).toBeNull();
    expect(sent).toEqual([]);
  });
  it('shows nothing when mod tools are off, even for a mod', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = moderation({ sender: () => () => true });
    expect(f.enabled(settingsWith({ enabled: false }))).toBe(false);
  });
});

describe('line buttons', () => {
  it('keeps pin outside the inline controls and removes it on role loss', async () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1) + line('me', 'update', 2));
    const f = start(settingsWith({ buttons: ['pin'], slider: false }));
    feed(f);
    const msg = twitch.messages(document)[0]!;
    expect(msg.querySelector('[data-cyextv-pin]')).toBeNull();
    document.documentElement.dataset.cyextvRole = 'mod';
    await Promise.resolve();
    const pin = msg.querySelector<HTMLButtonElement>('[data-cyextv-pin]')!;
    expect(pin?.parentElement).toBe(msg);
    expect(twitch.messages(document)[1]!.querySelector('[data-cyextv-pin]')).not.toBeNull();
    const native = document.createElement('button');
    native.setAttribute('aria-label', 'Pin message');
    const act = vi.fn();
    native.onclick = act;
    msg.append(native);
    pin.click();
    expect(act).toHaveBeenCalledTimes(1);
    document.documentElement.dataset.cyextvRole = 'none';
    await Promise.resolve();
    expect(pin.isConnected).toBe(false);
    f.stop!();
  });

  it('appear for mods, in the order set, and send their command', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1) + line('modguy', 'hey', 2, 'moderator') + line('me', 'yo', 3) + line('chan', 'sup', 4));
    const f = start(settingsWith({ buttons: ['ban', 'delete', 'timeout'], timeouts: [600, 60] }));
    feed(f);
    const lines = twitch.messages(document);
    const acts = (i: number) => [...lines[i]!.querySelectorAll('[data-cyextv-mod-act]')].map((b) => b.getAttribute('data-cyextv-mod-act'));
    expect(acts(0)).toEqual(['ban', 'delete', 'timeout']);
    // Never on a mod's, your own, or the broadcaster's lines.
    expect(lines[1]!.querySelector('[data-cyextv-mod]')).toBeNull();
    expect(lines[2]!.querySelector('[data-cyextv-mod]')).toBeNull();
    expect(lines[3]!.querySelector('[data-cyextv-mod]')).toBeNull();
    const btn = (act: string) => lines[0]!.querySelector<HTMLButtonElement>(`[data-cyextv-mod-act="${act}"]`)!;
    expect(btn('timeout').getAttribute('aria-label')).toBe('Time out 10m');
    // The tooltip sits on the button's face: Kick finds names by `button[title]`.
    expect(btn('timeout').hasAttribute('title')).toBe(false);
    expect(btn('timeout').firstElementChild!.getAttribute('title')).toBe('Time out 10m');
    btn('timeout').click();
    btn('delete').click();
    btn('ban').click();
    expect(sent).toEqual(['/timeout nora 600', `/delete ${ID(1)}`, '/ban nora']);
    // The site's own nodes are only added to: the line still has its name and body.
    expect(lines[0]!.querySelector('.chat-author__display-name')!.textContent).toBe('nora');
    expect(document.querySelector('#cyextv-mod-toast')!.textContent).toContain('Ban: nora');
  });
  it('appear on lines already there once the role is known, and leave when it goes', async () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start();
    feed(f);
    expect(document.querySelector('[data-cyextv-mod]')).toBeNull();
    document.documentElement.dataset.cyextvRole = 'mod';
    await Promise.resolve();
    expect(document.querySelectorAll('[data-cyextv-mod]')).toHaveLength(1);
    document.documentElement.dataset.cyextvRole = 'none';
    await Promise.resolve();
    expect(document.querySelector('[data-cyextv-mod]')).toBeNull();
  });
  it('a mod badge on your own line is enough', () => {
    document.body.innerHTML = PAGE(line('me', 'hi', 1, 'moderator') + line('nora', 'hi', 2));
    const f = start();
    feed(f);
    expect(document.querySelectorAll('[data-cyextv-mod]')).toHaveLength(1);
  });
  it('warn asks for a reason first', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start(settingsWith({ buttons: ['warn'] }));
    feed(f);
    document.querySelector<HTMLButtonElement>('[data-cyextv-mod-act="warn"]')!.click();
    const input = document.querySelector<HTMLInputElement>('.cyextv-mp input')!;
    expect(document.activeElement).toBe(input);
    const warn = [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === 'Warn')!;
    warn.click();
    expect(sent).toEqual([]);
    input.value = 'no spam';
    warn.click();
    expect(sent).toEqual(['/warn nora no spam']);
    expect(document.querySelector('.cyextv-mp')).toBeNull();
  });
  it('the warn card stays in the window and hands focus back on Cancel', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    feed(start(settingsWith({ buttons: ['warn'] })));
    const opener = document.querySelector<HTMLButtonElement>('[data-cyextv-mod-act="warn"]')!;
    // A line at the very top: no room above it, so the card goes below.
    opener.getBoundingClientRect = () => ({ width: 20, height: 20, left: 40, top: 30, right: 60, bottom: 50, x: 40, y: 30, toJSON: () => ({}) });
    const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(150);
    opener.focus();
    opener.click();
    tall.mockRestore();
    const panel = document.querySelector<HTMLElement>('.cyextv-mp')!;
    expect(panel.style.top).toBe('56px');
    expect(panel.style.maxHeight).toBe(`${window.innerHeight - 50 - 14}px`);
    expect(panel.textContent).toContain('They must accept it to chat again.');
    [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(document.activeElement).toBe(opener);
  });
  it('on Kick: no delete or warn buttons, commands in Kick’s form', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML =
      '<div id="chatroom-messages"><div data-index="0"><div><div><button title="nora">nora</button></div><span aria-hidden="true">:&nbsp;</span><span>hi</span></div></div></div><div><div data-testid="chat-input" contenteditable="true"></div></div>';
    const f = start(settingsWith({ buttons: ['delete', 'timeout', 'warn', 'ban'] }), kick);
    feed(f, kick);
    const acts = [...document.querySelectorAll('[data-cyextv-mod-act]')].map((b) => b.getAttribute('data-cyextv-mod-act'));
    expect(acts).toEqual(['timeout', 'ban']);
    // Kick's unbreakable name row has to wrap with our buttons in it.
    expect(document.querySelector('[data-cyextv-mod]')!.parentElement!.hasAttribute('data-cyextv-modhead')).toBe(true);
    document.querySelector<HTMLButtonElement>('[data-cyextv-mod-act="timeout"]')!.click();
    expect(sent).toEqual(['/timeout nora 1']);
  });
});

describe('what a mod action says', () => {
  it('never says someone was banned when nothing was sent', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    feature = moderation({ sender: () => () => false });
    feature.start!(ctx(settingsWith({ buttons: ['ban'] })));
    feed(feature);
    document.querySelector<HTMLElement>('[data-cyextv-mod-act="ban"]')!.click();
    expect(document.querySelector('.cyextv-mod-note')).toBeNull();
    expect(document.body.textContent + (document.getElementById('cyextv-mod-toast')?.shadowRoot?.textContent ?? '')).toContain('Not sent: Ban: nora');
  });
  it('still sends on another page of the same channel', () => {
    history.replaceState(null, '', '/chan');
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start(settingsWith({ buttons: ['ban'] }));
    feed(f);
    const ban = () => document.querySelector<HTMLElement>('[data-cyextv-mod-act="ban"]')!.click();
    history.replaceState(null, '', '/chan/videos');
    ban();
    expect(sent).toEqual(['/ban nora']);
    history.replaceState(null, '', '/other');
    ban();
    expect(sent).toEqual(['/ban nora']);
    history.replaceState(null, '', '/');
  });
});

describe('mod slider', () => {
  function pointer(type: string, target: Element, x: number) {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0 }) as MouseEvent & { pointerId: number };
    Object.defineProperty(e, 'pointerId', { value: 1 });
    target.dispatchEvent(e);
  }
  it('shows what it will do while dragging and sends it on release', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start();
    feed(f);
    const msg = twitch.messages(document)[0]!;
    msg.getBoundingClientRect = () => ({ width: 316, height: 20, left: 0, top: 0, right: 316, bottom: 20, x: 0, y: 0, toJSON: () => ({}) });
    const grip = msg.querySelector('.cyextv-mod-grip')!;
    pointer('pointerdown', grip, 0);
    pointer('pointermove', grip, 30);
    expect(msg.querySelector('.cyextv-mod-slide')!.textContent).toBe('Time out 1m');
    pointer('pointermove', grip, 310);
    expect(msg.querySelector('.cyextv-mod-slide')!.textContent).toBe('Ban');
    pointer('pointermove', grip, 5);
    expect(msg.querySelector('.cyextv-mod-slide')!.textContent).toBe('Cancel');
    pointer('pointerup', grip, 5);
    expect(sent).toEqual([]);
    expect(msg.querySelector('.cyextv-mod-slide')).toBeNull();
    pointer('pointerdown', grip, 0);
    pointer('pointermove', grip, 170);
    pointer('pointerup', grip, 170);
    expect(sent).toEqual(['/timeout nora 3600']);
  });
  it('does nothing when the line is someone else’s by the time it is let go', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start();
    feed(f);
    const msg = twitch.messages(document)[0]!;
    const grip = msg.querySelector('.cyextv-mod-grip')!;
    const other = () => [msg, ...msg.querySelectorAll('[data-a-user]')].forEach((n) => n.setAttribute('data-a-user', 'pixelmoth'));
    pointer('pointerdown', grip, 0);
    pointer('pointermove', grip, 900);
    other();
    pointer('pointerup', grip, 900);
    expect(sent).toEqual([]);
    msg.querySelectorAll('[data-a-user]').forEach((n) => n.setAttribute('data-a-user', 'nora'));
    msg.setAttribute('data-a-user', 'nora');
    const key = (k: string) => grip.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('End');
    other();
    key('Enter');
    expect(sent).toEqual([]);
  });
  it('Escape cancels a drag', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start();
    feed(f);
    const grip = document.querySelector('.cyextv-mod-grip')!;
    pointer('pointerdown', grip, 0);
    pointer('pointermove', grip, 900);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pointer('pointerup', grip, 900);
    expect(sent).toEqual([]);
  });
  it('works from the keyboard', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start();
    feed(f);
    const grip = document.querySelector<HTMLElement>('.cyextv-mod-grip')!;
    expect(grip.tabIndex).toBe(0);
    const key = (k: string) => grip.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowRight');
    key('ArrowRight');
    expect(grip.getAttribute('aria-valuetext')).toBe('Time out 10m');
    key('End');
    expect(grip.getAttribute('aria-valuetext')).toBe('Ban');
    key('Escape');
    expect(sent).toEqual([]);
    key('ArrowRight');
    key('Enter');
    expect(sent).toEqual(['/timeout nora 60']);
  });
});

describe('user card mod bar', () => {
  const card = (login: string) => `<div data-a-target="viewer-card"><h4><a href="/${login}">${login}</a></h4></div>`;
  it.each([['', ''], ['<div role="tabpanel">', '</div>']])('protects a lead moderator even without a message in chat (%s)', async (before, after) => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE('');
    start();
    document.body.insertAdjacentHTML('beforeend', before + card('lead').replace('</h4>', '</h4><img alt="Lead Moderator" src="https://static-cdn.jtvnw.net/badges/v1/a/2"><button aria-label="Ban lead"></button>') + after);
    await raf();
    expect(document.querySelector('[data-cyextv-modbar]')).toBeNull();
    expect(document.querySelector('.cyextv-protected-action')).not.toBeNull();
  });
  it('has the presets, ban, unban, warn with a reason and delete-last', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'first', 1) + line('nora', 'second', 2) + line('bob', 'x', 3));
    const f = start(settingsWith({ cardHighlight: true }));
    feed(f);
    document.body.insertAdjacentHTML('beforeend', card('nora'));
    await raf();
    const bar = document.querySelector('[data-cyextv-modbar="nora"]')!;
    expect(bar).not.toBeNull();
    const buttons = [...bar.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['1m', '10m', '1h', '1d', 'Ban', 'Unban', 'Warn', 'Delete last message']);
    const click = (text: string) => [...bar.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
    click('Warn');
    expect(sent).toEqual([]);
    bar.querySelector('input')!.value = 'calm down';
    click('10m');
    click('Warn');
    click('Delete last message');
    click('Unban');
    expect(sent).toEqual(['/timeout nora 600 calm down', '/warn nora calm down', `/delete ${ID(2)}`, '/unban nora']);
    // Their lines are tinted while the card is open, and not anyone else's.
    const tinted = twitch.messages(document).map((m) => m.hasAttribute('data-cyextv-carded'));
    expect(tinted).toEqual([true, true, false]);
    document.querySelector('[data-a-target="viewer-card"]')!.remove();
    await raf();
    expect(document.querySelector('[data-cyextv-carded]')).toBeNull();
  });
  it('is not on the card of a mod, the broadcaster or yourself', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('modguy', 'x', 1, 'moderator'));
    const f = start();
    feed(f);
    for (const who of ['modguy', 'chan', 'me']) {
      document.querySelector('[data-a-target="viewer-card"]')?.remove();
      document.body.insertAdjacentHTML('beforeend', card(who));
      await raf();
      expect(document.querySelector('[data-cyextv-modbar]'), who).toBeNull();
    }
  });
  it('names its person, and takes them only from the card’s own name link', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('victim', 'x', 1, 'moderator') + line('troll', 'hey @victim look', 2));
    feed(start(settingsWith({ cardHighlight: true })));
    // The name in the header has no link: what is left are names in what they wrote.
    document.body.insertAdjacentHTML('beforeend', '<div data-a-target="viewer-card"><h4>troll</h4><button aria-label="Ban troll"></button><p>hey @victim look <a href="/victim">victim</a></p></div>');
    await raf();
    expect(document.querySelector('[data-cyextv-modbar]')).toBeNull();
    expect(document.querySelector('.cyextv-protected-action')).toBeNull();
    expect(document.querySelector('[data-cyextv-carded]')).toBeNull();
    document.querySelector('[data-a-target="viewer-card"] h4')!.innerHTML = '<a href="/troll">Troll</a>';
    await raf();
    expect(document.querySelector('[data-cyextv-modbar="troll"] .cyextv-mb-who')!.textContent).toBe('troll');
  });
  it('sends nothing once the card shows someone else, and is theirs then', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'first', 1) + line('bob', 'x', 2));
    feed(start());
    document.body.insertAdjacentHTML('beforeend', card('nora'));
    await raf();
    const press = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('[data-cyextv-modbar] button')].find((b) => b.textContent === text)!.click();
    // The site keeps the card's elements and only writes another name into them.
    document.querySelector('[data-a-target="viewer-card"] a')!.setAttribute('href', '/bob');
    for (const text of ['Ban', '10m', 'Delete last message']) press(text);
    expect(sent).toEqual([]);
    expect(document.querySelector('#cyextv-mod-toast')!.textContent).toMatch(/^Not sent: .*The card shows someone else now\.$/);
    await raf();
    expect(document.querySelector('.cyextv-mb-who')!.textContent).toBe('bob');
    press('Ban');
    expect(sent).toEqual(['/ban bob']);
  });
  it('sits above our notes and messages sections', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE('');
    const f = start();
    document.body.insertAdjacentHTML('beforeend', '<div data-a-target="viewer-card"><h4><a href="/nora">nora</a></h4><div data-cyextv-usercard-notes></div><div data-cyextv-usercard></div></div>');
    feed(f);
    await raf();
    const kids = [...document.querySelector('[data-a-target="viewer-card"]')!.children].map((c) => c.getAttributeNames().find((a) => a.startsWith('data-cyextv')) ?? c.tagName);
    expect(kids).toEqual(['H4', 'data-cyextv-modbar', 'data-cyextv-usercard-notes', 'data-cyextv-usercard']);
    const del = [...document.querySelectorAll<HTMLButtonElement>('[data-cyextv-modbar] button')].find((b) => b.textContent === 'Delete last message')!;
    expect(del.disabled).toBe(true);
    expect(del.hidden).toBe(true);
  });
});

describe('chat mode menu', () => {
  it('sends each mode as its command; clear asks twice', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE('');
    start();
    const b = document.querySelector<HTMLButtonElement>('.cyextv-modes-btn')!;
    expect(b.getAttribute('aria-label')).toBe('Chat modes');
    b.click();
    expect(b.getAttribute('aria-expanded')).toBe('true');
    const panel = document.querySelector('.cyextv-mp')!;
    const press = (label: string) => panel.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
    press('Slow mode, 30s');
    press('Slow mode off');
    press('Followers-only, any follower');
    press('Followers-only, followed 1d');
    press('Subscribers-only on');
    press('Emote-only on');
    press('Unique chat off');
    const clear = [...panel.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent === 'Clear chat')!;
    // Room for both labels from the start, so the button beside it never moves.
    expect(clear.dataset.wide).toBe('Click again to clear');
    clear.click();
    expect(clear.textContent).toBe(clear.dataset.wide);
    expect(sent).not.toContain('/clear');
    clear.click();
    expect(sent).toEqual(['/slow 30', '/slowoff', '/followers 0m', '/followers 1d', '/subscribers', '/emoteonly', '/uniquechatoff', '/clear']);
    expect(document.querySelector('.cyextv-mp')).toBeNull();
  });
  it('Escape closes it', () => {
    document.documentElement.dataset.cyextvRole = 'broadcaster';
    document.body.innerHTML = PAGE('');
    start();
    document.querySelector<HTMLButtonElement>('.cyextv-modes-btn')!.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.cyextv-mp')).toBeNull();
  });
});

describe('/nuke in the message box', () => {
  function type(text: string) {
    const box = twitch.chatInput(document)!;
    box.textContent = text;
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    box.dispatchEvent(e);
    return e;
  }
  it('is caught, shows how many people, skips mods, you and the broadcaster, and can be undone', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'buy followers', 1) + line('b', 'BUY FOLLOWERS', 2) + line('modguy', 'buy followers', 3, 'moderator') + line('me', 'buy followers', 4) + line('chan', 'buy followers', 5) + line('c', 'hello', 6));
    const f = start(settingsWith({ nuke: true }));
    feed(f);
    const e = type('/nuke buy followers ban');
    expect(e.defaultPrevented).toBe(true);
    expect(boxText(twitch.chatInput(document)!)).toBe('');
    const panel = document.querySelector('.cyextv-mp')!;
    expect(panel.textContent).toContain('Ban 2 people');
    expect(panel.textContent).toContain('Powerful');
    expect(panel.querySelector('.cyextv-mp-names')!.textContent).toBe('a, b');
    // Cancel has focus, so a second Enter doesn't confirm.
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(sent).toEqual([]);
    [...panel.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Ban 2')!.click();
    expect(sent).toEqual(['/ban a nuked', '/ban b nuked']);
    expect(document.querySelector('.cyextv-mp')!.textContent).toContain('Nuke: 2 of 2 sent');
    type('/nuke undo');
    expect(sent.slice(2)).toEqual(['/unban a', '/unban b']);
    type('/nuke undo');
    expect(document.querySelector('#cyextv-mod-toast')!.textContent).toContain('No nuke to undo');
  });
  it('is caught by the send button too, which still sends other words', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'spam', 1));
    feed(start(settingsWith({ nuke: true })));
    const clicked = vi.fn();
    const button = twitch.sendButton(document)!;
    button.addEventListener('click', clicked);
    twitch.chatInput(document)!.textContent = '/nuke spam ban';
    button.click();
    expect(clicked).not.toHaveBeenCalled();
    expect(boxText(twitch.chatInput(document)!)).toBe('');
    expect(document.querySelector('.cyextv-mp')!.textContent).toContain('Ban 1 person');
    twitch.chatInput(document)!.textContent = 'hello';
    button.click();
    expect(clicked).toHaveBeenCalledOnce();
  });
  it('says so when nobody matched, and leaves other commands to the site', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'hello', 1));
    const f = start(settingsWith({ nuke: true }));
    feed(f);
    type('/nuke buy followers');
    expect(document.querySelector('#cyextv-mod-toast')!.textContent).toContain('Nobody said that');
    expect(type('/ban someone').defaultPrevented).toBe(false);
  });
  it('is left to the site while the setting is off', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'buy followers', 1));
    const f = start();
    feed(f);
    expect(type('/nuke buy').defaultPrevented).toBe(false);
    expect(document.querySelector('.cyextv-mp')).toBeNull();
  });
  it('looks back only as far as asked', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('old', 'spam spam', 1));
    const f = start(settingsWith({ nuke: true }));
    feed(f);
    now += 60_000;
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.insertAdjacentHTML('beforeend', line('new', 'spam spam', 2));
    f.message!(twitch.messages(document)[1]!, { sender: null, login: 'new', text: 'spam spam', at: now });
    type('/nuke spam timeout 5m 30s');
    expect(document.querySelector('.cyextv-mp')!.textContent).toContain('Time out 5m: 1 person');
    expect(document.querySelector('.cyextv-mp-names')!.textContent).toBe('new');
  });
});

describe('mod-only highlights', () => {
  it('tints flagged lines for mods, per setting', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'x', 1) + line('b', 'y', 2) + line('c', 'z', 3));
    const [a, b, c] = twitch.messages(document);
    a!.setAttribute('data-cyextv-flags', 'monitored');
    b!.setAttribute('data-cyextv-flags', 'returning');
    c!.setAttribute('data-cyextv-flags', 'nonsense');
    const f = start();
    feed(f);
    expect(a!.getAttribute('data-cyextv-modflag')).toBe('monitored');
    expect(a!.querySelector('.cyextv-mod-flag')!.textContent).toBe('Monitored');
    // Returning chatters are off by default.
    expect(b!.hasAttribute('data-cyextv-modflag')).toBe(false);
    expect(c!.hasAttribute('data-cyextv-modflag')).toBe(false);
    expect(document.querySelector('#cyextv-moderation')!.textContent).toContain('[data-cyextv-modflag="monitored"]');
  });
});

describe('sending through the message box', () => {
  it('types the command, presses Enter, then puts the draft back', () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = PAGE('');
      const box = twitch.chatInput(document)!;
      box.textContent = 'my draft';
      const seenText: string[] = [];
      box.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        seenText.push(boxText(box));
        e.preventDefault();
        box.textContent = '';
      });
      const clicked = vi.fn();
      twitch.sendButton(document)!.addEventListener('click', clicked);
      const send = chatSender(document, twitch);
      expect(send('/ban nora')).toBe(true);
      expect(boxText(box)).toBe('/ban nora');
      vi.advanceTimersByTime(30);
      expect(seenText).toEqual(['/ban nora']);
      expect(clicked).not.toHaveBeenCalled();
      vi.advanceTimersByTime(120);
      expect(boxText(box)).toBe('my draft');
    } finally {
      vi.useRealTimers();
    }
  });
  it('clicks the send button when the box ignores Enter', () => {
    vi.useFakeTimers();
    try {
      document.body.innerHTML = PAGE('');
      const clicked = vi.fn();
      twitch.sendButton(document)!.addEventListener('click', clicked);
      chatSender(document, twitch)('/slow 30');
      vi.advanceTimersByTime(30);
      expect(clicked).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
  it('fails without a message box', () => {
    document.body.innerHTML = '';
    expect(chatSender(document, twitch)('/ban x')).toBe(false);
  });
});

describe('keep messages on clear chat', () => {
  it('keeps copies when every line goes at once, not when old lines are pruned', async () => {
    document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3) + line('d', 'four', 4));
    const f = keepOnClear();
    feature = f;
    f.start!(ctx(settingsWith()));
    const list = twitch.chatList(document)!;
    list.firstElementChild!.remove();
    await Promise.resolve();
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    list.replaceChildren();
    await Promise.resolve();
    const kept = document.querySelector('[data-cyextv-cleared]')!;
    expect(kept).not.toBeNull();
    expect(kept.nextElementSibling).toBe(list);
    expect(kept.textContent).toContain('two');
    expect(kept.textContent).toContain('four');
    // The copies don't count as chat lines.
    expect(twitch.messages(document)).toHaveLength(0);
  });
  it('share the room with a list that scrolls by itself, and can be put away', async () => {
    document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3));
    const f = keepOnClear();
    feature = f;
    const list = twitch.chatList(document) as HTMLElement;
    f.start!({ ...ctx(settingsWith()), site: { ...twitch, chatScroller: () => list } });
    list.replaceChildren();
    await Promise.resolve();
    const room = list.parentElement!;
    expect(room.hasAttribute('data-cyextv-cleared-in')).toBe(true);
    expect(document.getElementById('cyextv-keepOnClear')!.textContent).toMatch(/\[data-cyextv-cleared-in\]>\[data-cyextv-cleared\]\{[^}]*max-height:40%;overflow-y:auto/);
    document.querySelector<HTMLButtonElement>('.cyextv-cleared-hide')!.click();
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    expect(room.hasAttribute('data-cyextv-cleared-in')).toBe(false);
  });
  it('can still be put away after a settings change, which makes the feature anew', async () => {
    document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3));
    const list = twitch.chatList(document) as HTMLElement;
    const c = () => ({ ...ctx(settingsWith()), site: { ...twitch, chatScroller: () => list } });
    const before = keepOnClear();
    before.start!(c());
    list.replaceChildren();
    await Promise.resolve();
    before.stop!();
    const f = keepOnClear();
    feature = f;
    f.start!(c());
    const hide = document.querySelectorAll<HTMLButtonElement>('.cyextv-cleared-hide');
    expect(hide).toHaveLength(1);
    hide[0]!.click();
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
  });
  it('are not shown in another channel, also when a restart follows', async () => {
    history.replaceState(null, '', '/one');
    document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3));
    const f = keepOnClear();
    feature = f;
    f.start!(ctx(settingsWith()));
    twitch.chatList(document)!.replaceChildren();
    await Promise.resolve();
    expect(document.querySelector('[data-cyextv-cleared]')).not.toBeNull();
    f.stop!();
    f.start!(ctx(settingsWith()));
    expect(document.querySelector('[data-cyextv-cleared]')).not.toBeNull();
    history.replaceState(null, '', '/two');
    f.stop!();
    f.start!(ctx(settingsWith()));
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    history.replaceState(null, '', '/');
  });
  it('go away when the page moves to another channel with the same list', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      history.replaceState(null, '', '/one');
      document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3));
      const f = keepOnClear();
      feature = f;
      f.start!(ctx(settingsWith()));
      twitch.chatList(document)!.replaceChildren();
      await Promise.resolve();
      vi.advanceTimersByTime(2000);
      expect(document.querySelector('[data-cyextv-cleared]')).not.toBeNull();
      history.replaceState(null, '', '/two');
      vi.advanceTimersByTime(2000);
      expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
      f.stop!();
    } finally {
      history.replaceState(null, '', '/');
      vi.useRealTimers();
    }
  });
  it('keeps the names on Kick, and the lines one below the other', async () => {
    document.body.innerHTML = kickChatList(['one', 'two', 'three']);
    const f = keepOnClear();
    feature = f;
    f.start!(ctx(settingsWith(), kick));
    for (const m of kick.messages(document)) m.remove();
    await Promise.resolve();
    const kept = document.querySelector('[data-cyextv-cleared]')!;
    expect(kept.textContent).toContain('nora');
    expect(kept.querySelector('button:not(.cyextv-cleared-hide)')).toBeNull();
    const row = kept.children[1] as HTMLElement;
    expect([row.style.position, row.style.transform]).toEqual(['static', 'none']);
  });
  it('is on by default', () => {
    expect(keepOnClear().enabled(DEFAULTS)).toBe(true);
  });
});

describe('/nuke keeps going', () => {
  it('with nobody to act on yet it says so instead of “0 people”', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'hello', 1));
    feed(start(settingsWith({ nuke: true })));
    const box = twitch.chatInput(document)!;
    box.textContent = '/nuke spam ban 30s+10s';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const panel = document.querySelector('.cyextv-mp')!;
    expect(panel.textContent).toContain('Nobody said “spam” in the last 30s. Ban anyone who says it in the next 10s.');
    expect([...panel.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Start', 'Cancel']);
  });
  it('acts on new matches for the asked time, once per person', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'spam', 1));
    const f = start(settingsWith({ nuke: true }));
    feed(f);
    const box = twitch.chatInput(document)!;
    box.textContent = '/nuke spam timeout 1m 30s+10s';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(document.querySelector('.cyextv-mp')!.textContent).toContain('and anyone who says it in the next 10s');
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === 'Time out 1')!.click();
    expect(sent).toEqual(['/timeout a 60 nuked']);
    const list = twitch.chatList(document)!;
    const say = (login: string, text: string, n: number, badges = '') => {
      list.insertAdjacentHTML('beforeend', line(login, text, n, badges));
      const m = twitch.messages(document).at(-1)!;
      f.message!(m, { sender: null, login, text, at: now });
    };
    now += 2000;
    say('z', 'more spam', 2);
    say('z', 'spam again', 3);
    say('modguy', 'spam', 4, 'moderator');
    say('y', 'hello', 5);
    now += 20_000;
    say('x', 'spam', 6);
    expect(sent).toEqual(['/timeout a 60 nuked', '/timeout z 60 nuked']);
  });
});

describe('page script readers', () => {
  const withFiber = (el: Element, chain: Record<string, unknown>[]) => {
    let fiber: { memoizedProps: unknown; return: unknown } | null = null;
    for (const props of [...chain].reverse()) fiber = { memoizedProps: props, return: fiber };
    (el as unknown as Record<string, unknown>)['__reactFiber$test'] = fiber;
  };
  it('reads a Twitch line’s id, badges and flags, loosely and safely', async () => {
    const { twitchLine, twitchViewerRole } = await import('../src/main/react');
    const el = document.createElement('div');
    withFiber(el, [{}, { message: { id: ID(7), user: { userID: '1' }, badges: { moderator: '1', 'bad name!': '1', vip: '1' }, lowTrustUserTreatment: { treatment: 'ACTIVE_MONITORING' }, isReturningChatter: true } }]);
    expect(twitchLine(el)).toEqual({ id: ID(7), badges: 'moderator,vip', flags: 'monitored,returning' });
    const odd = document.createElement('div');
    withFiber(odd, [{ message: { id: '<img>', user: {}, badges: 'x' } }]);
    expect(twitchLine(odd)).toEqual({ id: null, badges: '', flags: '' });
    const room = document.createElement('div');
    withFiber(room, [{}, { isCurrentUserModerator: false, currentUserLogin: 'Chan', channelLogin: 'chan' }]);
    expect(twitchViewerRole(room)).toBe('broadcaster');
    withFiber(room, [{ isCurrentUserModerator: true, currentUserLogin: 'me', channelLogin: 'chan' }]);
    expect(twitchViewerRole(room)).toBe('mod');
    withFiber(room, [{ isCurrentUserModerator: false }]);
    expect(twitchViewerRole(room)).toBe('none');
    withFiber(room, [{ somethingElse: 1 }]);
    expect(twitchViewerRole(room)).toBeNull();
  });
});

describe('messages known by their ID (Kick makes its rows anew again and again)', () => {
  const T = 1_000_000;
  const enter = (text: string) => {
    const box = twitch.chatInput(document)!;
    box.textContent = text;
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  };
  const press = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === text)!.click();
  /** A line drawn (again) for a message. */
  const draw = (f: Feature, login: string, text: string, n: number, more: Partial<MessageInfo> = {}) => {
    twitch.chatList(document)!.insertAdjacentHTML('beforeend', line(login, text, n));
    const el = twitch.messages(document).at(-1)!;
    f.message!(el, { sender: null, login, text, at: now, id: ID(n), sent: now, ...more });
    return el;
  };
  const hear = (f: Feature, login: string, text: string, n: number, more: Partial<HeardInfo> = {}) =>
    f.heard!({ sender: null, login, text, at: now, id: ID(n), sent: now, badges: [], replyTo: null, name: login, color: '', ...more });
  const open = (over: Partial<Settings['mod']> = {}) => {
    now = T;
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE('');
    return start(settingsWith({ nuke: true, ...over }));
  };

  it('a running nuke never acts on an old row that is drawn again', () => {
    const f = open();
    enter('/nuke spam ban 30s+30s');
    press('Start');
    now += 1000;
    draw(f, 'old', 'spam', 1, { at: 0, sent: T - 600_000 });
    draw(f, 'late', 'spam', 2, { sent: T - 5000 });
    expect(sent).toEqual([]);
    draw(f, 'new', 'spam', 3);
    expect(sent).toEqual(['/ban new nuked']);
  });
  it('a running nuke judges each message once', () => {
    const f = open();
    draw(f, 'known', 'spam', 1, { sent: undefined });
    now += 60_000;
    enter('/nuke spam ban 30s+30s');
    press('Start');
    now += 1000;
    // The same message in a new row, as if it were news.
    draw(f, 'known', 'spam', 1, { sent: undefined });
    expect(sent).toEqual([]);
  });
  it('messages without a row count, back and ahead, and not again with their row', () => {
    const f = open();
    hear(f, 'a', 'spam', 1);
    hear(f, 'modguy', 'spam', 2, { badges: ['moderator'] });
    hear(f, 'past', 'spam', 3, { at: 0 });
    enter('/nuke spam ban 30s+30s');
    press('Ban 1');
    now += 1000;
    hear(f, 'b', 'spam', 4);
    draw(f, 'b', 'spam', 4, { told: true });
    hear(f, 'c', 'spam', 5, { badges: ['moderator'] });
    expect(sent).toEqual(['/ban a nuked', '/ban b nuked']);
  });
  it('undo takes back the last nuke’s people only, then those of one that still watches', () => {
    const f = open();
    hear(f, 'a', 'other', 1);
    enter('/nuke spam ban 30s+60s');
    press('Start');
    enter('/nuke other timeout 1m 30s');
    press('Time out 1');
    now += 1000;
    hear(f, 'b', 'spam', 2);
    expect(sent).toEqual(['/timeout a 60 nuked', '/ban b nuked']);
    enter('/nuke undo');
    expect(sent.slice(2)).toEqual(['/untimeout a']);
    enter('/nuke undo');
    expect(sent.slice(3)).toEqual(['/unban b']);
    now += 1000;
    hear(f, 'c', 'spam', 3);
    expect(sent).toHaveLength(4);
  });
  it('your own message says you are a mod, also when it isn’t drawn', () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const f = start(settingsWith({ buttons: ['ban'] }));
    feed(f);
    hear(f, 'boss', 'x', 2, { badges: ['moderator'] });
    expect(document.querySelector('[data-cyextv-mod-act]')).toBeNull();
    hear(f, 'me', 'mine', 3, { badges: ['moderator'] });
    expect(document.querySelector('[data-cyextv-mod-act="ban"]')).not.toBeNull();
  });
  it('you stay a mod over a settings change with nothing of yours to be seen any more', async () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const again = (settings: Settings, login = 'chan') => {
      feature!.stop!();
      document.querySelectorAll('[data-cyextv-mod]').forEach((n) => n.remove());
      feature = moderation();
      feature.start!({ ...ctx(settings), channel: () => ({ platform: 'twitch', id: '1', login }) });
      return !!document.querySelector('[data-cyextv-mod-act="ban"]');
    };
    const s = settingsWith({ buttons: ['ban'] });
    const asMod = () => hear(feature!, 'me', 'mine', 3, { badges: ['moderator'] });
    start(s);
    asMod();
    expect(again(s)).toBe(true);
    expect(again(s)).toBe(true);
    // Not elsewhere, nor for someone else, nor later on.
    expect(again(s, 'other')).toBe(false);
    await Promise.resolve();
    expect(again(s)).toBe(false);
    asMod();
    expect(again({ ...s, chat: { ...s.chat, myNames: ['another'] } })).toBe(false);
    await Promise.resolve();
    expect(again(s)).toBe(false);
    asMod();
    feature!.stop!();
    await Promise.resolve();
    expect(again(s)).toBe(false);
  });
  it('the note stays on an old line drawn anew that the log has forgotten', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE('');
    const f = start(settingsWith({ buttons: ['ban'] }), { ...twitch, sent: (m) => ({ id: m.getAttribute('data-cyextv-msgid')!, at: 0 }) });
    const old = draw(f, 'nora', 'old', 1);
    now += 6 * 60_000;
    draw(f, 'nora', 'new', 2).querySelector<HTMLElement>('[data-cyextv-mod-act="ban"]')!.click();
    expect(old.querySelector('.cyextv-mod-note')!.textContent).toBe('(banned)');
    old.remove();
    expect(draw(f, 'nora', 'old', 1, { at: 0 }).querySelector('.cyextv-mod-note')?.textContent).toBe('(banned)');
  });
  it('rows made anew don’t push real messages out of the log', () => {
    const log = new SeenLog();
    log.add({ login: 'a', text: 'x', at: T, id: 'a', badges: [] });
    for (let i = 0; i < 5000; i++) log.add({ login: 'b', text: 'y', at: T + i, id: `b${i % 300}`, badges: [] });
    expect(log.size).toBe(301);
    expect(log.lastOf('a')).not.toBeNull();
  });
  it('the note stays on a line that is drawn again, also one not drawn at the time', () => {
    const f = open({ buttons: ['ban'] });
    const first = draw(f, 'nora', 'hi', 1);
    hear(f, 'nora', 'undrawn', 2);
    first.querySelector<HTMLElement>('[data-cyextv-mod-act="ban"]')!.click();
    expect(first.querySelector('.cyextv-mod-note')!.textContent).toBe('(banned)');
    first.remove();
    expect(draw(f, 'nora', 'hi', 1, { at: 0 }).querySelector('.cyextv-mod-note')?.textContent).toBe('(banned)');
    expect(draw(f, 'nora', 'undrawn', 2, { at: 0 }).querySelector('.cyextv-mod-note')?.textContent).toBe('(banned)');
    expect(draw(f, 'nora', 'later', 3).querySelector('.cyextv-mod-note')).toBeNull();
  });
});

describe('what really went out', () => {
  let where = 'chan';
  let box: HTMLElement;
  let went: string[];
  const toastText = () => document.querySelector('#cyextv-mod-toast')?.textContent ?? '';
  const act = (login: string) => twitch.messages(document).find((m) => twitch.login(m) === login)!.querySelector<HTMLElement>('[data-cyextv-mod-act="ban"]')!.click();
  /** The feature with its own sender, on a box that sends with Enter. */
  function open(lines: string, over: Partial<Settings['mod']> = {}) {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(lines);
    box = twitch.chatInput(document)!;
    went = [];
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.defaultPrevented) return;
      e.preventDefault();
      went.push(boxText(box));
      box.textContent = '';
    });
    feature = moderation();
    feature.start!(ctx(settingsWith({ nuke: true, buttons: ['ban'], ...over })));
    feed(feature);
  }
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    feature?.stop?.();
    feature = null;
    history.replaceState(null, '', '/');
    vi.useRealTimers();
  });

  it('typing into the command stops it: it says so, and the draft comes back with what was typed', () => {
    open(line('nora', 'hi', 1));
    box.textContent = 'my dra';
    act('nora');
    expect(boxText(box)).toBe('/ban nora');
    box.textContent += 'ft';
    vi.advanceTimersByTime(500);
    expect(went).toEqual([]);
    expect(boxText(box)).toBe('my draft');
    expect(toastText()).toBe('Not sent: Ban: nora');
    expect(document.querySelector('.cyextv-mod-note')).toBeNull();
  });
  it('says banned only once it went, and keeps what is typed right after', () => {
    open(line('nora', 'hi', 1));
    box.textContent = 'my dra';
    act('nora');
    expect(toastText()).toBe('');
    vi.advanceTimersByTime(30);
    expect(went).toEqual(['/ban nora']);
    expect(toastText()).toBe('');
    box.textContent = 'ft';
    vi.advanceTimersByTime(120);
    expect(toastText()).toContain('Ban: nora');
    expect(document.querySelector('.cyextv-mod-note')!.textContent).toBe('(banned)');
    expect(boxText(box)).toBe('my draft');
  });
  it.each([
    ['words in the middle', '/ban xy nora', 'draft xy '],
    ['a piece of the command', '/ban no', 'draft '],
    ['a piece of it and more', '/ban nox', 'draft x'],
    ['other words', 'hello', 'draft hello'],
    ['the draft, not replaced', 'draft /ban nora', 'draft '],
  ])('never leaves the command behind: %s', (_, now, after) => {
    open('');
    box.textContent = 'draft ';
    const done = vi.fn();
    chatSender(document, twitch)('/ban nora', done);
    box.textContent = now;
    vi.advanceTimersByTime(500);
    expect(done.mock.calls).toEqual([[false]]);
    expect(went).toEqual([]);
    expect(boxText(box)).toBe(after);
  });
  it('a nuke counts and notes what went, and undo leaves the others out', () => {
    open(line('a', 'spam', 1) + line('b', 'spam', 2));
    box.textContent = '/nuke spam ban';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === 'Ban 2')!.click();
    expect(document.querySelector('.cyextv-mod-note')).toBeNull();
    box.textContent += 'x';
    vi.advanceTimersByTime(30);
    expect(document.querySelector('.cyextv-mp')!.textContent).toContain('0 of 2 sent (1 failed)');
    vi.advanceTimersByTime(500);
    expect(went).toEqual(['/ban b nuked']);
    expect([...document.querySelectorAll('.cyextv-mod-note')].map((n) => twitch.login(n.closest('[data-a-user]')!))).toEqual(['b']);
    box.textContent = '/nuke undo';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    vi.advanceTimersByTime(2000);
    expect(went.slice(1)).toEqual(['/unban b']);
  });
  it('the next command waits until the one before is settled', () => {
    const settle: ((ok: boolean) => void)[] = [];
    const typed: string[] = [];
    const done: [boolean, number][] = [];
    const q = new CommandQueue((t, d) => (typed.push(t), void settle.push(d)));
    q.push(['/a', '/b'], 'g', (ok, i) => done.push([ok, i]));
    vi.advanceTimersByTime(5000);
    expect(typed).toEqual(['/a']);
    settle[0]!(true);
    settle[0]!(false);
    expect(typed).toEqual(['/a', '/b']);
    q.stop();
    settle[1]!(true);
    expect(done).toEqual([[true, 0], [false, 1]]);
  });
  it.each([
    ['another channel', (f: Feature) => {
      where = 'other';
      f.message!(twitch.messages(document)[0]!, { sender: null, login: 'x', text: 'y', at: now });
    }],
    ['the role goes', () => {
      document.documentElement.dataset.cyextvRole = 'none';
      vi.advanceTimersByTime(1000);
    }],
    ['a settings change', (f: Feature) => f.stop!()],
  ])('says what is dropped: %s', (_, change) => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('a', 'hi', 1) + line('b', 'hi', 2) + line('c', 'hi', 3));
    where = 'chan';
    // The first stays unsettled, the others wait for it.
    const f = (feature = moderation({ sender: () => () => undefined }));
    f.start!({ ...ctx(settingsWith({ buttons: ['ban'] })), channel: () => ({ platform: 'twitch', id: '1', login: where }) });
    feed(f);
    for (const login of ['a', 'b', 'c']) act(login);
    change(f);
    expect(toastText()).toBe('Not sent: Ban: a and 2 more');
    // The restart that follows leaves it up.
    if (_ === 'a settings change') {
      f.start!(ctx(settingsWith()));
      expect(toastText()).toBe('Not sent: Ban: a and 2 more');
    }
  });
});

describe('an old list in a new channel', () => {
  afterEach(() => history.replaceState(null, '', '/'));
  it('emptied after one more line is no clear, and a clear there later is', async () => {
    history.replaceState(null, '', '/one');
    document.body.innerHTML = PAGE(line('a', 'one', 1) + line('b', 'two', 2) + line('c', 'three', 3));
    const f = (feature = keepOnClear());
    f.start!(ctx(settingsWith()));
    const list = twitch.chatList(document)!;
    const add = async (n: number) => {
      list.insertAdjacentHTML('beforeend', line('d', `line ${n}`, n));
      f.message!(twitch.messages(document).at(-1)!, { sender: null, login: 'd', text: '', at: now });
      await Promise.resolve();
    };
    history.replaceState(null, '', '/two');
    await add(4);
    list.replaceChildren();
    await Promise.resolve();
    expect(document.querySelector('[data-cyextv-cleared]')).toBeNull();
    for (const n of [5, 6, 7]) await add(n);
    list.replaceChildren();
    await Promise.resolve();
    expect(document.querySelectorAll('[data-cyextv-cleared] > *')).toHaveLength(4);
  });
});

describe('the box between two commands', () => {
  let box: HTMLElement;
  let went: string[];
  const six = ['anna', 'bert', 'carl', 'dora', 'emil', 'finn'].map((n) => `/ban ${n}`);
  /** The real queue and sender; `slowest` for timers of a tab in the background, `take` what the site does on Enter. */
  function run(texts: string[], take: () => void, slowest = 0) {
    document.body.innerHTML = PAGE('');
    box = twitch.chatInput(document)!;
    box.textContent = 'hello';
    went = [];
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      take();
    });
    const later = (fn: () => void, ms: number) => setTimeout(fn, Math.max(ms, slowest));
    const send = chatSender(document, twitch, later);
    const done: boolean[] = [];
    const q = new CommandQueue((t, d, entered) => (send(t, d, entered) ? undefined : false), undefined, { now: () => Date.now(), set: later, clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) });
    q.push(texts, 'g', (ok) => done.push(ok));
    return done;
  }
  const taken = () => {
    went.push(boxText(box));
    box.textContent = '';
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('is the viewer’s again before the next one, also with the slow timers of a background tab', () => {
    const done = run(six, taken, 1000);
    vi.advanceTimersByTime(60_000);
    expect(went).toEqual(six);
    expect(done).toEqual(six.map(() => true));
    expect(boxText(box)).toBe('hello');
  });
  it('a command from elsewhere (a click on a name) waits for the one in the box, and the draft comes back', () => {
    run([six[0]!], taken);
    const done = vi.fn();
    vi.advanceTimersByTime(10);
    chatSender(document, twitch)('/timeout nora 60', done);
    expect(boxText(box)).toBe('/ban anna');
    vi.advanceTimersByTime(1000);
    expect(went).toEqual(['/ban anna', '/timeout nora 60']);
    expect(done.mock.calls).toEqual([[true]]);
    expect(boxText(box)).toBe('hello');
  });
  it('one that waits too long, or for another chat, isn’t sent', () => {
    history.replaceState(null, '', '/chan');
    try {
      run([], () => {});
      const send = chatSender(document, twitch);
      const done = [1, 2, 3, 4].map(() => vi.fn());
      done.forEach((d, i) => send(`/ban p${i}`, d));
      vi.advanceTimersByTime(5000);
      // Each takes over 2 s to fail here: the last one's turn never came.
      expect(done.map((d) => d.mock.calls)).toEqual([[[false]], [[false]], [], [[false]]]);
      vi.advanceTimersByTime(5000);
      expect(boxText(box)).toBe('hello');
      run([], taken);
      send('/ban one');
      const late = vi.fn();
      send('/ban two', late);
      vi.advanceTimersByTime(30);
      history.replaceState(null, '', '/other');
      vi.advanceTimersByTime(1000);
      expect(went).toEqual(['/ban one']);
      expect(late.mock.calls).toEqual([[false]]);
    } finally {
      history.replaceState(null, '', '/');
    }
  });
  it.each([['taken', true], ['refused', false]] as const)('a command %s after a change of channel leaves the same box its words', (_, ok) => {
    history.replaceState(null, '', '/chan');
    try {
      run([six[0]!], ok ? taken : () => {});
      vi.advanceTimersByTime(40);
      history.replaceState(null, '', '/other');
      vi.advanceTimersByTime(5000);
      expect(boxText(box)).toBe('hello');
      // A new box in another channel is not theirs.
      history.replaceState(null, '', '/chan');
      run([six[1]!], ok ? taken : () => {});
      vi.advanceTimersByTime(40);
      history.replaceState(null, '', '/other');
      box.replaceWith(box.cloneNode());
      vi.advanceTimersByTime(5000);
      expect(boxText(twitch.chatInput(document)!)).toBe('');
    } finally {
      history.replaceState(null, '', '/');
    }
  });
  it('a site that ignores Enter took nothing: each one failed, and the first draft is back', () => {
    const done = run(six, () => {});
    vi.advanceTimersByTime(60_000);
    expect(done).toEqual(six.map(() => false));
    expect(boxText(box)).toBe('hello');
  });
  it('a slow site did take it', () => {
    const done = run(six.slice(0, 2), () => setTimeout(taken, 900));
    vi.advanceTimersByTime(10_000);
    expect(went).toEqual(six.slice(0, 2));
    expect(done).toEqual([true, true]);
    expect(boxText(box)).toBe('hello');
  });
  it('one that was entered before the queue stopped still tells its outcome', () => {
    const outcomes: ((ok: boolean) => void)[] = [];
    const done: [string, boolean][] = [];
    const q = new CommandQueue((_, d, entered) => void (outcomes.push(d), entered()));
    q.push(['/a', '/b'], 'g', (ok, i) => done.push([['a', 'b'][i]!, ok]));
    q.stop();
    expect(done).toEqual([['b', false]]);
    outcomes[0]!(true);
    expect(done).toEqual([['b', false], ['a', true]]);
  });
});

describe('a nuke under way', () => {
  const typed: { text: string; done: (ok: boolean) => void }[] = [];
  const texts = () => typed.map((t) => t.text);
  const buttonOf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === text);
  const enter = (text: string) => {
    const box = twitch.chatInput(document)!;
    box.textContent = text;
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  };
  const nuked = (command: string) => {
    typed.length = 0;
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(['a', 'b', 'c'].map((l, i) => line(l, 'spam', i + 1)).join(''));
    feature = moderation({ sender: () => (text, done) => void typed.push({ text, done }) });
    feature.start!(ctx(settingsWith({ nuke: true })));
    feed(feature);
    enter(command);
    buttonOf(command.includes('ban') ? 'Ban 3' : 'Time out 3')!.click();
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    feature?.stop?.();
    feature = null;
    vi.useRealTimers();
  });

  it('is stopped by undo, which takes back only the people it reached', () => {
    nuked('/nuke spam ban');
    typed[0]!.done(true);
    vi.advanceTimersByTime(400);
    expect(texts()).toEqual(['/ban a nuked', '/ban b nuked']);
    enter('/nuke undo');
    vi.advanceTimersByTime(400);
    expect(texts()).toHaveLength(2);
    typed[1]!.done(false);
    vi.advanceTimersByTime(400);
    typed[2]!.done(true);
    vi.advanceTimersByTime(5000);
    expect(texts()).toEqual(['/ban a nuked', '/ban b nuked', '/unban a']);
  });
  it('keeps its card with Stop through clicks and Escape, and gets it back after another card', () => {
    nuked('/nuke spam ban');
    const card = document.querySelector<HTMLElement>('.cyextv-mp[data-kind="progress"]')!;
    document.body.click();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(card.isConnected).toBe(true);
    document.querySelector<HTMLElement>('.cyextv-modes-btn')!.click();
    expect(card.isConnected).toBe(false);
    typed[0]!.done(true);
    document.body.click();
    expect(card.isConnected).toBe(true);
    expect(card.textContent).toContain('1 of 3 sent');
    buttonOf('Stop')!.click();
    expect(document.querySelector('.cyextv-mp')).toBeNull();
    vi.advanceTimersByTime(5000);
    expect(texts()).toEqual(['/ban a nuked']);
  });
  it('lets its card go once it is through', () => {
    nuked('/nuke spam ban');
    for (let i = 0; i < 3; i++) {
      typed[i]!.done(true);
      vi.advanceTimersByTime(400);
    }
    document.body.click();
    expect(document.querySelector('.cyextv-mp')).toBeNull();
  });
});

describe('what a label says is what happens', () => {
  it('Delete last message deletes the one it shows', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'first', 1)) + '<div data-a-target="viewer-card"><h4><a href="/nora">nora</a></h4></div>';
    const f = start(settingsWith({ cardHighlight: false }));
    feed(f);
    await raf();
    const del = () => [...document.querySelectorAll<HTMLButtonElement>('[data-cyextv-modbar] button')].find((b) => b.textContent === 'Delete last message')!;
    expect(del().title).toBe('Delete: first');
    twitch.chatList(document)!.insertAdjacentHTML('beforeend', line('nora', 'second', 2));
    f.message!(twitch.messages(document).at(-1)!, { sender: null, login: 'nora', text: 'second', at: now });
    // Clicked before the card caught up.
    del().click();
    expect(sent).toEqual([`/delete ${ID(1)}`]);
    await raf();
    expect(del().title).toBe('Delete: second');
    del().click();
    expect(sent.at(-1)).toBe(`/delete ${ID(2)}`);
  });
  it('Kick times out by whole minutes, and says so', () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = kickChatList(['spam']);
    const f = start(settingsWith({ buttons: ['timeout'], timeouts: [30, 60, 90] }), kick);
    feed(f, kick);
    const button = document.querySelector<HTMLElement>('[data-cyextv-mod-act="timeout"]')!;
    expect(button.getAttribute('aria-label')).toBe('Time out 1m');
    button.click();
    expect(sent).toEqual(['/timeout nora 1']);
    expect(document.querySelector('#cyextv-mod-toast')!.textContent).toContain('Time out 1m: nora');
    expect(document.querySelector('.cyextv-mod-note')!.textContent).toBe('(timed out 1m)');
  });
});

it('leaves no second mode button behind when settings change where mod tools are off', () => {
  document.documentElement.dataset.cyextvRole = 'mod';
  document.body.innerHTML = PAGE('');
  const off = { ...settingsWith(), modPlus: { ...DEFAULTS.modPlus, offIn: ['chan'] } };
  start(off).stop!();
  expect(document.querySelectorAll('.cyextv-modes-btn')).toHaveLength(0);
  start(off);
  expect(document.querySelectorAll('.cyextv-modes-btn')).toHaveLength(1);
});

it('large numbers in a nuke have their thousands apart', () => {
  document.documentElement.dataset.cyextvRole = 'mod';
  document.body.innerHTML = PAGE('');
  const f = start(settingsWith({ nuke: true }));
  for (let i = 0; i < 1200; i++) f.heard!({ sender: null, login: `u${i}`, text: 'spam', at: now, id: `h${i}`, sent: now, badges: [], replyTo: null, name: `u${i}`, color: '' });
  const box = twitch.chatInput(document)!;
  box.textContent = '/nuke spam ban';
  box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const card = () => document.querySelector('.cyextv-mp')!;
  expect(card().textContent).toContain('Ban 1.200 people');
  expect(card().textContent).toContain('and 1.188 more');
  [...card().querySelectorAll('button')].find((b) => b.textContent === 'Ban 1.200')!.click();
  expect(card().textContent).toContain('Nuke: 1.200 of 1.200 sent');
});
