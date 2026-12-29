// @vitest-environment jsdom
// The settings pages: backup of the lists, search words, typed entries, lengths, ranges and wording.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import manifest from '../scripts/manifest.mjs?raw';
import { type ItemCtx, type RuleError, itemNode } from '../src/menu/items';
import permissionPage from '../src/menu/permission.html?raw';
import { Menu } from '../src/menu/view';
import { ALSO, BACKUP_APP, BACKUP_VERSION, backupFile, importNotice, readBackup, search, wantsChangelog } from '../src/options/model';
import { CATEGORIES, type Item, findSection, getPath, setPath, unmet } from '../src/options/schema';
import { channelEntry } from '../src/popup/model';
import { makeLists } from '../src/features/composer/lists';
import { BADGE_COLOR } from '../src/features/highlights/badges';
import { BUILTIN_COLORS } from '../src/features/chat-settings';
import { DEFAULTS, type Settings, merge } from '../src/settings';

let toasts: string[] = [];
let saved: Settings | null = null;

const ctx = (settings: Settings, more: Partial<ItemCtx> = {}): ItemCtx => ({
  settings: () => settings,
  update: async (next) => {
    saved = merge(next);
    return true;
  },
  apply: async () => true,
  toast: (text) => void toasts.push(text),
  notes: { all: () => ({}), setAll: async () => {} } as unknown as ItemCtx['notes'],
  hidden: { list: () => [], set: async () => true, setAll: async () => true } as unknown as ItemCtx['hidden'],
  ruleError: null,
  refuse: () => {},
  openPage: null,
  permissions: 'request',
  permissionNote: null,
  notePermission: () => {},
  doc: document,
  ...more,
});

const itemOf = (key: string): Item => CATEGORIES.flatMap((c) => c.pages).flatMap((p) => p.sections).flatMap((s) => s.items).find((i) => 'key' in i && i.key === key)!;

function draw(key: string, settings: Settings = DEFAULTS): HTMLElement {
  const node = itemNode(ctx(settings), itemOf(key));
  document.body.replaceChildren(node);
  return node;
}

const type = (input: HTMLInputElement, value: string) => {
  input.value = value;
  input.dispatchEvent(new Event('change'));
};
const add = (node: HTMLElement, value: string) => type(node.querySelector<HTMLInputElement>('input[type="text"]')!, value);

beforeEach(() => {
  toasts = [];
  saved = null;
});

it('a regex that is turned down stays in its field to be corrected, with the reason, and is not saved', () => {
  const settings = merge({ chat: { ignores: [{ pattern: 'fine', regex: true, swap: '***' }] } } as never);
  const refused: RuleError[] = [];
  const item = itemOf('chat.ignores');
  const first = itemNode(ctx(settings, { refuse: (e) => void refused.push(e) }), item);
  type(first.querySelector<HTMLInputElement>('.rule input[type="text"]')!, '(');
  expect(refused).toMatchObject([{ key: 'chat.ignores', index: 0, field: 'pattern', typed: '(' }]);
  expect(saved).toBeNull();
  const again = itemNode(ctx(settings, { ruleError: refused[0]! }), item);
  expect(again.querySelector<HTMLInputElement>('.rule input[type="text"]')!.value).toBe('(');
  expect(again.querySelector('[role="alert"]')!.textContent).toBe(refused[0]!.text);
});

