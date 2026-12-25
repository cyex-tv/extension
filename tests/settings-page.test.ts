// @vitest-environment jsdom
// The settings menu's data and the options page: categories, search, "reset this group", the
// backup file, and the page itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_APP, backupFile, groupHits, isDefault, itemKeys, readBackup, resetSection, search } from '../src/options/model';
import { CATEGORIES, GROUPS, findCategory, findSection, getPath, sectionsOf } from '../src/options/schema';
import { DEFAULTS, STORAGE_KEY, merge } from '../src/settings';
import { SAVE_GAP_MS } from '../src/ui/saver';

const section = (category: string, title: string) => findSection(category, title)!;

/** Every setting key the settings page had before the menu regrouped it: none may go missing. */
const KEYS_BEFORE = [
  'chat.deleted', 'chat.readableColors', 'chat.alternate', 'chat.separators', 'chat.fontSize', 'chat.font', 'chat.lineHeight', 'chat.compact', 'chat.lastRead', 'chat.repeats',
  'chat.cleanInvisible', 'chat.cleanZalgo', 'chat.timestamps', 'chat.seconds', 'chat.clock', 'chat.tabComplete', 'chat.mentionComma', 'chat.emoteMenu', 'chat.shortcuts',
  'animations', 'animateOnlyFocused', 'tooltips', 'chat.richTooltips', 'chat.emoteScale', 'chat.emoteClick', 'chat.emoteHide', 'chat.hiddenEmoteStyle', 'emotes', 'order', 'cosmetics', 'overrideOthers',
  'chat.mentions', 'chat.mentionSound', 'chat.mentionsInbox', 'chat.firstMessages', 'chat.ownMessages', 'chat.myNames', 'chat.sound', 'chat.volume', 'chat.highlights', 'chat.people', 'chat.neverHighlight',
  'chat.ignores', 'chat.hiddenPeople', 'chat.usercardMessages', 'chat.usercardNotes', 'chat.nicknames', 'chat.autoClaim', 'disabledChannels', 'theme',
];
const DRAWN_BEFORE = ['providers', 'cosmetics', 'notes', 'hiddenEmotes', 'link', 'shortcuts', 'backup'];

describe('categories', () => {
  it('sit in the rail groups, each with an icon and sub-pages, ids unique', () => {
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
    for (const c of CATEGORIES) {
      expect(GROUPS).toContain(c.group);
      expect(c.icon.length).toBeGreaterThan(5);
      expect(c.pages.length).toBeGreaterThan(0);
      expect(new Set(c.pages.map((p) => p.id)).size, c.id).toBe(c.pages.length);
      for (const p of c.pages) expect(p.sections.length, `${c.id}/${p.id}`).toBeGreaterThan(0);
    }
    expect(CATEGORIES.filter((c) => c.group === 'Chat').map((c) => c.id)).toEqual(['chat', 'emotes', 'highlights', 'filters', 'users', 'moderation', 'notifications', 'writing']);
    expect(findCategory('twitch')!.pages.map((p) => p.title)).toEqual(['Navigation', 'Side bar', 'Channel and chat', 'Player']);
  });

  it('every item key points at a real setting', () => {
    for (const c of CATEGORIES) for (const s of sectionsOf(c)) for (const i of s.items) for (const k of itemKeys(i)) expect(getPath(DEFAULTS, k), `${c.id} ${k}`).not.toBeUndefined();
  });

  it('keeps every key and drawn item the settings page had, each once', () => {
    const items = CATEGORIES.flatMap(sectionsOf).flatMap((s) => s.items);
    const all = items.flatMap(itemKeys);
    const since = ['shareEmoteCounts', 'mod.', 'history.', 'links.', 'notify.', 'translate.', 'chat.usercardLogs', 'chat.usercardNames', 'page.', 'streamer.', 'names.', 'lines.', 'similar.', 'highlight.', 'composer.', 'emoteFx.', 'card.', 'badgeSets.', 'modPlus.', 'box.', 'alerts.',
      'nameFonts', 'sevenMirror', 'sevenPresence', 'corners', 'twitchColor', 'twitchAccent', 'twitchCorners',
      // Deck parity, chat part.
      'chat.pause', 'chat.scrollback', 'chat.hiddenIn', 'chat.emoteChanges', 'chat.plainNames', 'chat.emoteMenuOnly', 'chat.tabPreview', 'chat.badgeCards'];
    const isNew = (k: string) => since.some((p) => k.startsWith(p));
    const keys = all.filter((k) => !k.startsWith('chat.hide.') && !k.startsWith('chat.hideKick.') && !isNew(k));
    expect([...keys].sort()).toEqual([...KEYS_BEFORE].sort());
    // Settings added since (Moderation, history, link previews, notifications, translation) are each drawn once too.
    const added = all.filter(isNew);
    expect(new Set(added).size).toBe(added.length);
    // The other list of this kind says how to drag the chat's width.
    const drawn = items.filter((i) => !(i.kind === 'shortcuts' && i.keys[0]![0] === 'Drag'));
    for (const kind of DRAWN_BEFORE) expect(drawn.filter((i) => i.kind === kind), kind).toHaveLength(1);
  });

  it('old page ids still find their category', () => {
    expect(findCategory('usercard')!.id).toBe('users');
    expect(findCategory('ignores')!.id).toBe('filters');
    expect(findCategory('about')!.id).toBe('extension');
  });

  it('every hint is one short line', () => {
    for (const c of CATEGORIES)
      for (const s of sectionsOf(c))
        for (const i of s.items) if ('hint' in i && i.hint) expect(i.hint.length, i.hint).toBeLessThan(160);
  });
});

