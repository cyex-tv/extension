// @vitest-environment jsdom
// The welcome page: roles and their presets, how picks combine, the review, what Finish writes,
// skipping, when it opens, the theme, and the page itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHOICE_ORDER,
  CLEAN_TWITCH,
  KNOBS,
  ONBOARDING_KEY,
  ONBOARDING_VERSION,
  PRESETS,
  ROLES,
  type Role,
  STREAMER_HIDE,
  type State,
  apply,
  back,
  canContinue,
  combine,
  drop,
  initial,
  isRerun,
  knobsFor,
  next,
  readProgress,
  review,
  setValue,
  shouldShow,
  skip,
  steps,
  toggleRole,
  undrop,
} from '../src/onboarding/model';
import { DEFAULTS, STORAGE_KEY, compact, merge } from '../src/settings';
import { THEME_MIRROR, applyTheme, readMirror, resolveTheme } from '../src/ui/theme';

/** A state with these roles picked, on the review. */
function picked(...roles: Role[]): State {
  let s = next(initial());
  for (const r of roles) s = toggleRole(s, r);
  return { ...s, step: 'review' };
}
const finish = (s: State) => apply(DEFAULTS, { ...s, step: 'done' });

describe('roles and presets', () => {
  it('has three roles, each step with 4 to 8 controls, every control known', () => {
    expect(ROLES).toEqual(['viewer', 'streamer', 'mod']);
    for (const r of ROLES) {
      expect(PRESETS[r].length, r).toBeGreaterThanOrEqual(4);
      expect(PRESETS[r].length, r).toBeLessThanOrEqual(8);
      for (const [id, v] of PRESETS[r]) {
        const k = KNOBS[id];
        expect(k, id).toBeDefined();
        if (k!.options) expect(k!.options.map(([o]) => o), id).toContain(v);
        else expect(typeof v, id).toBe('boolean');
      }
    }
  });

  it('viewer and chatter: mentions with sound, Tab, emote menu, colours, timestamps, Clean Twitch, bonus points', () => {
    const out = finish(picked('viewer'));
    expect(out.chat).toMatchObject({ mentions: true, mentionSound: true, tabComplete: true, mentionComma: false, emoteMenu: true, readableColors: true, timestamps: true, repeats: 'off', autoClaim: true });
    for (const k of CLEAN_TWITCH) expect(out.chat.hide[k], k).toBe(true);
    expect(out.chat.hide.sidebar).toBe(false);
    expect(out.mod).toEqual(DEFAULTS.mod);
  });

  it('streamer: repeats off, the live hide set, faded deletes, still when unfocused, first messages', () => {
    const out = finish(picked('streamer'));
    expect(out.chat).toMatchObject({ readableColors: true, repeats: 'off', deleted: 'faded', firstMessages: true, timestamps: true, mentionSound: false });
    expect(out.animateOnlyFocused).toBe(true);
    for (const k of STREAMER_HIDE) expect(out.chat.hide[k], k).toBe(true);
    // Streamers react to these, so they stay.
    expect(out.chat.hide.predictions).toBe(false);
    expect(out.chat.hide.firstChatter).toBe(false);
  });

  it('moderator: mod tools, slider, line buttons, keep on clear, strike, every mod-only highlight, /nuke off', () => {
    const out = finish(picked('mod'));
    expect(out.mod).toMatchObject({ enabled: true, slider: true, buttons: DEFAULTS.mod.buttons, keepOnClear: true, nuke: false });
    expect(Object.values(out.mod.flags).every(Boolean)).toBe(true);
    expect(out.chat.deleted).toBe('strike');
    expect(out.chat.firstMessages).toBe(true);
    expect(KNOBS['mod.nuke']!.warn).toBeTruthy();
  });

  it('every preset, alone or combined, gives only valid settings (unchanged by merge and a save round trip)', () => {
    const sets: Role[][] = [['viewer'], ['streamer'], ['mod'], ['viewer', 'streamer'], ['viewer', 'mod'], ['streamer', 'mod'], ['viewer', 'streamer', 'mod']];
    for (const roles of sets) {
      const out = finish(picked(...roles));
      expect(merge(out), roles.join()).toEqual(out);
      expect(merge(JSON.parse(JSON.stringify(compact(out)))), roles.join()).toEqual(out);
    }
  });
});