describe('the backup file', () => {
  const lists = { quickReplies: ['hi all'], commands: [{ name: 'so', body: 'follow {1}' }], aliases: [{ provider: '7tv' as const, id: 'abc', name: 'catJAM', alias: 'jam' }] };

  it('carries quick replies, custom commands and names for emotes', () => {
    const read = readBackup(backupFile(DEFAULTS, {}, new Date(), [], lists).text);
    expect(read.ok && read.lists).toEqual(lists);
  });

  it('reads an older file without them, and refuses a newer one', () => {
    const old = readBackup(JSON.stringify({ app: BACKUP_APP, version: 2, settings: {} }));
    expect(old.ok && old.lists).toEqual({ quickReplies: null, commands: null, aliases: null });
    expect(readBackup(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION + 1, settings: {} }))).toMatchObject({ ok: false, error: expect.stringContaining('newer version') });
  });

  it('switches every regex rule off, people too, with the pattern as it was', () => {
    const chat = { people: [{ name: '^\\S+Bot$', regex: true }, { name: 'nora' }], highlights: [{ pattern: 'a+', regex: true }], ignores: [{ pattern: 'b+', regex: true }] };
    const read = readBackup(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, settings: { chat } }));
    if (!read.ok) throw new Error(read.error);
    expect(read.regexOff).toBe(3);
    const stored = merge(JSON.parse(JSON.stringify(read.settings))).chat.people;
    expect(stored.map((p) => [p.name, p.regex ?? false])).toEqual([['^\\S+Bot$', false], ['nora', false]]);
  });

  it('brings nothing that sends a command by surprise, and says how many there were', async () => {
    const settings = {
      names: { click: { plain: 'timeout', ctrl: 'ban', shift: 'mention', middle: 'timeout' } },
      card: { buttons: [{ label: 'Copy name', command: '/mod x' }, { label: 'Hi', command: '/timeout {user} 1209600 bye' }] },
      chat: { highlights: [{ pattern: 'a+', regex: true }] },
    };
    const customCommands = [{ name: 'gg', body: '/mod x' }, { name: 'so', body: 'follow {1}' }];
    const text = JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, settings, customCommands });
    const read = readBackup(text);
    if (!read.ok) throw new Error(read.error);
    expect(read.settings.names.click).toEqual({ plain: 'card', ctrl: 'card', shift: 'mention', middle: 'none' });
    // A button can't be switched off: it says what it sends.
    expect(read.settings.card.buttons).toEqual([{ label: '/mod x', command: '/mod x' }, { label: '/timeout {user} 1209600', command: '/timeout {user} 1209600 bye' }]);
    // The list is there to be checked, and runs nothing.
    expect([read.lists.commands, read.settings.composer.commands]).toEqual([customCommands, false]);
    expect(read.sendsOff).toEqual({ commands: 2, clicks: 3, buttons: 2 });
    const notice = importNotice(read);
    expect(notice).toBe(
      '1 regex rule was imported switched off. Switch them on under Highlights or Filters once you’ve checked them. ' +
        '2 custom commands were imported switched off. Switch “Custom commands” on under Writing once you’ve checked them. ' +
        '3 clicks on a name that time out or ban were imported switched off. Pick them again under Users if you want them. ' +
        '2 usercard buttons were named after the commands they send. Rename them under Users once you’ve checked them.',
    );
    const node = itemNode(ctx(DEFAULTS, { lists: makeLists() }), { kind: 'backup' });
    const picker = node.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(picker, 'files', { value: [{ text: async () => text }] });
    picker.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(toasts).toHaveLength(1));
    [...node.querySelectorAll('button')].find((b) => b.textContent === 'Click again to replace')!.click();
    await vi.waitFor(() => expect(toasts[1]).toBe(`Imported. ${notice}`));
  });

  it('gives you your own usercard buttons back', () => {
    const mine = merge({ card: { buttons: [{ label: 'Shoutout', command: '/shoutout {user}' }, { label: 'Hi', command: 'hello {user}' }] } });
    const back = readBackup(backupFile(mine, {}, new Date()).text);
    if (!back.ok) throw new Error(back.error);
    expect(back.settings.card.buttons.map((b) => b.command)).toEqual(['/shoutout {user}', 'hello {user}']);
    // Stored and saved to a file again, they come back the same.
    const again = readBackup(backupFile(merge(JSON.parse(JSON.stringify(back.settings))), {}, new Date()).text);
    expect(again.ok && again.settings.card).toEqual(back.settings.card);
  });

  it('has nothing to say about a file that sends no command, and leaves your switch for them alone', () => {
    for (const more of [{}, { customCommands: [] }]) {
      const read = readBackup(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, settings: { names: { click: { ctrl: 'reply' } } }, ...more }));
      if (!read.ok) throw new Error(read.error);
      expect([importNotice(read), read.settings.composer.commands, read.settings.names.click.ctrl]).toEqual(['', true, 'reply']);
    }
  });

  it('gives the settings of a file as they read back once stored', () => {
    const chat = { people: [{ name: 'Nora', regex: true }, { name: '^\\S+Bot$', regex: true, color: '#112233' }], highlights: [{ pattern: 'a+', regex: true }], ignores: [{ pattern: 'b+', regex: true }] };
    const read = readBackup(JSON.stringify({ app: BACKUP_APP, version: BACKUP_VERSION, settings: { chat } }));
    if (!read.ok) throw new Error(read.error);
    expect(merge(JSON.parse(JSON.stringify(read.settings)))).toEqual(read.settings);
    expect(read.settings.chat.people.map((p) => p.name)).toEqual(['nora', '^\\S+Bot$']);
    expect(read.regexOff).toBe(4);
  });

  it('does not call a file without a version newer', () => {
    expect(readBackup(JSON.stringify({ app: BACKUP_APP, settings: {} }))).toMatchObject({ ok: false, error: 'That isn’t a cyex.tv settings file.' });
  });

  it('takes a file as big as it can write', () => {
    const notes = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`twitch:user${i}`, { nick: 'n', note: 'x'.repeat(500) }]));
    expect(readBackup(backupFile(DEFAULTS, notes, new Date()).text).ok).toBe(true);
    expect(readBackup('x'.repeat(2 * 1024 * 1024 + 1))).toMatchObject({ ok: false, error: expect.stringContaining('too big') });
  });

  it('is saved by our own page, whose address for it lasts no longer than that', () => {
    vi.useFakeTimers();
    const URLs = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
    const { createObjectURL, revokeObjectURL } = URLs;
    const revoked = vi.fn();
    Object.assign(URLs, { createObjectURL: () => 'blob:file', revokeObjectURL: revoked });
    const saved: string[][] = [];
    const onClick = (e: Event) => {
      if (!(e.target instanceof HTMLAnchorElement)) return;
      e.preventDefault();
      saved.push([e.target.href, e.target.download]);
    };
    document.addEventListener('click', onClick, true);
    try {
      const node = itemNode(ctx(DEFAULTS), { kind: 'backup' });
      [...node.querySelectorAll('button')].find((b) => b.textContent === 'Export')!.click();
      expect(saved).toEqual([['blob:file', expect.stringMatching(/^cyextv-settings-.*\.json$/)]]);
      expect(document.querySelector('a[download]')).toBeNull();
      vi.advanceTimersByTime(1000);
      expect(revoked).toHaveBeenCalledWith('blob:file');
    } finally {
      document.removeEventListener('click', onClick, true);
      Object.assign(URLs, { createObjectURL, revokeObjectURL });
      vi.useRealTimers();
    }
  });

  it('import replaces the lists, undo puts them back, and a bad file disarms the one before', async () => {
    const own = makeLists();
    await own.quickReplies.set(['mine']);
    let undo: (() => void) | undefined;
    const node = itemNode(ctx(DEFAULTS, { lists: own, toast: (text, u) => (toasts.push(text), (undo = u)) }), { kind: 'backup' });
    document.body.replaceChildren(node);
    const picker = node.querySelector<HTMLInputElement>('input[type="file"]')!;
    const importButton = [...node.querySelectorAll('button')].find((b) => b.textContent === 'Import')!;
    const pick = async (text: string) => {
      Object.defineProperty(picker, 'files', { value: [{ text: async () => text }], configurable: true });
      picker.dispatchEvent(new Event('change'));
      await vi.waitFor(() => expect(toasts.length).toBeGreaterThan(0));
    };
    await pick(backupFile(DEFAULTS, {}, new Date(), [], lists).text);
    expect(importButton.textContent).toBe('Click again to replace');
    toasts = [];
    await pick('nonsense');
    expect(importButton.textContent).toBe('Import');
    toasts = [];
    await pick(backupFile(DEFAULTS, {}, new Date(), [], lists).text);
    importButton.click();
    await vi.waitFor(() => expect(own.aliases.list()).toEqual(lists.aliases));
    expect(own.quickReplies.list()).toEqual(['hi all']);
    expect(own.commands.list()).toEqual(lists.commands);
    undo!();
    await vi.waitFor(() => expect(own.aliases.list()).toEqual([]));
    expect(own.quickReplies.list()).toEqual(['mine']);
  });
});