describe('search', () => {
  it('finds items by label, hint, section, sub-page and category, every word', () => {
    expect(search(CATEGORIES, '')).toEqual([]);
    const prime = search(CATEGORIES, 'prime');
    expect(prime).toHaveLength(1);
    expect(prime[0]!.category.id).toBe('twitch');
    expect(prime[0]!.page.id).toBe('navigation');
    expect(prime[0]!.items.map((i) => ('key' in i ? i.key : ''))).toEqual(['chat.hide.topPrime']);
    // Section words count too: "side bar kick" is Kick's side bar only.
    const kickSide = search(CATEGORIES, 'side bar kick');
    expect(kickSide.length).toBeGreaterThan(0);
    expect(kickSide.every((h) => h.category.id === 'kick')).toBe(true);
    expect(search(CATEGORIES, 'TIMESTAMPS').some((h) => h.section.title === 'Timestamps')).toBe(true);
    expect(search(CATEGORIES, '7tv order').some((h) => h.items.some((i) => i.kind === 'providers'))).toBe(true);
    expect(search(CATEGORIES, 'zzzz nothing')).toEqual([]);
  });

  it('groups hits by category, in menu order', () => {
    const groups = groupHits(search(CATEGORIES, 'sidebar'));
    expect(groups.map((g) => g.category.id)).toEqual(['notifications', 'twitch', 'kick', 'streamer']);
    expect(groups.every((g) => g.hits.every((h) => h.category === g.category))).toBe(true);
  });
});

describe('reset this group', () => {
  it('knows when a section is at its defaults, and resets only that section', () => {
    const side = section('twitch', 'Side bar');
    const changed = merge({ chat: { hide: { sidebar: true, topPrime: true }, timestamps: true } });
    expect(isDefault(DEFAULTS, side)).toBe(true);
    expect(isDefault(changed, side)).toBe(false);
    const out = resetSection(changed, side);
    expect(out.chat.hide.sidebar).toBe(false);
    expect(out.chat.hide.topPrime).toBe(true);
    expect(out.chat.timestamps).toBe(true);
    expect(isDefault(out, side)).toBe(true);
  });

  it('resets drawn items too (provider order and switches)', () => {
    const which = section('emotes', 'Which wins');
    const changed = merge({ order: ['ffz', 'bttv', '7tv', 'cyextv'], emotes: { bttv: false } });
    expect(isDefault(changed, which)).toBe(false);
    const out = resetSection(changed, which);
    expect(out.order).toEqual(DEFAULTS.order);
    expect(out.emotes.bttv).toBe(true);
  });
});

