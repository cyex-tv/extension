import { inlineReply } from '../src/features/actions/reply';
// @vitest-environment jsdom
// Chat parity (phase 5a): names, name clicks, scroll marks, similar messages, badge highlights,
// the message box (quick replies, custom commands, Ctrl+Enter, the duplicate bypass, command and
// emote suggestions), emote effects, unlisted emotes, aliases, and line looks.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { EMOTE_CLASS, effectsOf, renderEmotes, textOf } from '../src/chat/render';
import { takeEffects, tokenize } from '../src/chat/tokenize';
import {
  COMPOSER_DEFAULTS,
  EMOTE_FX_DEFAULTS,
  HIGHLIGHT_DEFAULTS,
  LINE_DEFAULTS,
  NAME_DEFAULTS,
  SIMILAR_DEFAULTS,
  badgeRule,
  mergeComposer,
  mergeEmoteFx,
  mergeHighlight,
  mergeNames,
  mergeSimilar,
} from '../src/features/chat-settings';
import { commandNames, expandBody, expandTyped, parseTyped, reservedNames } from '../src/features/composer/commands';
import { COMMANDS_MAX, QUICK_LENGTH, QUICK_MAX, makeLists, readAliases, readCommands, readQuickReplies } from '../src/features/composer/lists';
import { quickReplies } from '../src/features/composer/quick';
import { BYPASS, DUPLICATE_MS, composerSend, varied } from '../src/features/composer/send';
import { queryOf, suggestions, emoteSuggest } from '../src/features/composer/suggest';
import { tabComplete } from '../src/features/composer/tab';
import { aliasTitle, emoteAliases, setAlias } from '../src/features/emotes/aliases';
import { emoteLooksCss } from '../src/features/emotes/looks';
import { badgeHighlights, badgeMatch, highlightLookCss } from '../src/features/highlights/badges';
import { tickAt, scrollMarks } from '../src/features/lines/marks';
import { dayLabel, daySeparators, hideShared, lineText, meCss, meStyle, mentionStyle } from '../src/features/lines/messages';
import { alike, distance, similarMessages, similarity } from '../src/features/lines/similar';
import { clickKey, nameClicks } from '../src/features/names/clicks';
import { nameDisplay, nameLook } from '../src/features/names/display';
import { FEATURES } from '../src/features/index';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { DEFAULT_ORDER } from '../src/providers';
import { active } from '../src/providers/seventv';
import type { Emote } from '../src/providers/types';
import { DEFAULTS, type Settings, compact, merge } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';
import { CATEGORIES, getPath, pageOf, sectionsOf } from '../src/options/schema';

const emote = (name: string, extra: Partial<Emote> = {}): Emote => ({
  provider: '7tv',
  id: `id${name}`,
  name,
  zeroWidth: false,
  animated: false,
  images: [{ scale: 1, url: `https://cdn.7tv.app/emote/${name}/1x.webp`, width: 56, height: 28 }],
  ...extra,
});

let clock = 1_000_000;
function ctx(site: Site, settings: Settings = DEFAULTS, emotes: Emote[] = []): FeatureContext {
  const index = new EmoteIndex(DEFAULT_ORDER);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes }]);
  return { doc: document, site, settings, index, now: () => clock, channel: () => ({ platform: site.platform, id: '1', login: 'chan' }), others: () => [], local: null };
}
const withS = (over: Partial<Settings>): Settings => merge({ ...compact(DEFAULTS), ...JSON.parse(JSON.stringify(over)) });