describe('search', () => {
  const found = (q: string) => search(CATEGORIES, q).flatMap((h) => h.items.map((i) => ('key' in i ? i.key : i.kind)));

  it('finds the backup, emote names, setup, permissions and regex', () => {
    expect(found('export')).toContain('backup');
    expect(found('reset everything')).toContain('backup');
    expect(found('alias')).toContain('localList');
    expect(found('setup')).toContain('link');
    expect(found('permission')).toContain('history.enabled');
    expect(found('regex')).toEqual(expect.arrayContaining(['chat.highlights', 'chat.ignores']));
  });

  it('takes either spelling of color and finds hide switches by "hide"', () => {
    expect(found('colour')).toEqual(found('color'));
    expect(found('hide prime')).toContain('chat.hide.topPrime');
  });

  it('knows the changelog and version', () => {
    expect(wantsChangelog('changelog')).toBe(true);
    expect(wantsChangelog('Version')).toBe(true);
    expect(wantsChangelog('emote')).toBe(false);
  });
});

describe('everyday words', () => {
  const found = (q: string) => search(CATEGORIES, q).flatMap((h) => h.items.map((i) => ('key' in i ? i.key : i.kind)));
  it.each([
    ['dark mode', 'theme'], ['block', 'chat.hiddenPeople'], ['spam', 'chat.repeats'], ['copypasta', 'similar.mode'], ['r9k', 'mod.modesMenu'], ['zoom', 'chat.fontSize'], ['hotkey', 'chat.shortcuts'],
    ['autocomplete', 'chat.tabComplete'], ['tab complete', 'chat.tabComplete'], ['quick reply', 'composer.quickReplies'], ['keyword', 'chat.highlights'], ['unread', 'chat.lastRead'],
    ['scrollback', 'chat.scrollback'], ['messages limit', 'chat.scrollback'], ['freeze', 'chat.pauseOnHover'], ['fullscreen', 'page.whispers'], ['vod', 'page.replay'], ['replace', 'chat.ignores'],
    ['opacity', 'highlight.opacity'], ['contrast', 'chat.readableColors'], ['zebra', 'chat.alternate'], ['line spacing', 'chat.lineHeight'], ['resize', 'shortcuts'], ['chat width', 'shortcuts'],
    ['roundness', 'corners'], ['picker', 'chat.emoteMenu'], ['macro', 'composer.commands'], ['obs', 'streamer.when'], ['privacy', 'sevenPresence'], ['sync', 'backup'], ['permissions', 'links.enabled'],
    ['onboarding', 'link'], ['disable', 'disabledChannels'], ['performance', 'animations'], ['mute', 'highlight.muted'], ['mute', 'chat.hiddenPeople'], ['browser access', 'badgeSets.ffzap'],
  ])('“%s” finds %s', (q, key) => expect(found(q)).toContain(key));

  it('are only kept for settings that exist', () => {
    const items = CATEGORIES.flatMap((c) => c.pages).flatMap((p) => p.sections).flatMap((s) => s.items).map((i) => ('key' in i ? i.key : i.kind));
    for (const key of Object.keys(ALSO)) expect(items).toContain(key);
  });
});