describe('backup file', () => {
  it('holds only the changed settings and the notes, named by date', () => {
    const s = merge({ animations: 'off', chat: { hide: { bits: true } } });
    const f = backupFile(s, { 'twitch:lumen_fox': { nick: 'Fox', note: '' } }, new Date(2026, 10, 17));
    expect(f.name).toBe('cyextv-settings-2026-11-17.json');
    const data = JSON.parse(f.text);
    expect(data.app).toBe(BACKUP_APP);
    expect(data.settings).toEqual({ animations: 'off', chat: { hide: { bits: true } } });
    expect(data.userNotes['twitch:lumen_fox'].nick).toBe('Fox');
  });

  it('reads its own file back the same', () => {
    const s = merge({ theme: 'light', chat: { myNames: ['me'], hideKick: { pinned: true } } });
    const back = readBackup(backupFile(s, {}, new Date()).text);
    expect(back.ok && back.settings).toEqual(s);
    expect(back.ok && back.notes).toEqual({});
  });

  it('turns away anything else with a clear message', () => {
    expect(readBackup('nope')).toEqual({ ok: false, error: 'That file isn’t valid JSON.' });
    expect(readBackup('{"settings":{}}')).toMatchObject({ ok: false, error: 'That isn’t a cyex.tv settings file.' });
    expect(readBackup(JSON.stringify({ app: BACKUP_APP, version: 99, settings: {} }))).toMatchObject({ ok: false });
    expect(readBackup('x'.repeat(300_000))).toMatchObject({ ok: false });
    const junk = readBackup(JSON.stringify({ app: BACKUP_APP, version: 1, settings: { animations: 'sideways', chat: { volume: 'loud', hide: { bits: 'yes' } } } }));
    expect(junk.ok && junk.settings).toEqual(DEFAULTS);
  });
});