const twitchLine = (text: string, login = 'nora', display = login, extra = '') =>
  `<div data-a-target="chat-line-message" data-a-user="${login}" ${extra}><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}" style="color: rgb(255, 0, 0);">${display}</span></span></span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const list = () => document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!;

function say(f: Feature, text: string, login = 'nora', over: Partial<MessageInfo> & { display?: string; extra?: string } = {}): HTMLElement {
  list().insertAdjacentHTML('beforeend', twitchLine(text, login, over.display ?? login, over.extra ?? ''));
  const m = list().lastElementChild as HTMLElement;
  f.message?.(m, { sender: null, login, text, at: clock, ...over });
  return m;
}

beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '<div data-test-selector="chat-scrollable-area__message-container"></div><div data-a-target="chat-input" contenteditable="true"></div>';
  clock = 1_000_000;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('settings', () => {
  it('start at the defaults and keep only known values', () => {
    expect(DEFAULTS.names).toEqual(NAME_DEFAULTS);
    expect(DEFAULTS.names.display).toBe('both');
    expect(DEFAULTS.names.click.plain).toBe('card');
    expect(DEFAULTS.lines).toEqual(LINE_DEFAULTS);
    expect(DEFAULTS.similar).toEqual({ mode: 'off', threshold: 90, maxAge: 5, depth: 3, sameUser: true, own: false });
    expect(DEFAULTS.highlight).toEqual(HIGHLIGHT_DEFAULTS);
    expect(DEFAULTS.composer).toEqual(COMPOSER_DEFAULTS);
    expect(DEFAULTS.composer.bypassDuplicate).toBe(false);
    expect(DEFAULTS.composer.colon).toBe('colon');
    expect(DEFAULTS.emoteFx).toEqual(EMOTE_FX_DEFAULTS);
    expect(DEFAULTS.emoteFx.unlisted).toBe('blur');
    expect(mergeNames({ display: 'nope', click: { ctrl: 'logs', middle: 'explode' } })).toEqual({ display: 'both', click: { ...NAME_DEFAULTS.click, ctrl: 'logs' } });
    expect(mergeSimilar({ threshold: 5, maxAge: 999, depth: 2.6, mode: 'hide' })).toEqual({ ...SIMILAR_DEFAULTS, threshold: 50, maxAge: 600, depth: 3, mode: 'hide' });
    expect(mergeComposer({ colon: 'always', match: 'x', emoji: 'yes' })).toEqual({ ...COMPOSER_DEFAULTS, colon: 'always' });
    expect(mergeEmoteFx({ spacing: -40, unlisted: 'hide' })).toEqual({ ...EMOTE_FX_DEFAULTS, spacing: -6, unlisted: 'hide' });
  });

  it('badge rules take plain names only, capped', () => {
    expect(badgeRule({ badge: ' Lead Moderator ', color: '#ABCDEF', sound: true })).toEqual({ badge: 'lead_moderator', color: '#abcdef', sound: true });
    expect(badgeRule({ badge: '<img>' })).toBeNull();
    expect(mergeHighlight({ badges: Array.from({ length: 50 }, () => ({ badge: 'vip' })), style: 'minimal', opacity: 400 })).toMatchObject({ style: 'minimal', opacity: 60 });
    expect(mergeHighlight({ badges: Array.from({ length: 50 }, () => ({ badge: 'vip' })) }).badges).toHaveLength(20);
  });

  it('are stored as a diff and found on the settings page', () => {
    expect(compact(DEFAULTS)).toEqual({});
    expect(compact(withS({ similar: { ...SIMILAR_DEFAULTS, mode: 'dim' } }))).toEqual({ similar: { mode: 'dim' } });
    for (const key of ['names.display', 'names.click.middle', 'lines.scrollMarks', 'similar.threshold', 'highlight.badges', 'highlight.style', 'composer.colon', 'composer.bypassDuplicate', 'emoteFx.unlisted', 'emoteFx.spacing']) {
      expect(pageOf(key), key).not.toBeNull();
      expect(getPath(DEFAULTS, key), key).not.toBeUndefined();
    }
    expect(pageOf('names.display')).toBe('users/names');
    expect(pageOf('highlight.badges')).toBe('highlights/badges');
    expect(pageOf('composer.quickReplies')).toBe('writing/quick-replies');
    const lists = CATEGORIES.flatMap(sectionsOf).flatMap((s) => s.items).filter((i) => i.kind === 'localList');
    expect(lists.map((i) => (i.kind === 'localList' ? i.list : '')).sort()).toEqual(['aliases', 'commands', 'quickReplies']);
  });

  it('every new feature is in the feature list', () => {
    const ids = FEATURES.map((f) => f().id);
    for (const id of ['nameDisplay', 'nameClicks', 'scrollMarks', 'similar', 'badgeHighlights', 'highlightLook', 'composerSend', 'quickReplies', 'emoteSuggest', 'emoteLooks', 'emoteAliases', 'daySeparators', 'meStyle', 'mentionStyle', 'inlineReply', 'hideShared']) expect(ids).toContain(id);
  });
});

describe('device lists', () => {
  it('cap quick replies at 20 of 500 characters, one line each, no repeats', () => {
    const many = Array.from({ length: 30 }, (_, i) => `reply ${i}`);
    expect(readQuickReplies(many)).toHaveLength(QUICK_MAX);
    expect(readQuickReplies(['a\nb', 'a b', 'x'.repeat(900), 4])).toEqual(['a b', 'x'.repeat(QUICK_LENGTH)]);
  });

  it('check custom commands and aliases', () => {
    expect(readCommands([{ name: '/Hi', body: 'hello {1}' }, { name: 'hi', body: 'again' }, { name: 'bad name', body: 'x' }, { name: 'empty', body: ' ' }])).toEqual([{ name: 'hi', body: 'hello {1}' }]);
    expect(readCommands(Array.from({ length: 50 }, (_, i) => ({ name: `c${i}`, body: 'x' })))).toHaveLength(COMMANDS_MAX);
    expect(readAliases([{ provider: '7tv', id: 'a1', name: 'KEKW', alias: 'my laugh' }, { provider: 'evil', id: 'a', name: 'x', alias: 'y' }, { provider: 'bttv', id: 'b', name: 'Same', alias: 'Same' }])).toEqual([{ provider: '7tv', id: 'a1', name: 'KEKW', alias: 'mylaugh' }]);
  });
});

describe('name display', () => {
  it('picks a look only when it says something', () => {
    expect(nameLook('both', 'Nora', 'nora')).toBeNull();
    expect(nameLook('both', 'ノラ', 'nora')).toBe('both');
    expect(nameLook('display', 'ノラ', 'nora')).toBeNull();
    expect(nameLook('login', 'Nora', 'nora')).toBe('login');
    expect(nameLook('login', 'nora', 'nora')).toBeNull();
    expect(nameLook('loginDisplay', 'ノラ', 'nora')).toBe('loginDisplay');
    expect(nameLook('loginDisplay', 'Nora', 'nora')).toBe('login');
  });

  it('marks the name with attributes and never touches its text', () => {
    const f = nameDisplay();
    f.start!(ctx(twitch));
    const m = say(f, 'hi', 'nora', { display: 'ノラ' });
    const name = twitch.nameElement(m)!;
    expect(name.getAttribute('data-cyextv-name')).toBe('both');
    expect(name.getAttribute('data-cyextv-login')).toBe('nora');
    expect(name.textContent).toBe('ノラ');
    expect(document.getElementById('cyextv-names')!.textContent).toContain('attr(data-cyextv-login)');
    f.stop!();
    expect(name.hasAttribute('data-cyextv-name')).toBe(false);
  });

  it('says the login once when Twitch prints it too', () => {
    const line = (display: 'both' | 'login' | 'loginDisplay') => {
      const f = nameDisplay();
      const c = ctx(twitch);
      c.settings.names.display = display;
      f.start!(c);
      const m = say(f, 'hi', 'nora', { display: 'ノラ' });
      const name = twitch.nameElement(m)!;
      name.removeAttribute('data-cyextv-name');
      const own = document.createElement('span');
      own.className = 'chat-author__intl-login';
      own.textContent = ' (nora)';
      name.after(own);
      f.message!(m, { login: 'nora' } as never);
      const got = [name.getAttribute('data-cyextv-name'), own.hasAttribute('data-cyextv-own-login')];
      f.stop!();
      expect(own.hasAttribute('data-cyextv-own-login')).toBe(false);
      return got;
    };
    expect(line('both')).toEqual([null, false]);
    expect(line('login')).toEqual(['login', true]);
    expect(line('loginDisplay')).toEqual(['loginDisplay', true]);
  });
});

describe('name clicks', () => {
  it('tells the ways of clicking apart', () => {
    expect(clickKey({ button: 0, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('plain');
    expect(clickKey({ button: 0, ctrlKey: false, metaKey: true, shiftKey: false })).toBe('ctrl');
    expect(clickKey({ button: 0, ctrlKey: false, metaKey: false, shiftKey: true })).toBe('shift');
    expect(clickKey({ button: 1, ctrlKey: true, metaKey: false, shiftKey: false })).toBe('middle');
  });

  it('leaves a plain click to the site and mentions on Ctrl+click', () => {
    const f = nameClicks();
    // cyex deck's default is the card for Ctrl too; Ctrl as mention is a choice.
    f.start!(ctx(twitch, withS({ names: { display: 'both', click: { plain: 'card', ctrl: 'mention', shift: 'card', middle: 'none' } } })));
    const m = say(f, 'hi', 'nora');
    const name = twitch.nameElement(m)!;
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true });
    name.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    const box = twitch.chatInput(document)!;
    box.focus();
    const ctrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    name.dispatchEvent(ctrl);
    expect(ctrl.defaultPrevented).toBe(true);
    expect(box.textContent).toContain('@nora');
    f.stop!();
  });

  it('only times out for mods, and never a protected chatter', () => {
    const s = withS({ names: { display: 'both', click: { plain: 'timeout', ctrl: 'card', shift: 'card', middle: 'card' } } });
    const f = nameClicks();
    f.start!(ctx(twitch, s));
    const m = say(f, 'hi', 'nora');
    const e = new MouseEvent('click', { bubbles: true, cancelable: true });
    twitch.nameElement(m)!.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    document.documentElement.dataset.cyextvRole = 'mod';
    const modLine = say(f, 'hi', 'boss', { extra: 'data-cyextv-badges="moderator"' });
    const e2 = new MouseEvent('click', { bubbles: true, cancelable: true });
    twitch.nameElement(modLine)!.dispatchEvent(e2);
    expect(e2.defaultPrevented).toBe(false);
    delete document.documentElement.dataset.cyextvRole;
    f.stop!();
  });

  it('knows you are a mod from your own message that isn’t drawn', () => {
    const f = nameClicks();
    f.start!(ctx(twitch, withS({ chat: { ...DEFAULTS.chat, myNames: ['me'] }, names: { display: 'both', click: { plain: 'ban', ctrl: 'card', shift: 'card', middle: 'card' } } })));
    const m = say(f, 'hi', 'nora');
    const click = () => twitch.nameElement(m)!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(click()).toBe(true);
    f.heard!({ sender: null, login: 'me', text: 'hi', at: 1, id: 'a', sent: 1, badges: ['moderator'], replyTo: null, name: 'me', color: '' });
    expect(click()).toBe(false);
    // And over a settings change.
    document.querySelector('.cyextv-ban-ask')?.remove();
    f.stop!();
    f.start!(ctx(twitch, withS({ chat: { ...DEFAULTS.chat, myNames: ['me'] }, names: { display: 'both', click: { plain: 'ban', ctrl: 'card', shift: 'card', middle: 'card' } } })));
    expect(click()).toBe(false);
    f.stop!();
  });
});

describe('scroll marks', () => {
  it('places a tick by the line’s place in the content', () => {
    expect(tickAt(50, 200)).toBe(0.25);
    expect(tickAt(500, 200)).toBe(1);
    expect(tickAt(10, 0)).toBe(0);
  });

  it('only counts highlighted lines and cleans up', () => {
    vi.useFakeTimers();
    const f = scrollMarks();
    f.start!(ctx(twitch));
    say(f, 'plain');
    const m = say(f, 'hi', 'nora', { extra: 'data-cyextv-hl="mention"' });
    expect(m).toBeTruthy();
    vi.runAllTimers();
    f.stop!();
    expect(document.getElementById('cyextv-scroll-marks')).toBeNull();
  });
});

describe('scroll marks drawing', () => {
  it('draws a tick for a highlighted line, and lets go of lines the site removed', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'Date'] });
    document.body.innerHTML = '<div style="overflow-y:auto"><div data-test-selector="chat-scrollable-area__message-container"></div></div>';
    const f = scrollMarks();
    f.start!(ctx(twitch));
    const m = say(f, 'hi', 'nora', { extra: 'data-cyextv-hl="mention"' });
    vi.runAllTimers();
    const host = document.getElementById('cyextv-scroll-marks')!;
    expect(host).not.toBeNull();
    expect(host.shadowRoot!.querySelectorAll('.tick')).toHaveLength(1);
    expect(host.shadowRoot!.querySelector('.tick')!.getAttribute('aria-label')).toBe('Mention from nora');
    m.remove();
    say(f, 'another', 'ivy', { extra: 'data-cyextv-hl="word"' }).remove();
    vi.runAllTimers();
    expect(host.shadowRoot!.querySelectorAll('.tick')).toHaveLength(0);
    expect(host.style.display).toBe('none');
    f.stop!();
    vi.useRealTimers();
  });
});

describe('similar messages', () => {
  it('measures how alike two texts are', () => {
    expect(distance('kitten', 'sitting')).toBe(3);
    expect(distance('abc', 'abc')).toBe(0);
    expect(distance('aaaa', 'bbbbbbbbbb', 2)).toBe(3);
    // A limit only cuts the work short: within it the answer is the same.
    const words = ['', 'a', 'kitten', 'sitting', 'mitten', 'kittens on a mat', 'a kitten on the mat', 'xxxxxxx'];
    for (const a of words) for (const b of words) for (const limit of [0, 1, 2, 3, 5, 8, 30]) expect(distance(a, b, limit)).toBe(Math.min(distance(a, b), limit + 1));
    expect(similarity('hello world', 'hello world!')).toBeGreaterThan(90);
    expect(alike('buy cheap followers now', 'buy cheap followers now!', 90)).toBe(true);
    expect(alike('what a play', 'what a pass', 90)).toBe(false);
  });

  const on = (over: Partial<Settings['similar']> = {}) => withS({ similar: { ...SIMILAR_DEFAULTS, mode: 'dim', sameUser: false, ...over } });

  it('dims a near copy within the time, not after it, and not your own or highlighted lines', () => {
    const f = similarMessages();
    f.start!(ctx(twitch, on()));
    say(f, 'check out my channel please', 'a');
    const copy = say(f, 'Check out my channel, please!', 'b');
    expect(copy.getAttribute('data-cyextv-similar')).toBe('dim');
    clock += 6000;
    const late = say(f, 'check out my channel please', 'c');
    expect(late.hasAttribute('data-cyextv-similar')).toBe(false);
    const hl = say(f, 'check out my channel please', 'd', { extra: 'data-cyextv-hl="word"' });
    expect(hl.hasAttribute('data-cyextv-similar')).toBe(false);
    const backlog = say(f, 'check out my channel please', 'e', { at: 0 });
    expect(backlog.hasAttribute('data-cyextv-similar')).toBe(false);
    f.stop!();
    expect(copy.hasAttribute('data-cyextv-similar')).toBe(false);
  });

  it('can compare a chatter only with themself, and hide', () => {
    const f = similarMessages();
    f.start!(ctx(twitch, on({ sameUser: true, mode: 'hide' })));
    say(f, 'same message here', 'a');
    expect(say(f, 'same message here', 'b').hasAttribute('data-cyextv-similar')).toBe(false);
    expect(say(f, 'same message here', 'a').getAttribute('data-cyextv-similar')).toBe('hide');
    f.stop!();
  });
});

describe('badge highlights', () => {
  it('match a badge by name, moderator covering lead moderators', () => {
    const rules = [{ badge: 'vip', color: '', sound: false }, { badge: 'moderator', color: '#112233', sound: false }];
    expect(badgeMatch(rules, ['subscriber', 'vip'])?.badge).toBe('vip');
    expect(badgeMatch(rules, ['lead_moderator'])?.badge).toBe('moderator');
    expect(badgeMatch(rules, ['subscriber'])).toBeNull();
  });

  it('light up a line no other highlight took', () => {
    const s = withS({ highlight: { ...HIGHLIGHT_DEFAULTS, badges: [{ badge: 'vip', color: '#112233', sound: false }] } });
    const f = badgeHighlights();
    f.start!(ctx(twitch, s));
    const vip = say(f, 'hi', 'v', { extra: 'data-cyextv-badges="vip"' });
    expect(vip.dataset.cyextvHl).toBe('badge');
    expect(vip.style.getPropertyValue('--cyextv-hl')).toBe('#112233');
    const taken = say(f, 'hi', 'w', { extra: 'data-cyextv-badges="vip" data-cyextv-hl="mention"' });
    expect(taken.dataset.cyextvHl).toBe('mention');
    f.stop!();
    expect(vip.hasAttribute('data-cyextv-hl')).toBe(false);
  });

  it('draw highlights as a light tint, nothing, or a stronger tint', () => {
    // On Kick the line's own block has the tint, so the look must reach that one.
    expect(highlightLookCss({ style: 'none', opacity: 18 })).toContain('#chatroom-messages [data-index][data-cyextv-line] > div > div:first-child');
    expect(highlightLookCss({ style: 'minimal', opacity: 18 })).toContain(' 9%');
    expect(highlightLookCss({ style: 'none', opacity: 18 })).toContain('background:none');
    expect(highlightLookCss({ style: 'standard', opacity: 40 })).toContain('40%');
  });
});

describe('custom commands', () => {
  it('read what is typed and fill in variables', () => {
    expect(parseTyped('/hug nora  please')).toEqual({ name: 'hug', args: ['nora', 'please'] });
    expect(parseTyped('hello /hug')).toBeNull();
    expect(expandBody('hugs {1} in {channel} from {user} {2} {zz}', { user: 'me', channel: 'chan', args: ['nora'] })).toBe('hugs nora in chan from me {zz}');
  });

  it('never take a site command’s name', () => {
    expect(reservedNames('twitch').has('ban')).toBe(true);
    expect(reservedNames('twitch').has('nuke')).toBe(true);
    const mine = [{ name: 'ban', body: 'nope' }, { name: 'hug', body: '/me hugs {1}' }];
    expect(expandTyped('/ban nora', 'twitch', mine, { user: 'me', channel: 'c' })).toBeNull();
    expect(expandTyped('/hug nora', 'twitch', mine, { user: 'me', channel: 'c' })).toBe('/me hugs nora');
  });

  it('offer mod commands to mods only, yours after the site’s', () => {
    const custom = [{ name: 'hug', body: 'x' }];
    expect(commandNames('twitch', false, custom)).toContain('/me');
    expect(commandNames('twitch', false, custom)).not.toContain('/ban');
    expect(commandNames('twitch', true, custom)).toContain('/ban');
    expect(commandNames('twitch', false, custom).at(-1)).toBe('/hug');
    expect(commandNames('kick', false, [])).toEqual([]);
  });
});

describe('sending', () => {
  it('varies a repeat only within Twitch’s 30 seconds, alternating', () => {
    expect(varied('gg', null, 0)).toBe('gg');
    expect(varied('gg', { text: 'gg', at: 0 }, 1000)).toBe(`gg${BYPASS}`);
    expect(varied('gg', { text: `gg${BYPASS}`, at: 0 }, 1000)).toBe('gg');
    expect(varied('gg', { text: 'gg', at: 0 }, DUPLICATE_MS)).toBe('gg');
    expect(varied('gl', { text: 'gg', at: 0 }, 1000)).toBe('gl');
  });

  const setup = (s: Settings, commands = [{ name: 'hug', body: 'hugs {1}' }]) => {
    const lists = makeLists();
    void lists.commands.set(commands);
    const queue: (() => void)[] = [];
    const f = composerSend(lists, (fn) => void queue.push(fn));
    f.start!(ctx(twitch, s));
    const box = twitch.chatInput(document)!;
    const run = () => {
      while (queue.length) queue.shift()!();
    };
    return { f, box, run };
  };
  const enter = (box: HTMLElement, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    box.dispatchEvent(e);
    return e;
  };

  it('expands a custom command and never sends it as typed', () => {
    const { f, box, run } = setup(DEFAULTS);
    box.textContent = '/hug nora';
    const e = enter(box);
    expect(e.defaultPrevented).toBe(true);
    expect(box.textContent).toBe('hugs nora');
    run();
    f.stop!();
  });

  it('leaves plain messages to the site, and keeps the text on Ctrl+Enter', () => {
    const { f, box, run } = setup(DEFAULTS);
    box.textContent = 'hello';
    expect(enter(box).defaultPrevented).toBe(false);
    box.textContent = 'again';
    expect(enter(box, { ctrlKey: true }).defaultPrevented).toBe(true);
    run();
    expect(box.textContent).toBe('again');
    f.stop!();
  });

  it('adds the invisible variation to a repeat only when switched on', () => {
    const { f, box } = setup(withS({ composer: { ...COMPOSER_DEFAULTS, bypassDuplicate: true } }));
    box.textContent = 'gg';
    expect(enter(box).defaultPrevented).toBe(false);
    box.textContent = 'gg';
    expect(enter(box).defaultPrevented).toBe(true);
    expect(box.textContent).toBe(`gg${BYPASS}`);
    f.stop!();
  });
});

describe('quick replies', () => {
  it('puts a button by the message box; a pick goes in without sending', async () => {
    document.body.innerHTML += '<div class="buttons"><div><button data-a-target="emote-picker-button">e</button></div></div>';
    const lists = makeLists();
    await lists.quickReplies.set(['good game everyone']);
    const f = quickReplies(lists);
    f.start!(ctx(twitch));
    const button = document.querySelector<HTMLButtonElement>('.cyextv-qr-btn')!;
    expect(button.getAttribute('aria-label')).toBe('Quick replies');
    button.click();
    const host = document.getElementById('cyextv-quick-replies')!;
    const item = host.shadowRoot!.querySelector<HTMLButtonElement>('.item')!;
    expect(item.textContent).toBe('good game everyone');
    item.click();
    expect(twitch.chatInput(document)!.textContent).toContain('good game everyone');
    expect(document.getElementById('cyextv-quick-replies')).toBeNull();
    f.stop!();
    expect(document.querySelector('.cyextv-qr-btn')).toBeNull();
  });

  it('keeps the keyboard in the list when a reply is removed, so Esc still closes it', async () => {
    document.body.innerHTML += '<div class="buttons"><div><button data-a-target="emote-picker-button">e</button></div></div>';
    const lists = makeLists();
    await lists.quickReplies.set(['one', 'two']);
    const f = quickReplies(lists);
    f.start!(ctx(twitch));
    document.querySelector<HTMLButtonElement>('.cyextv-qr-btn')!.click();
    const root = document.getElementById('cyextv-quick-replies')!.shadowRoot!;
    for (const left of [['two'], []]) {
      const x = root.querySelector<HTMLButtonElement>('.x')!;
      x.focus();
      x.click();
      await Promise.resolve();
      expect([...root.querySelectorAll('.item')].map((i) => i.textContent)).toEqual(left);
      expect(root.activeElement).not.toBeNull();
    }
    root.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(document.getElementById('cyextv-quick-replies')).toBeNull();
    f.stop!();
  });
});

describe('suggestions', () => {
  it('start after a colon and two letters, or any three letters when always', () => {
    expect(queryOf(':ke', 'colon')).toEqual({ query: 'ke', colon: true });
    expect(queryOf(':k', 'colon')).toBeNull();
    expect(queryOf('kek', 'colon')).toBeNull();
    expect(queryOf('kek', 'always')).toEqual({ query: 'kek', colon: false });
    expect(queryOf('@kek', 'always')).toBeNull();
    expect(queryOf(':ke', 'off')).toBeNull();
  });

  it('rank names that start with it first, then shorter; includes when asked; emoji after a colon', () => {
    const emotes = [emote('xKEKW'), emote('KEKWait'), emote('KEKW')];
    const o = { emotes, aliases: [], emoji: false, match: 'start' as const, colon: true };
    expect(suggestions('kek', o).map((s) => s.label)).toEqual(['KEKW', 'KEKWait']);
    expect(suggestions('kek', { ...o, match: 'includes' }).map((s) => s.label)).toEqual(['KEKW', 'KEKWait', 'xKEKW']);
    expect(suggestions('fir', { ...o, emoji: true }).map((s) => s.insert)).toContain('🔥');
    expect(suggestions('fir', { ...o, emoji: true, colon: false }).map((s) => s.insert)).not.toContain('🔥');
    const aliased = suggestions('lau', { ...o, aliases: [{ provider: '7tv', id: 'idKEKW', name: 'KEKW', alias: 'laugh' }] });
    expect(aliased[0]).toMatchObject({ label: 'laugh', insert: 'KEKW' });
  });

  it('show a list while typing and put the pick in with Tab', () => {
    const f = emoteSuggest(makeLists());
    f.start!(ctx(twitch, DEFAULTS, [emote('KEKW')]));
    const box = twitch.chatInput(document)!;
    box.textContent = 'lol :ke';
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    const r = document.createRange();
    r.setStart(box.firstChild!, 7);
    sel.addRange(r);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    const host = document.getElementById('cyextv-suggest')!;
    expect(host.shadowRoot!.querySelectorAll('[role="option"]')).toHaveLength(1);
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    box.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(box.textContent).toBe('lol KEKW ');
    expect(document.getElementById('cyextv-suggest')).toBeNull();
    f.stop!();
  });

  it('Tab finishes commands after "/" at the start', () => {
    const f = tabComplete();
    f.start!(ctx(twitch));
    const box = twitch.chatInput(document)!;
    box.textContent = '/colo';
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    const r = document.createRange();
    r.setStart(box.firstChild!, 5);
    sel.addRange(r);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(box.textContent).toBe('/color ');
    f.stop!();
  });
});

describe('emote effects', () => {
  const find = (w: string) => (w === 'KEKW' ? emote('KEKW') : undefined);

  it('take BTTV’s effect words into the emote after them, and only there', () => {
    const t = tokenize('lol w! h! KEKW end', find, { effects: true });
    expect(t[0]).toEqual({ kind: 'text', text: 'lol ' });
    expect(t[1]).toMatchObject({ kind: 'emote', text: 'w! h! KEKW', effects: ['w', 'h'] });
    expect(tokenize('w! hello', find, { effects: true })).toEqual([{ kind: 'text', text: 'w! hello' }]);
    expect(tokenize('w! KEKW', find)).toHaveLength(2);
    expect(takeEffects([{ kind: 'text', text: 'x' }])).toEqual([{ kind: 'text', text: 'x' }]);
  });

  it('“no space before” works only right after an emote, and takes that space along', () => {
    const drawn = (text: string, beside = false) => tokenize(text, find, { effects: true, beside }).map((t) => (t.kind === 'emote' ? [t.text, t.effects ?? []] : t.text));
    expect(drawn('KEKW z! KEKW')).toEqual([['KEKW', []], [' z! KEKW', ['z']]]);
    expect(drawn('KEKW z! w! KEKW')).toEqual([['KEKW', []], [' z! w! KEKW', ['z', 'w']]]);
    // First in the message, or after a word: nothing to move up to.
    expect(drawn('z! w! KEKW')).toEqual([['z! w! KEKW', ['w']]]);
    expect(drawn('hi z! KEKW')).toEqual(['hi ', ['z! KEKW', []]]);
    expect(drawn(' z! KEKW', true)).toEqual([[' z! KEKW', ['z']]]);
  });

  it('“no space before” counts the site’s own emote as one, and the words can still be copied', () => {
    const body = document.createElement('span');
    body.innerHTML = '<span>hi </span><span data-a-target="emote-name"><img alt="Kappa"></span><span> z! KEKW</span>';
    renderEmotes(body, find, '[data-a-target="emote-name"]', { animations: 'on', tooltips: false, effects: true });
    expect(body.querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!.dataset.fx).toBe('z');
    expect(textOf(body)).toBe('hi Kappa z! KEKW');
  });

  it('an effect neither widens nor turns an emote that a code does it to', () => {
    const token = { kind: 'emote' as const, emote: emote('KEKW'), text: 'KEKW', overlays: [emote('ffz90', { modifierFlags: 1 << 8 })], effects: ['w', 'h'] };
    expect(effectsOf(token)).toEqual(['w', 'h', 'r90']);
    expect(effectsOf({ ...token, mods: ['f'] })).toEqual(['w', 'h', 'r90']);
    for (const code of ['w', 't', 's'] as const) {
      expect(effectsOf({ ...token, mods: [code] }), code).toEqual(['h']);
      expect(effectsOf({ ...token, overlayMods: { 0: [code] } }), code).toEqual(['h']);
    }
  });

  it('read FFZ modifier flags as effects and draw them as data, with the width', () => {
    const flip = emote('ffzX', { provider: 'ffz', zeroWidth: true, modifierFlags: 2 });
    expect(effectsOf({ kind: 'emote', emote: emote('KEKW'), text: 'KEKW ffzX', overlays: [flip] })).toEqual(['h']);
    const body = document.createElement('span');
    body.textContent = 'z! KEKW ffzX';
    renderEmotes(body, (w) => (w === 'KEKW' ? emote('KEKW') : w === 'ffzX' ? flip : undefined), '', { animations: 'on', tooltips: false, effects: true });
    const wrap = body.querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!;
    expect(wrap.dataset.fx).toBe('h');
    expect(wrap.style.getPropertyValue('--cyextv-w')).toBe('56px');
    expect(wrap.querySelector<HTMLImageElement>('img.cyextv-over')!.hidden).toBe(true);
    expect(wrap.dataset.text).toBe('z! KEKW ffzX');
  });

  it('style sheet: transforms only for effects, blur or hide for unlisted, spacing', () => {
    const css = emoteLooksCss(EMOTE_FX_DEFAULTS);
    expect(css).toContain('filter:blur(6px)');
    expect(css).toContain('transform:scale(');
    expect(emoteLooksCss({ ...EMOTE_FX_DEFAULTS, unlisted: 'hide', effects: false })).toBe(`.${EMOTE_CLASS}[data-unlisted]{display:none!important}`);
    expect(emoteLooksCss({ unlisted: 'show', effects: false, modifiers: true, aliases: false, spacing: 4 })).toContain('margin-left:4px');
  });
});

it('an emote with an effect stays in the room its own line has for it', () => {
  const css = emoteLooksCss(EMOTE_FX_DEFAULTS);
  // Pulled back by the margin of the emote before it, never by a picture's width; a widened one keeps its room.
  expect(css).toContain(`.${EMOTE_CLASS}[data-fx~="z"]:not([data-fx~="w"],[data-fx~="grow"],[data-mod~="w"],[data-mod-on~="w"]){margin-left:calc(.1em * -1)}`);
  expect(css.match(/margin-left:[^}]*/g)).toEqual(['margin-left:calc(.1em * -1)']);
  // Grown or turned: room above and below for half of what it is taller than the 28px it stands on.
  const room = (fx: string, width: number, grown = 1) => {
    const of = [...css.matchAll(/\[data-fx~="(\w+)"\]\{([^}]*)\}/g)].find(([, name, rule]) => name === fx && rule!.includes('margin-block'));
    const sum = /margin-block:calc\(var\(--cyextv-edge, -0\.3em\) \+ (.*) \* var\(--cyextv-size, 1\)\)$/.exec(of?.[2] ?? '')![1]!;
    const plain = sum.replaceAll('var(--cyextv-w,28px)', String(width)).replaceAll('var(--fx-gy,1)', String(grown)).replaceAll('px', '').replace('max', 'Math.max');
    return Math.round(Number(new Function(`return ${plain}`)()) * 10) / 10;
  };
  expect(room('grow', 28, 1.5)).toBe(7);
  expect([room('r45', 28), room('r45', 84), room('r45', 28, 1.5)]).toEqual([5.8, 25.6, 15.7]);
  expect([room('r90', 28), room('r90', 84), room('r90', 28, 1.5)]).toEqual([0, 28, 7]);
  // Every rule but the unlisted ones is for emotes with an effect.
  for (const [rule] of css.matchAll(/[^{}\n]+\{[^}]*margin[^}]*\}/g)) expect(rule).toContain('[data-fx');
  const spaced = emoteLooksCss({ ...EMOTE_FX_DEFAULTS, spacing: 4 });
  expect(spaced).toContain(`.${EMOTE_CLASS}:not([data-fx~="z"],[data-fx~="w"],[data-fx~="grow"],[data-mod~="w"],[data-mod-on~="w"]){margin-left:4px;margin-right:4px}`);
  expect(spaced).toContain('{margin-left:calc(4px * -1)}');
});

describe('unlisted 7TV emotes', () => {
  it('carry 7TV’s listed flag through to the drawn emote', () => {
    const raw = (listed: boolean) => ({ id: 'e1', name: 'Hmm', data: { listed, animated: false, host: { url: '//cdn.7tv.app/emote/e1', files: [{ name: '1x.webp', format: 'WEBP', width: 28, height: 28 }] } } });
    expect(active(raw(false))!.unlisted).toBe(true);
    expect(active(raw(true))!.unlisted).toBeUndefined();
    const body = document.createElement('span');
    body.textContent = 'Hmm';
    renderEmotes(body, () => active(raw(false))!, '', { animations: 'on', tooltips: false });
    expect(body.querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!.hasAttribute('data-unlisted')).toBe(true);
  });
});

describe('emote aliases', () => {
  it('save, replace and remove your name for an emote', async () => {
    const lists = makeLists();
    const e = { provider: '7tv' as const, id: 'a1', name: 'KEKW' };
    await setAlias(lists, e, 'my laugh');
    expect(lists.aliases.list()).toEqual([{ ...e, alias: 'mylaugh' }]);
    await setAlias(lists, e, 'lol');
    expect(lists.aliases.list()).toEqual([{ ...e, alias: 'lol' }]);
    await setAlias(lists, e, '');
    expect(lists.aliases.list()).toEqual([]);
  });

  it('put the alias in the emote’s tooltip, and take it back', async () => {
    const lists = makeLists();
    await lists.aliases.set([{ provider: '7tv', id: 'idKEKW', name: 'KEKW', alias: 'laugh' }]);
    const f = emoteAliases(lists);
    f.start!(ctx(twitch));
    const m = say(f, 'x');
    const body = twitch.body(m)!;
    renderEmotes(body, (w) => (w === 'x' ? emote('KEKW') : undefined), '', { animations: 'on', tooltips: true });
    f.message!(m, { sender: null, login: 'nora', text: 'x', at: clock });
    const wrap = body.querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!;
    expect(wrap.title.startsWith('laugh (your name for it)')).toBe(true);
    expect(aliasTitle('KEKW', 'laugh')).toContain('KEKW');
    f.stop!();
    expect(wrap.title.startsWith('KEKW')).toBe(true);
  });
});

describe('line looks', () => {
  it('day separators go on the first live line of a new day', () => {
    const f = daySeparators();
    f.start!(ctx(twitch));
    const day1 = new Date(2026, 10, 29, 23, 59).getTime();
    say(f, 'a', 'a', { at: day1 });
    expect(document.querySelector('.cyextv-day')).toBeNull();
    const next = say(f, 'b', 'b', { at: day1 + 120_000 });
    expect(next.querySelector('.cyextv-day')!.textContent).toBe('2026/11/30');
    expect(dayLabel(new Date(2026, 0, 5))).toBe('2026/01/05');
    f.stop!();
    expect(document.querySelector('.cyextv-day')).toBeNull();
  });

  it('/me lines get the chosen look', () => {
    expect(meCss('italic', 'x')).toContain('font-style:italic');
    expect(meCss('italic', 'x')).toContain('color:inherit');
    expect(meCss('both', 'x')).not.toContain('color:inherit');
    const f = meStyle();
    f.start!(ctx(twitch, withS({ lines: { ...LINE_DEFAULTS, meStyle: 'italic' } })));
    const me = say(f, 'waves', 'a', { extra: 'data-cyextv-action' });
    expect(me.hasAttribute('data-cyextv-me')).toBe(true);
    expect(say(f, 'hi').hasAttribute('data-cyextv-me')).toBe(false);
    f.stop!();
  });

  it('mentions take the mentioned chatter’s colour', () => {
    const f = mentionStyle();
    f.start!(ctx(twitch));
    say(f, 'hello', 'nora');
    list().insertAdjacentHTML('beforeend', twitchLine('', 'bob'));
    const m = list().lastElementChild!;
    twitch.body(m)!.innerHTML = '<span class="mention-fragment">@Nora</span>';
    f.message!(m, { sender: null, login: 'bob', text: '@Nora', at: clock });
    const mention = m.querySelector<HTMLElement>('.mention-fragment')!;
    expect(mention.getAttribute('data-cyextv-mention')).toBe('color');
    expect(mention.style.getPropertyValue('--cyextv-mc')).toBe('rgb(255, 0, 0)');
    expect(mention.textContent).toBe('@Nora');
    f.stop!();
    expect(mention.hasAttribute('data-cyextv-mention')).toBe(false);
  });

  it('delegates a single inline reply to the current native control and cleans up', () => {
    const f = inlineReply();
    expect(f.enabled(withS({ chat: { ...DEFAULTS.chat, hide: { ...DEFAULTS.chat.hide, replyButton: true } } }))).toBe(false);
    f.start!(ctx(twitch));
    const m = say(f, 'hello');
    const reply = m.querySelector<HTMLButtonElement>('[data-cyextv-reply-action]')!;
    expect(twitch.body(m)?.nextElementSibling).toBe(reply);
    expect(m.querySelector('[data-action="copy"]')).toBeNull();
    const native = document.createElement('button');
    native.dataset.aTarget = 'chat-reply-button';
    const act = vi.fn();
    native.onclick = act;
    m.append(native);
    reply.click();
    native.disabled = true;
    reply.click();
    expect(act).toHaveBeenCalledTimes(1);
    f.stop!();
    expect(reply.isConnected).toBe(false);
    expect(native.isConnected).toBe(true);
  });

  it('takes the reply button out of the line’s flow, so it never wraps onto a line of its own', () => {
    for (const site of [twitch, kick]) {
      document.head.innerHTML = '';
      const f = inlineReply();
      f.start!(ctx(site));
      const sheet = document.head.querySelector('style')!.textContent!;
      const button = `${site.messageSelector} button[data-cyextv-reply-action]`;
      const [pointer, touch] = sheet.split('@media(hover:none){') as [string, string];
      // The pin button's size and corners: a circle, or a rounded square with Sharp.
      expect(pointer).toContain(`${button}{all:unset;--cyextv-under:${site === kick ? 'rgb(22,23,27)' : 'rgb(61,61,64)'};box-sizing:border-box;position:absolute;display:inline-grid;place-items:center;width:24px;height:24px;color:inherit;cursor:pointer;border-radius:var(--cx-r-i)}`);
      expect(sheet).not.toMatch(/reply-action\][^{}]*\{[^}]*position:(static|relative)/);
      expect(pointer).toContain(`${button} > svg{display:block;width:14px;height:14px`);
      // Opaque where it covers text; only the arrow is dimmed.
      expect(pointer).toContain(`${button}[data-corner]{background:var(--cyextv-under)}`);
      const text = site === kick ? ' > div:not(.cyextv-context) > div' : '';
      expect(touch).toContain(`${site.messageSelector}[data-cyextv-answerable]${text}{padding-inline-end:32px}`);
      expect(touch).toContain(`${site.messageSelector}[data-cyextv-pinnable][data-cyextv-answerable]${text}{padding-inline-end:${site === kick ? 58 : 62}px}`);
      f.stop!();
    }
  });

  it('hides Twitch’s reply bubble with its button, so no second circle stays behind ours', () => {
    const f = inlineReply();
    f.start!(ctx(twitch));
    const m = say(f, 'hello');
    m.insertAdjacentHTML('beforeend', '<div class="chat-line__reply-icon"><button aria-label="Click to reply to @nora"></button></div>');
    expect(getComputedStyle(m.querySelector('.chat-line__reply-icon')!).visibility).toBe('hidden');
    f.stop!();
    expect(getComputedStyle(m.querySelector('.chat-line__reply-icon')!).visibility).not.toBe('hidden');
  });

  it('positions the Twitch line only when the site has not, on an opaque ground for each theme', () => {
    const f = inlineReply();
    f.start!(ctx(twitch));
    const sheet = document.head.querySelector('style')!.textContent!;
    expect(sheet).toContain(`@layer base{:where(${twitch.messageSelector}[data-cyextv-answerable]){position:relative}}`);
    expect(sheet).toContain('--cyextv-under:rgb(61,61,64)');
    // A tinted row's hover is a shade lighter.
    expect(sheet).toContain(`${twitch.messageSelector}[data-cyextv-odd] button[data-cyextv-reply-action]{--cyextv-under:rgb(68,68,71)}`);
    expect(sheet).toContain(`.tw-root--theme-light ${twitch.messageSelector} button[data-cyextv-reply-action]{--cyextv-under:rgb(228,228,229)}`);
    expect(sheet).toContain('button[data-cyextv-reply-action]:hover{background:color-mix(in srgb,currentColor 14%,var(--cyextv-under))}');
    f.stop!();
  });

  it('reads emotes as typed without including line controls', () => {
    const body = document.createElement('span');
    body.innerHTML = `hi <span class="${EMOTE_CLASS}" data-text="KEKW"><img alt="x"></span><span data-cyextv>tag</span>`;
    expect(lineText(body)).toBe('hi KEKW');
  });

  it('hiding shared chat is CSS on Twitch only', () => {
    const f = hideShared();
    f.start!(ctx(twitch));
    expect(document.getElementById('cyextv-shared')!.textContent).toContain('[data-cyextv-shared]');
    f.stop!();
    f.start!(ctx(kick));
    expect(document.getElementById('cyextv-shared')).toBeNull();
    f.stop!();
    expect(twitch.isShared!(Object.assign(document.createElement('div'), {}))).toBe(false);
  });
});