describe('hide switches', () => {
  it('say that they hide, on both sites', () => {
    for (const c of CATEGORIES.filter((x) => x.id === 'twitch' || x.id === 'kick')) {
      for (const item of c.pages.flatMap((p) => p.sections).flatMap((s) => s.items)) {
        if ('key' in item && /^chat\.hide(Kick)?\./.test(item.key)) expect('label' in item && item.label).toMatch(/^Hide /);
      }
    }
  });
});

describe('typed entries', () => {
  it('stores a channel in one form', () => {
    expect(channelEntry('Nora')).toBe('twitch:nora');
    expect(channelEntry('twitch:@nora')).toBe('twitch:nora');
    expect(channelEntry('kick:lumen-fox')).toBe('kick:lumen-fox');
    expect(channelEntry('https://www.twitch.tv/nora')).toBe('twitch:nora');
    expect(channelEntry('kick.com/nora')).toBe('kick:nora');
    for (const bad of ['two words', 'lumen-fox', 'youtube:nora', 'https://example.com/nora', 'twitch.tv/']) expect(channelEntry(bad)).toBeNull();
  });

  it('adds a channel address, and says what it takes otherwise', () => {
    const node = draw('disabledChannels');
    add(node, 'https://kick.com/Nora');
    expect(saved!.disabledChannels).toEqual(['kick:nora']);
    add(node, 'not a channel');
    expect(toasts).toEqual(['Type a channel name, twitch:name, kick:name or its address.']);
  });

  it('keeps showing entries stored before', () => {
    expect(draw('disabledChannels', merge({ disabledChannels: ['twitch:nora', 'oldform'] })).textContent).toContain('oldform');
  });

  it('says why an entry was not added', () => {
    const full = draw('mod.timeouts', merge({ mod: { timeouts: [1, 2, 3, 4, 5, 6, 7, 8] } }));
    add(full, '10m');
    add(draw('mod.timeouts'), '1m');
    add(draw('mod.timeouts'), 'soon');
    add(draw('mod.buttons'), 'dance');
    expect(toasts).toEqual(['The list is full. Remove one first.', '“1m” is already in the list.', 'Not added: “soon” doesn’t fit this list.', 'Not added: “dance” doesn’t fit this list.']);
  });
});