describe('combining', () => {
  it('lists each shared control once, in step order', () => {
    const ids = knobsFor(['mod', 'viewer', 'streamer']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe(PRESETS.viewer[0]![0]);
    expect(ids.filter((i) => i === 'firstMessages')).toHaveLength(1);
  });

  it('a choice comes from moderator, then streamer, then viewer', () => {
    expect(CHOICE_ORDER).toEqual(['mod', 'streamer', 'viewer']);
    expect(combine(['streamer', 'mod']).deleted).toBe('strike');
    expect(combine(['streamer']).deleted).toBe('faded');
    expect(combine(['viewer', 'streamer']).repeats).toBe('off');
    expect(combine(['viewer']).repeats).toBe('off');
  });

  it('on wins for switches, across controls that share keys too', () => {
    expect(combine(['viewer', 'streamer']).readableColors).toBe(true);
    // Clean Twitch on, the streamer's hide set off: the keys they share stay hidden.
    const out = finish(setValue(picked('viewer', 'streamer'), 'liveClutter', false));
    for (const k of CLEAN_TWITCH) expect(out.chat.hide[k], k).toBe(true);
    expect(out.chat.hide.recommended).toBe(false);
  });

  it('all three together', () => {
    const out = finish(picked('viewer', 'streamer', 'mod'));
    expect(out.chat).toMatchObject({ deleted: 'strike', repeats: 'off', mentionSound: true, timestamps: true, firstMessages: true });
    expect(out.animateOnlyFocused).toBe(true);
    expect(out.mod.nuke).toBe(false);
    for (const k of [...CLEAN_TWITCH, ...STREAMER_HIDE]) expect(out.chat.hide[k], k).toBe(true);
  });

  it('changing roles keeps what was changed by hand, and forgets controls no longer shown', () => {
    let s = setValue(picked('viewer'), 'timestamps', false);
    s = toggleRole(s, 'streamer');
    expect(s.values.timestamps).toBe(false);
    expect(s.values.deleted).toBe('faded');
    s = toggleRole(s, 'viewer');
    expect('timestamps' in s.values).toBe(false);
    expect(s.touched).not.toContain('timestamps');
    s = toggleRole(s, 'viewer');
    expect(s.values.timestamps).toBe(true);
  });

  it('a control set by hand ignores a later role’s preset for it', () => {
    const s = toggleRole(setValue(picked('streamer'), 'deleted', 'hidden'), 'mod');
    expect(s.values.deleted).toBe('hidden');
  });
});

describe('steps', () => {
  it('starts on welcome, then roles, one step per pick in a fixed order, review and done', () => {
    expect(initial().step).toBe('welcome');
    let s = toggleRole(toggleRole(next(initial()), 'mod'), 'viewer');
    expect(steps(s)).toEqual(['welcome', 'roles', 'viewer', 'mod', 'review', 'done']);
    s = next(s);
    expect(s.step).toBe('viewer');
    s = next(s);
    expect(next(s).step).toBe('review');
    expect(back(back(back(s))).step).toBe('welcome');
  });

  it('needs at least one role to continue', () => {
    const s = next(initial());
    expect(s.step).toBe('roles');
    expect(canContinue(s)).toBe(false);
    expect(next(s)).toBe(s);
    expect(canContinue(toggleRole(s, 'streamer'))).toBe(true);
  });

  it('skip from any step saves nothing', () => {
    for (const s of [initial(), next(initial()), next(toggleRole(next(initial()), 'viewer')), picked('viewer', 'mod')]) {
      const out = skip(s);
      expect(out).toMatchObject({ step: 'done', skipped: true });
      expect(apply(DEFAULTS, out)).toBe(DEFAULTS);
    }
  });

  it('nothing picked changes nothing', () => {
    expect(apply(DEFAULTS, { ...initial(), step: 'done' })).toBe(DEFAULTS);
  });

  it('ignores values for controls the picked roles don’t show', () => {
    expect(setValue(picked('streamer'), 'autoClaim', true).values.autoClaim).toBeUndefined();
  });
});

describe('review', () => {
  it('lists only what changes from the settings, grouped by role, each control once', () => {
    const groups = review(DEFAULTS, picked('viewer', 'streamer', 'mod'));
    expect(groups.map((g) => g.role)).toEqual(['viewer', 'streamer', 'mod']);
    const ids = groups.flatMap((g) => g.lines.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
    // On by default already: not listed.
    expect(ids).not.toContain('emoteMenu');
    expect(ids).not.toContain('readableColors');
    expect(ids).toContain('cleanTwitch');
    expect(groups[0]!.lines.find((l) => l.id === 'mentions')).toMatchObject({ label: 'Your name', value: 'Highlight and sound' });
    expect(ids).not.toContain('repeats');
    // Deleted messages: the moderator's Strike wins over Faded, and Strike is the default.
    expect(groups[1]!.lines.map((l) => l.id)).toEqual(['liveClutter', 'animateOnlyFocused']);
    // Strike is the default, and so are mod tools, slider and buttons: only the highlights change.
    expect(groups[2]!.lines.map((l) => l.id)).toEqual(['mod.flags']);
  });

  it('a role whose preset changes nothing still gets an empty group', () => {
    const mine = merge({ mod: { flags: { returning: true } } });
    expect(review(mine, picked('mod'))).toEqual([{ role: 'mod', lines: [] }]);
  });

  it('removing a line leaves that setting as it is; undo and changing it by hand put it back', () => {
    let s = drop(picked('viewer'), 'cleanTwitch');
    expect(review(DEFAULTS, s)[0]!.lines.map((l) => l.id)).not.toContain('cleanTwitch');
    expect(finish(s).chat.hide.topPrime).toBe(false);
    expect(finish(s).chat.timestamps).toBe(true);
    expect(drop(s, 'cleanTwitch')).toBe(s);
    expect(finish(undrop(s, 'cleanTwitch')).chat.hide.topPrime).toBe(true);
    expect(setValue(s, 'cleanTwitch', true).dropped).toEqual([]);
  });

  it('removing every line saves nothing', () => {
    let s = picked('viewer', 'streamer', 'mod');
    for (const g of review(DEFAULTS, s)) for (const l of g.lines) s = drop(s, l.id);
    expect(finish(s)).toBe(DEFAULTS);
  });

  it('is measured against your own settings when run again; on keeps line buttons you arranged', () => {
    const mine = merge({ chat: { timestamps: true }, mod: { buttons: ['ban'] } });
    expect(review(mine, picked('viewer', 'mod'))[0]!.lines.map((l) => l.id)).not.toContain('timestamps');
    expect(apply(mine, { ...picked('mod'), step: 'done' }).mod.buttons).toEqual(['ban']);
    expect(apply(merge({ mod: { buttons: [] } }), { ...picked('mod'), step: 'done' }).mod.buttons).toEqual(DEFAULTS.mod.buttons);
    expect(finish(setValue(picked('mod'), 'mod.buttons', false)).mod.buttons).toEqual([]);
  });

  it('words choices by their label and switches as On or Off', () => {
    const s = setValue(setValue(picked('viewer'), 'tabComplete', 'comma'), 'autoClaim', false);
    const lines = review(DEFAULTS, s)[0]!.lines;
    expect(lines.find((l) => l.id === 'tabComplete')!.value).toBe('On, with a comma');
    expect(lines.find((l) => l.id === 'autoClaim')).toBeUndefined();
    expect(finish(s).chat.mentionComma).toBe(true);
    const nuke = review(DEFAULTS, setValue(picked('mod'), 'mod.nuke', true))[0]!.lines.find((l) => l.id === 'mod.nuke');
    expect(nuke).toMatchObject({ value: 'On' });
  });
});

describe('run again', () => {
  const mine = merge({ chat: { deleted: 'hidden', autoClaim: true, hide: { topPrime: true } }, mod: { enabled: false, buttons: [] } });
  const again = (...roles: Role[]) => ({ ...roles.reduce(toggleRole, next(initial(mine))), step: 'review' as const });

  it('starts every control from what is saved, and proposes nothing', () => {
    const s = again('viewer', 'streamer', 'mod');
    expect(s.values).toMatchObject({ mentions: 'on', tabComplete: 'on', deleted: 'hidden', autoClaim: true, cleanTwitch: false, 'mod.enabled': false, 'mod.buttons': false, 'mod.flags': true });
    expect(review(mine, s).flatMap((g) => g.lines)).toEqual([]);
    expect(apply(mine, { ...s, step: 'done' })).toBe(mine);
  });

  it('reads every control the way it writes it', () => {
    for (const k of Object.values(KNOBS)) for (const v of k.options?.map(([o]) => o) ?? [true, false]) expect(k.read(merge(k.write(DEFAULTS, v))), `${k.id} ${v}`).toBe(v);
  });

  it('saves only what you change', () => {
    const s = setValue(again('viewer', 'mod'), 'mod.enabled', true);
    expect(review(mine, s).flatMap((g) => g.lines.map((l) => l.id))).toEqual(['mod.enabled']);
    const out = apply(mine, { ...s, step: 'done' });
    expect(out).toEqual(merge({ ...mine, mod: { ...mine.mod, enabled: true } }));
    // Part of a set stays as it was, also after switching it on and off again.
    expect(apply(mine, { ...setValue(setValue(again('viewer'), 'cleanTwitch', true), 'cleanTwitch', false), step: 'done' })).toBe(mine);
  });

  it('is told by an earlier finish, or by settings of your own', () => {
    expect(isRerun(undefined, DEFAULTS)).toBe(false);
    expect(isRerun({ done: true, version: 1, at: 1 }, DEFAULTS)).toBe(true);
    expect(isRerun(undefined, mine)).toBe(true);
  });
});

describe('run again with hide sets that share keys', () => {
  const both = finish(picked('viewer', 'streamer'));
  const again = () => ({ ...(['viewer', 'streamer'] as Role[]).reduce(toggleRole, next(initial(both))), step: 'done' as const });

  it.each([
    ['cleanTwitch', 'liveClutter', CLEAN_TWITCH, STREAMER_HIDE],
    ['liveClutter', 'cleanTwitch', STREAMER_HIDE, CLEAN_TWITCH],
  ])('switching %s off leaves %s, not touched, fully on', (off, kept, offKeys, keptKeys) => {
    const out = apply(both, setValue(again(), off, false));
    expect(KNOBS[kept]!.read(out)).toBe(true);
    for (const k of offKeys) expect(out.chat.hide[k], k).toBe(keptKeys.includes(k));
  });
});

describe('when it opens', () => {
  it('opens on a fresh install only, and not again once finished', () => {
    expect(shouldShow('install', undefined)).toBe(true);
    expect(shouldShow('update', undefined)).toBe(false);
    expect(shouldShow('browser_update', undefined)).toBe(false);
    expect(shouldShow('install', { done: true, version: ONBOARDING_VERSION, at: 1 })).toBe(false);
    expect(shouldShow('install', { done: true, version: 0 })).toBe(true);
    // An update never reopens it, whatever version was finished.
    expect(shouldShow('update', { done: true, version: 1 })).toBe(false);
    expect(readProgress('junk')).toBeNull();
  });
});

describe('theme', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
    localStorage.clear();
  });
  it('resolves system from the OS and sets data-theme for light only', () => {
    expect(resolveTheme('system', true)).toBe('light');
    expect(resolveTheme('system', false)).toBe('dark');
    applyTheme(document, 'light');
    expect(document.documentElement.dataset.theme).toBe('light');
    applyTheme(document, 'dark');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
  it('reads the mirror, system when unset or junk', () => {
    expect(readMirror(document)).toBe('system');
    localStorage.setItem(THEME_MIRROR, 'light');
    expect(readMirror(document)).toBe('light');
    localStorage.setItem(THEME_MIRROR, 'dark');
    expect(readMirror(document)).toBe('dark');
    localStorage.setItem(THEME_MIRROR, 'neon');
    expect(readMirror(document)).toBe('system');
  });
  it('keeps the theme setting valid', () => {
    expect(DEFAULTS.theme).toBe('system');
    expect(merge({ theme: 'dark' }).theme).toBe('dark');
    expect(merge({ theme: 'pink' }).theme).toBe('system');
  });
  it('never-touched users follow the system; an explicit dark choice is stored and kept', () => {
    expect(merge(undefined).theme).toBe('system');
    expect(merge({}).theme).toBe('system');
    const chosen = compact({ ...DEFAULTS, theme: 'dark' });
    expect(chosen.theme).toBe('dark');
    expect(merge(chosen).theme).toBe('dark');
    expect(compact(DEFAULTS).theme).toBeUndefined();
  });
  it('a light OS gets the light theme on first run, a dark OS the dark one', () => {
    const mm = (light: boolean) => ({ matches: light }) as MediaQueryList;
    const spy = vi.fn<(q: string) => MediaQueryList>();
    vi.stubGlobal('matchMedia', spy);
    spy.mockReturnValue(mm(true));
    applyTheme(document, DEFAULTS.theme);
    expect(document.documentElement.dataset.theme).toBe('light');
    spy.mockReturnValue(mm(false));
    applyTheme(document, DEFAULTS.theme);
    expect(document.documentElement.dataset.theme).toBeUndefined();
    vi.unstubAllGlobals();
  });
});

describe('the page', () => {
  const data: { sync: Record<string, unknown>; local: Record<string, unknown> } = { sync: {}, local: {} };
  let writes = 0;
  let refuse = false;
  const area = (d: Record<string, unknown>, counted = false): ExtStorageArea => ({
    get: async (k) => (typeof k === 'string' ? (k in d ? { [k]: d[k] } : {}) : { ...d }),
    set: async (items) => {
      if (counted && refuse) throw new Error('QUOTA_BYTES_PER_ITEM quota exceeded');
      if (counted) writes++;
      Object.assign(d, items);
    },
  });
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('#step button')];
  const labels = () => buttons().map((b) => b.textContent);
  const press = async (text: string) => {
    const b = buttons().find((x) => x.textContent === text);
    if (!b) throw new Error(`No button "${text}" in ${labels().join(', ')}`);
    b.click();
    await flush();
  };
  const title = () => document.querySelector('h1')!.textContent;
  const tick = (label: string) => {
    const box = [...document.querySelectorAll<HTMLLabelElement>('.role')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!;
    box.click();
  };
  let removeTab: ReturnType<typeof vi.fn>;
  let access: { request: ReturnType<typeof vi.fn>; contains: ReturnType<typeof vi.fn> };
  const allow = () => document.querySelector<HTMLButtonElement>('.history-allow')!;

  beforeEach(async () => {
    data.sync = {};
    data.local = {};
    writes = 0;
    refuse = false;
    vi.resetModules();
    removeTab = vi.fn(async () => {});
    access = { request: vi.fn(async () => true), contains: vi.fn(async () => false) };
    const api = {
      permissions: access,
      runtime: { id: 'x', openOptionsPage: vi.fn(async () => {}), getURL: (p: string) => p, sendMessage: vi.fn(), onMessage: { addListener() {} }, onInstalled: { addListener() {} } },
      tabs: { query: async () => [], create: vi.fn(async () => ({})), getCurrent: async () => ({ id: 7 }), remove: removeTab },
      storage: { sync: area(data.sync, true), local: area(data.local), onChanged: { addListener() {} } },
    };
    vi.stubGlobal('chrome', api);
    document.body.innerHTML = '<main id="step"></main><div id="toast"></div>';
    await import('../src/onboarding/index');
    await flush();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('opens on welcome with the hollow mark, a step strip, Get started and Skip (no Back)', () => {
    expect(title()).toBe('Welcome to cyex.tv');
    expect(document.querySelector('.hero-mark svg rect')).not.toBeNull();
    expect(document.querySelector('.strip [aria-current="step"]')!.textContent).toContain('Welcome');
    expect(labels()).toEqual(['Skip, use defaults', 'Get started']);
  });

  it('run again: shows your choices, Skip changes nothing and says so', async () => {
    data.local[ONBOARDING_KEY] = { done: true, version: ONBOARDING_VERSION, at: 1 };
    data.sync[STORAGE_KEY] = { chat: { emoteMenu: false } };
    vi.resetModules();
    document.body.innerHTML = '<main id="step"></main><div id="toast"></div>';
    await import('../src/onboarding/index');
    await flush();
    expect(labels()).toEqual(['Skip', 'Get started']);
    await press('Get started');
    tick('Viewer and chatter');
    await press('Continue');
    const row = [...document.querySelectorAll<HTMLLabelElement>('.row')].find((r) => r.textContent!.startsWith('Emote menu'))!;
    expect(row.querySelector('input')!.checked).toBe(false);
    await press('Skip');
    expect(document.querySelector('#step .lead')!.textContent).toMatch(/^Nothing changed\./);
    // The step strip says "Done" already.
    expect(document.querySelector('#step > .label')).toBeNull();
    expect(writes).toBe(0);
  });

  it('skipping marks it done and writes no settings', async () => {
    await press('Skip, use defaults');
    expect(title()).toBe('You’re set');
    expect(data.sync[STORAGE_KEY]).toBeUndefined();
    expect(writes).toBe(0);
    expect(readProgress(data.local[ONBOARDING_KEY])?.done).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('h1'));
  });

  it('says on welcome what is sent where, with the privacy policy', () => {
    expect(document.querySelector('#step')!.textContent).toContain('No cookies or chat messages are sent.');
    expect(document.querySelector('#step a[href="https://cyex.tv/privacy"]')).not.toBeNull();
  });

  it('offers recent history on the last step and asks from the click', async () => {
    await press('Skip, use defaults');
    expect(document.body.textContent).toContain('Reload any Twitch or Kick tabs you have open.');
    expect(document.body.textContent).toContain('recent-messages.zneix.eu');
    expect(access.request).not.toHaveBeenCalled();
    allow().click();
    expect(access.request).toHaveBeenCalledWith({ origins: ['https://recent-messages.zneix.eu/*'] });
    await flush();
    expect(allow().textContent).toBe('Allowed');
    expect(allow().disabled).toBe(true);
    expect(writes).toBe(0);
    // No setting changed: open tabs are told the access is there.
    expect(data.local.accessGranted).toEqual(expect.any(Number));
  });

  it('a refusal leaves the button and the settings as they were', async () => {
    access.request.mockResolvedValue(false);
    await press('Skip, use defaults');
    allow().click();
    await flush();
    expect(allow().textContent).toBe('Allow');
    expect(document.querySelector('#toast')!.textContent).toContain('Not allowed');
    expect(writes).toBe(0);
  });

  it('shows history as allowed when it already is', async () => {
    access.contains.mockResolvedValue(true);
    await press('Skip, use defaults');
    expect(allow().textContent).toBe('Allowed');
  });

  it('Continue on roles needs a pick; Skip and Back are there', async () => {
    await press('Get started');
    expect(title()).toBe('How do you use chat?');
    expect(document.querySelectorAll('.role input[type="checkbox"]')).toHaveLength(3);
    const cont = buttons().find((b) => b.textContent === 'Continue')!;
    expect(cont.disabled).toBe(true);
    expect(labels()).toEqual(['Back', 'Skip, use defaults', 'Continue']);
    tick('Moderator');
    expect(cont.disabled).toBe(false);
    expect(document.querySelector('.role.on')!.textContent).toContain('Moderator');
    // The strip grows the picked role's step at once.
    expect([...document.querySelectorAll('.strip li')].map((l) => l.textContent)).toContain('3Moderator');
    tick('Moderator');
    expect(cont.disabled).toBe(true);
  });

  it('walks a viewer and moderator through their steps, the review and Finish', async () => {
    await press('Get started');
    tick('Viewer and chatter');
    tick('Moderator');
    await press('Continue');
    expect(title()).toBe('Viewer and chatter');
    // Timestamps off by hand.
    const ts = [...document.querySelectorAll<HTMLLabelElement>('.row')].find((r) => r.textContent!.startsWith('Show timestamps'))!.querySelector('input')!;
    expect(ts.checked).toBe(true);
    ts.click();
    // Tab completion with a comma.
    const comma = buttons().find((b) => b.textContent === 'On, with a comma')!;
    comma.click();
    expect(comma.getAttribute('aria-pressed')).toBe('true');
    await press('Continue');
    expect(title()).toBe('Moderator');
    expect([...document.querySelectorAll('.chip')].map((c) => c.textContent)).toEqual(['1m', '10m', '1h', '1d']);
    expect(document.querySelector('.warn')!.textContent).toMatch(/Careful/);
    await press('Continue');
    expect(title()).toBe('What will change');
    const rows = () => [...document.querySelectorAll('.row')].map((r) => r.textContent);
    // On by default now (cyex deck's), so switching it off by hand is a change to list.
    expect(rows()).toContain('Show timestampsOff');
    expect(rows()).toContain('Tab completionOn, with a comma');
    // Take Clean Twitch off; focus stays in the list; Undo puts it back, then take it off again.
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="Leave Clean Twitch as it is"]')!;
    remove.click();
    expect(document.querySelector('[aria-label="Leave Clean Twitch as it is"]')).toBeNull();
    expect((document.activeElement as HTMLElement).dataset.id).toBeTruthy();
    (document.querySelector('#toast button') as HTMLButtonElement).click();
    expect(document.querySelector('[aria-label="Leave Clean Twitch as it is"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[aria-label="Leave Clean Twitch as it is"]')!.click();
    expect(writes).toBe(0);
    await press('Finish');
    expect(title()).toBe('You’re set');
    expect(writes).toBe(1);
    const saved = merge(data.sync[STORAGE_KEY]);
    expect(saved.chat).toMatchObject({ timestamps: false, mentionComma: true, mentionSound: true, autoClaim: true });
    expect(saved.chat.hide.topPrime).toBe(false);
    expect(saved.mod.flags.returning).toBe(true);
    expect(readProgress(data.local[ONBOARDING_KEY])?.version).toBe(ONBOARDING_VERSION);
    expect(document.querySelector('a[href="https://cyex.tv"]')).not.toBeNull();
    expect(document.querySelector('a[href="https://www.twitch.tv"] svg')).not.toBeNull();
    expect(document.querySelector('a[href="https://kick.com"] svg')).not.toBeNull();
    expect(document.querySelector('a[href*="options.html"]')).toBeNull();
    expect([...document.querySelectorAll('button')].some(b => b.textContent === 'Open settings')).toBe(true);
    await press('Close this tab');
    expect(removeTab).toHaveBeenCalledWith(7);
  });

  it('keeps the setup page in place when settings open over it', () => {
    const fs = (globalThis as unknown as { process: { getBuiltinModule(id: 'node:fs'): { readFileSync(path: string, encoding: 'utf8'): string } } }).process.getBuiltinModule('node:fs');
    const popupCss = fs.readFileSync('src/popup/popup.css', 'utf8');
    // The toolbar popup grows for the menu; the setup page carries `welcome` and must not.
    expect(popupCss).toContain('body:not(.welcome):has(> #cyextv-menu)');
    expect(popupCss).not.toMatch(/^body:has\(> #cyextv-menu\)/m);
    expect(fs.readFileSync('src/onboarding/onboarding.html', 'utf8')).toContain('<body class="welcome">');
  });

  it('Back returns through the steps without saving', async () => {
    await press('Get started');
    tick('Streamer');
    await press('Continue');
    await press('Back');
    expect(title()).toBe('How do you use chat?');
    expect(document.querySelector<HTMLInputElement>('.role.on input')!.checked).toBe(true);
    await press('Back');
    expect(title()).toBe('Welcome to cyex.tv');
    expect(writes).toBe(0);
  });

  it('a refused save stays on the review with the reason, and marks nothing done', async () => {
    await press('Get started');
    tick('Streamer');
    await press('Continue');
    await press('Continue');
    refuse = true;
    await press('Finish');
    expect(title()).toBe('What will change');
    expect(document.querySelector('#toast')!.textContent).toMatch(/weren’t saved\. Too big to sync/);
    expect(data.local[ONBOARDING_KEY]).toBeUndefined();
  });
});