describe('the options page', () => {
  const data: { sync: Record<string, unknown>; local: Record<string, unknown> } = { sync: {}, local: {} };
  const area = (d: Record<string, unknown>): ExtStorageArea => ({
    get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
    set: async (items) => void Object.assign(d, items),
  });
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  /** Past the save gap, so a change right after another is written too. */
  const settle = async () => {
    await new Promise((r) => setTimeout(r, SAVE_GAP_MS + 20));
    await flush();
  };

  beforeEach(async () => {
    data.sync = {};
    data.local = {};
    vi.resetModules();
    vi.stubGlobal('chrome', {
      runtime: { id: 'x', openOptionsPage: vi.fn(), getURL: (p: string) => p, getManifest: () => ({ version: '0.1.0' }), sendMessage: vi.fn(), onMessage: { addListener() {} }, onInstalled: { addListener() {} } },
      tabs: { query: async () => [], create: vi.fn() },
      storage: { sync: area(data.sync), local: area(data.local), onChanged: { addListener() {} } },
    });
    location.hash = '#twitch';
    document.body.innerHTML = '<div id="menu"></div>';
    await import('../src/options/index');
    await flush();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the rail with Home, Changelog and the groups, the open category marked, and all its sub-pages', () => {
    expect([...document.querySelectorAll('.nav-label')].map((l) => l.textContent)).toEqual(['Chat', 'Layout', 'Extension']);
    expect(document.querySelector('[data-fk="nav:home"]')!.textContent).toBe('Home');
    expect(document.querySelector('[data-fk="nav:changelog"]')!.textContent).toBe('Changelog');
    const open = document.querySelector('.nav-item[aria-current="page"]')!;
    expect(open.textContent).toBe('Twitch');
    expect(open.getAttribute('aria-expanded')).toBe('true');
    expect([...document.querySelectorAll('.nav-sub')].map((b) => b.textContent)).toEqual(['Navigation', 'Side bar', 'Channel and chat', 'Player']);
    expect(document.querySelector('#page h1')!.textContent).toBe('Twitch');
    expect([...document.querySelectorAll('#page .sub-page .sub-head h2')].map((h) => h.textContent)).toEqual(['Navigation', 'Side bar', 'Channel and chat', 'Player']);
    // No dialog chrome on the page.
    expect(document.querySelector('.menu .close')).toBeNull();
  });

  it('a switch saves, keeps focus, and its section offers Reset with an undo', async () => {
    const sw = [...document.querySelectorAll<HTMLInputElement>('#sp-twitch-sidebar .switch')][0]!;
    sw.focus();
    sw.click();
    await flush();
    expect(merge(data.sync[STORAGE_KEY]).chat.hide.sidebar).toBe(true);
    expect((document.activeElement as HTMLElement).dataset.fk).toBe(sw.dataset.fk);
    const reset = document.querySelector<HTMLButtonElement>('[aria-label="Reset Side bar to the defaults"]')!;
    reset.click();
    await settle();
    expect(merge(data.sync[STORAGE_KEY]).chat.hide.sidebar).toBe(false);
    expect(document.querySelector('#toast')!.textContent).toContain('Side bar is back to the defaults.');
    [...document.querySelectorAll<HTMLButtonElement>('#toast button')].find((b) => b.textContent === 'Undo')!.click();
    await settle();
    expect(merge(data.sync[STORAGE_KEY]).chat.hide.sidebar).toBe(true);
  });

  it('search shows matches from every category, grouped, and clears with Escape', () => {
    const box = document.querySelector<HTMLInputElement>('#search')!;
    box.value = 'nickname';
    box.dispatchEvent(new Event('input'));
    expect(document.querySelector('#page h1')!.textContent).toBe('Search');
    // One block per category, in rail order.
    expect([...document.querySelectorAll('#page .sub-head h2')].map((h) => h.textContent)).toEqual(['Highlights', 'Users', 'Extension']);
    expect(document.querySelector('#page')!.textContent).toContain('Usercard');
    expect(document.querySelector('.nav-item[aria-current="page"]')).toBeNull();
    box.value = 'qqqq';
    box.dispatchEvent(new Event('input'));
    expect(document.querySelector('.empty')!.textContent).toContain('Nothing matches');
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('#page h1')!.textContent).toBe('Twitch');
  });

  it('Ctrl+K focuses the search; a click on a sub-page keeps it in the address', () => {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    expect(document.activeElement).toBe(document.querySelector('#search'));
    document.querySelector<HTMLButtonElement>('[data-fk="nav:twitch/player"]')!.click();
    expect(location.hash).toBe('#twitch/player');
    expect(document.querySelector('.nav-sub[aria-current="location"]')!.textContent).toBe('Player');
  });

  it('Home shows the version, links, quick switches and setup; Changelog lists the versions', () => {
    document.querySelector<HTMLButtonElement>('[data-fk="nav:home"]')!.click();
    const page = document.querySelector('#page')!;
    expect(page.querySelector('h1')!.textContent).toBe('Home');
    expect(page.textContent).toContain('Version 0.1.0');
    expect([...page.querySelectorAll<HTMLAnchorElement>('a.btn')].map((a) => a.href)).toEqual(expect.arrayContaining(['https://cyex.tv/', 'https://cyex.tv/emotes']));
    expect(page.querySelector<HTMLAnchorElement>('a[href="onboarding.html"]')!.textContent).toBe('Run setup again');
    // Every group of links says what it is.
    for (const s of page.querySelectorAll('.home > .section')) expect(s.querySelectorAll('.panel').length, s.querySelector('h2')!.textContent!).toBeLessThanOrEqual(1);
    expect(page.querySelectorAll('.switch').length).toBe(4);
    [...page.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Open backup')!.click();
    expect(location.hash).toBe('#extension/backup');
    document.querySelector<HTMLButtonElement>('[data-fk="nav:changelog"]')!.click();
    expect(document.querySelector('#page h1')!.textContent).toBe('Changelog');
    expect(document.querySelector('#page .sub-head h2')!.textContent).toMatch(/^Version \d/);
  });
});