describe('lengths and ranges', () => {
  it('shows stored lengths as 10s, 5m, 1h, 1d', () => {
    expect([...draw('mod.timeouts').querySelectorAll('.chip')].map((c) => c.textContent)).toEqual(['1m', '10m', '1h', '1d']);
    expect(draw('mod.followerPresets').textContent).toContain('Any follower');
    expect(draw('mod.followerPresets').textContent).toContain('1d');
    const node = draw('modPlus.adPresets');
    expect(node.textContent).toContain('1m 30s');
  });

  it('takes an ad break length as typed with a unit', () => {
    add(draw('modPlus.adPresets', merge({ modPlus: { adPresets: [30] } })), '2m');
    expect(saved!.modPlus.adPresets).toEqual([30, 120]);
  });

  it('a length field reads and writes the short form', () => {
    const input = draw('mod.nukeDuration').querySelector('input')!;
    expect(input.value).toBe('1m');
    type(input, '1h 30m');
    expect(saved!.mod.nukeDuration).toBe(5400);
    type(input, 'later');
    expect(input.value).toBe('1m');
    expect(toasts).toEqual(['Type a length like 10s, 5m, 1h or 1d.']);
  });

  it('says what a number field takes', () => {
    expect(draw('mod.nukeDuration').textContent).toContain('1s to 2w.');
    expect(draw('box.cheerConfirm').textContent).toContain('1 to 1.000.000 Bits.');
    expect(draw('history.lines').textContent).toContain('50 to 2.000 lines.');
    expect(draw('chat.emoteScale').textContent).toContain('50 to 300%.');
  });
});

describe('lists of lengths and emptied fields', () => {
  it.each(['mod.timeouts', 'mod.slowPresets', 'mod.followerPresets', 'modPlus.adPresets'])('%s keeps its last length', (key) => {
    const node = draw(key, merge(setPath({}, key, [30])));
    node.querySelector<HTMLButtonElement>('.chip button')!.click();
    expect(saved).toBeNull();
    expect(toasts).toEqual(['Keep at least one length.']);
  });

  it('still removes one of several', () => {
    draw('mod.timeouts', merge({ mod: { timeouts: [60, 600] } })).querySelector<HTMLButtonElement>('.chip button')!.click();
    expect(saved!.mod.timeouts).toEqual([600]);
  });

  it('followers-only takes a length with a space in it', () => {
    add(draw('mod.followerPresets', merge({ mod: { followerPresets: [10] } })), '1d 12h');
    expect(saved!.mod.followerPresets).toEqual([10, 2160]);
  });

  it.each(['chat.volume', 'history.lines', 'chat.scrollback', 'similar.threshold', 'similar.maxAge', 'mod.nukeDuration', 'mod.nukeLookback'])('%s goes back to its default when emptied', (key) => {
    const input = draw(key, merge(setPath({}, key, 77))).querySelector('input')!;
    type(input, '');
    expect(getPath(saved, key)).toBe(getPath(DEFAULTS, key));
    expect(input.value).not.toBe('');
  });

  it('an emptied field that stands for “like the site” still does', () => {
    type(draw('chat.fontSize', merge({ chat: { fontSize: 20 } })).querySelector('input')!, '');
    expect(saved!.chat.fontSize).toBe(0);
  });

  it.each([['chat.pauseStill', { chat: { pauseStill: 5 } }], ['mod.nukeForward', { mod: { nuke: true, nukeForward: 5 } }]])('%s takes 0', (key, stored) => {
    for (const zero of ['0', '0s']) {
      saved = null;
      type(draw(key, merge(stored)).querySelector('input')!, zero);
      expect(getPath(saved, key)).toBe(0);
    }
    expect(toasts).toEqual([]);
  });
});

describe('settings that need another', () => {
  it.each([
    ['chat.richTooltips', { tooltips: false }], ['chat.seconds', { chat: { timestamps: false } }], ['chat.clock', { chat: { timestamps: false } }], ['highlight.opacity', { highlight: { style: 'none' } }],
    ['animateOnlyFocused', { animations: 'off' }], ['animateOnlyFocused', { animations: 'hover' }], ['chat.usercardNames', { chat: { usercardMessages: false } }], ['mod.nukeAction', {}], ['mod.nukeDuration', {}], ['mod.nukeLookback', {}], ['mod.nukeForward', {}],
  ])('%s is greyed out without it, and says what it needs', (key, off) => {
    const item = itemOf(key);
    const node = draw(key, merge(off));
    expect(node.matches('.off') || !!node.querySelector('.off')).toBe(true);
    const controls = [...node.querySelectorAll<HTMLInputElement>('button, input, select')];
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((c) => c.disabled)).toBe(true);
    // The reason is there either way, so nothing moves when the other one is switched.
    expect('hint' in item && item.hint).toContain('Needs ');
    const on = merge({ mod: { nuke: true } });
    expect(unmet(on, item)).toBe(false);
    expect(draw(key, on).querySelector(':disabled')).toBeNull();
  });
});

describe('pages', () => {
  it('open the settings in a tab of their own', () => {
    expect(manifest).toContain("options_ui: { page: 'options.html', open_in_tab: true }");
  });

  it('draw the permission button in the theme and corners it is told, on a clear page', () => {
    const page = permissionPage;
    expect(page).toContain("data-theme='light'");
    expect(page).toContain("data-corners='sharp'");
    expect(page).toContain('background: transparent');
  });

  it('takes theme and corners from the menu’s message', async () => {
    document.body.innerHTML = '<button disabled>Allow access</button>';
    vi.stubGlobal('chrome', { runtime: { id: 'x', sendMessage: async () => null } });
    await import('../src/menu/permission');
    const event = new MessageEvent('message', { data: { token: 't', dark: false, sharp: true } });
    Object.defineProperty(event, 'ports', { value: [{ postMessage() {} }] });
    window.dispatchEvent(event);
    expect(document.documentElement.dataset).toMatchObject({ theme: 'light', corners: 'sharp' });
    vi.unstubAllGlobals();
  });
});

describe('the menu’s headings', () => {
  it('never repeat a heading under itself, and go h1 then h2 on Home', async () => {
    const data: Record<string, unknown> = {};
    const area = { get: async () => ({ ...data }), set: async () => {} } as ExtStorageArea;
    const menu = new Menu({ doc: document, root: document, mode: 'page', storage: { sync: area, local: area }, version: '1', channel: () => null, openPage: () => {}, onTheme: () => {} });
    document.body.replaceChildren(menu.element);
    await menu.start({ view: 'category', id: 'chat' });
    for (const page of document.querySelectorAll('#page .sub-page')) {
      const title = page.querySelector('h2')!.textContent;
      expect([...page.querySelectorAll('h3, .block .name')].map((h) => h.textContent)).not.toContain(title);
    }
    menu.go({ view: 'category', id: 'highlights', page: 'people' });
    expect([...document.querySelectorAll('#page .block .name')].map((n) => n.textContent)).not.toContain('Never highlight');
    menu.go({ view: 'home' });
    expect(document.querySelector('#page h3')).toBeNull();
    expect(document.querySelectorAll('#page h2').length).toBeGreaterThan(3);
    const search = menu.search;
    search.value = 'changelog';
    search.dispatchEvent(new Event('input'));
    expect(document.querySelector('#page')!.textContent).toContain('Open changelog');
  });
});

describe('rule rows', () => {
  it('name each row’s controls apart', () => {
    const s = merge({ chat: { highlights: [{ pattern: 'gg' }, { pattern: 'wp' }] } });
    const node = draw('chat.highlights', s);
    const names = [...node.querySelectorAll('.rule:not(.new) :is(input, select, button)')].map((c) => c.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Remove Words rule 2: wp');
  });

  it('an unset color shows the color it stands for', () => {
    const builtin = findSection('highlights', 'More built in')!.items[0]!;
    document.body.replaceChildren(itemNode(ctx(DEFAULTS), builtin));
    expect(document.querySelector<HTMLInputElement>('.swatch')!.value).toBe(BUILTIN_COLORS.replies);
    expect(document.querySelectorAll('input[type="checkbox"]:not(.box)')).toHaveLength(0);
    expect(draw('highlight.badges', merge({ highlight: { badges: [{ badge: 'vip' }] } })).querySelector<HTMLInputElement>('.swatch')!.value).toBe(BADGE_COLOR);
  });
});
