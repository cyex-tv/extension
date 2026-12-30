// @vitest-environment jsdom
// The deck tools: their settings and permissions, the user card's facts (api.ivr.fi, roles.tv,
// 7TV, the page), the extra badge sets, more mod tools (mod and VIP, ad breaks, pin, off per
// channel, ban from a name click), the message box helpers and the live alerts and bell. The
// network is always a mock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { allowed, createFetcher, optionalOrigin } from '../src/background/fetcher';
import { createNotifier } from '../src/background/notify';
import { profile as twitchProfile } from '../src/main/card-profile';
import { badgeInfo, publicCard } from '../src/main/react';
import { cyexPicture, sevenCard, equipped } from '../src/features/people/card-header';
import { badgePicture } from '../src/providers/cdn';
import { homiesBadges, readChatsen, readDankchat, readFfzap, readHomies } from '../src/cosmetics/extra-badges';
import { chatBox, cheerBits, flagShortcodes, measure, readNotice } from '../src/features/composer/box';
import { readCommands } from '../src/features/composer/lists';
import type { LocalLists } from '../src/features/composer/lists';
import { command, supports } from '../src/features/moderation/commands';
import { moderation } from '../src/features/moderation/index';
import { pinFromMenu } from '../src/features/moderation/pin';
import { nameClicks } from '../src/features/names/clicks';
import { commandInBox, freeBox } from '../src/features/moderation/send';
import { bellAlerts, bellRise } from '../src/features/notify/bell';
import { liveAlerts } from '../src/features/notify/live';
import { readNotifyRequest } from '../src/features/notify/rules';
import { ago, readIvrUser, readRoleCounts, readRolePage, readSubAge, seventvProfile, subText } from '../src/features/people/card-data';
import { usercardNotes } from '../src/features/people/notes-card';
import { buttonText, cardFacts, fromLine, hexColor } from '../src/features/people/card-facts';
import { BADGE_SETS_SECTION, BOX_SECTION, USERCARD_SECTIONS } from '../src/features/tools-schema';
import { CARD_ITEMS, ivrNeeds, mergeAlerts, mergeBox, mergeCard, mergeModPlus, wantsLive } from '../src/features/tools-settings';
import type { Feature, FeatureContext, MessageInfo } from '../src/features/types';
import { getPath } from '../src/options/schema';
import { allNeeds, needsFor, needsPermission } from '../src/permissions';
import { DEFAULTS, type Settings, merge } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const line = (login: string, text: string, n: number, extra = '') =>
  `<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="${login}" data-cyextv-uid="${700 + n}" data-cyextv-msgid="${ID(n)}"${extra}><span class="chat-line__username-container"><img class="chat-badge" alt="Subscriber" src="https://static-cdn.jtvnw.net/badges/v1/sub/1"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="${login}" style="color: rgb(255, 105, 180);">${login}</span></span></span><span aria-hidden="true">: </span><span data-a-target="chat-line-message-body"><span class="text-fragment">${text}</span></span></div>`;
const PAGE = (lines: string) =>
  `<div data-test-selector="chat-scrollable-area__message-container">${lines}</div><div><button data-a-target="emote-picker-button"></button></div><div data-a-target="chat-input" contenteditable="true"></div><button data-a-target="chat-send-button">Chat</button>`;
const CARD = (login: string, follow = false) => `<div data-a-target="viewer-card"><h4><a href="/${login}">${login}</a></h4>${follow ? '<button data-a-target="follow-button">Follow</button>' : ''}</div>`;

let now = 1_767_254_400_000; // 2026/01/01
const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 25));
};
const with_ = (over: Record<string, unknown>): Settings => merge({ ...over });
function ctx(settings: Settings, extra: Partial<FeatureContext> = {}, site: Site = twitch, login = 'chan'): FeatureContext {
  return { doc: document, site, settings, index: new EmoteIndex([]), now: () => now, channel: () => ({ platform: site.platform, id: '1', login }), others: () => [], local: null, ...extra };
}

let running: Feature | null = null;
beforeEach(() => {
  freeBox(document);
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  delete document.documentElement.dataset.cyextvRole;
});
afterEach(() => {
  running?.stop?.();
  running = null;
  document.body.innerHTML = '';
});

// --- Settings ---------------------------------------------------------------------------------------

describe('settings', () => {
  it('start as deck has them, with lookups, badge sets, sounds and the bell off', () => {
    const s = DEFAULTS;
    expect(CARD_ITEMS.every((k) => s.card.show[k])).toBe(true);
    expect([s.card.ivr, s.card.roles, s.card.buttons.length]).toEqual([false, false, 0]);
    expect(Object.values(s.badgeSets)).toEqual([false, false, false, false, false]);
    expect(s.modPlus).toEqual({ roleButtons: true, commercial: true, adPresets: [30, 60, 90, 120, 150], offIn: [] });
    expect(s.box).toEqual({ cheerConfirm: 1000, counter: true, countdown: true, drafts: true, flags: true });
    expect(s.alerts).toEqual({ liveSound: false, liveScope: 'all', liveChannels: [], bell: false });
    // Nothing new is asked for at defaults.
    expect(allNeeds(DEFAULTS)).toEqual({ permissions: [], origins: ['https://recent-messages.zneix.eu/*'] });
  });

  it('take anything stored and fall back per field', () => {
    const c = mergeCard({ show: { paint: false, chips: 'no' }, ivr: true, buttons: [{ label: 'SO', command: '/shoutout {user}' }, { command: '/vip {user}' }, { label: 'x' }, 'junk', { label: 'a\nb', command: 'say\u0000 hi' }] });
    expect([c.show.paint, c.show.chips, c.ivr]).toEqual([false, true, true]);
    expect(c.buttons).toEqual([
      { label: 'SO', command: '/shoutout {user}' },
      { label: '/vip {user}', command: '/vip {user}' },
      { label: 'a b', command: 'say hi' },
    ]);
    expect(mergeModPlus({ adPresets: ['90', 45, 30, 30, '180s'], offIn: ['@Chan', 'bad name', 'x'] })).toMatchObject({ adPresets: [30, 90, 180], offIn: ['chan'] });
    expect(mergeModPlus({ adPresets: [7] }).adPresets).toEqual([30, 60, 90, 120, 150]);
    expect(mergeBox({ cheerConfirm: -5, counter: 'x' })).toMatchObject({ cheerConfirm: 0, counter: true });
    expect(mergeAlerts({ liveScope: 'odd', liveChannels: ['A_b', 'A_b'] })).toMatchObject({ liveScope: 'all', liveChannels: ['a_b'] });
    expect(wantsLive(mergeAlerts({ liveScope: 'listed', liveChannels: ['nora'] }), 'Nora')).toBe(true);
    expect(wantsLive(mergeAlerts({ liveScope: 'listed', liveChannels: ['nora'] }), 'zed')).toBe(false);
  });

  it('look nothing up that is switched off', () => {
    expect(ivrNeeds(DEFAULTS.card)).toEqual({ user: false, subage: false });
    const on = mergeCard({ ivr: true });
    expect(ivrNeeds(on)).toEqual({ user: true, subage: true });
    expect(ivrNeeds(mergeCard({ ivr: true, show: { sub: false, gifter: false, followAge: false } }))).toEqual({ user: true, subage: false });
  });

  it('have settings page items that point at real settings', () => {
    const items = [...USERCARD_SECTIONS, BADGE_SETS_SECTION, BOX_SECTION].flatMap((s) => s.items);
    for (const i of items) if ('key' in i) expect(getPath(DEFAULTS, i.key), i.key).not.toBeUndefined();
  });
});

// --- Permissions and the fetcher ---------------------------------------------------------------------

describe('permissions', () => {
  it('ask for each feature’s own hosts only', () => {
    expect(needsFor('card.ivr', with_({ card: { ivr: true } })).origins).toEqual(['https://api.ivr.fi/*']);
    expect(needsFor('card.roles', with_({ card: { roles: true } })).origins).toEqual(['https://roles.tv/*']);
    expect(needsFor('badgeSets.homies', with_({ badgeSets: { homies: true } })).origins).toEqual(['https://chatterinohomies.com/*', 'https://itzalex.github.io/*']);
    expect(needsFor('badgeSets.ffzap', with_({ badgeSets: { ffzap: true } })).origins).toEqual(['https://api.ffzap.com/*']);
    expect(needsFor('alerts.bell', with_({ alerts: { bell: true } })).permissions).toEqual(['notifications']);
    for (const k of ['card.ivr', 'card.roles', 'badgeSets.chatsen', 'badgeSets.dankchat', 'alerts.bell']) expect(needsPermission(k)).toBe(true);
  });

  it('let the background reach only the paths cyex deck reads', () => {
    expect(optionalOrigin('https://api.ivr.fi/v2/twitch/user?login=nora')).toBe('https://api.ivr.fi/*');
    expect(optionalOrigin('https://api.ivr.fi/v2/twitch/subage/nora/chan')).toBe('https://api.ivr.fi/*');
    expect(optionalOrigin('https://roles.tv/api/user/id/12')).toBe('https://roles.tv/*');
    expect(optionalOrigin('https://raw.githubusercontent.com/chatsen/resources/master/assets/data.json')).toBe('https://raw.githubusercontent.com/*');
    expect(optionalOrigin('https://itzalex.github.io/badges2')).toBe('https://itzalex.github.io/*');
    expect(allowed('https://api.ivr.fi/v2/twitch/emotes/x')).toBe(false);
    expect(allowed('https://raw.githubusercontent.com/someone/else/main/x.json')).toBe(false);
    expect(allowed('http://roles.tv/api/user/id/12')).toBe(false);
  });

  it('refuse those hosts until granted, without sending anything', async () => {
    const fetchImpl = vi.fn();
    const handle = createFetcher(fetchImpl as never, () => 0, 1000, async () => false);
    expect(await handle({ url: 'https://api.ivr.fi/v2/twitch/user?login=nora' })).toEqual({ ok: false, status: 0, error: 'no_permission' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

// --- User card data ---------------------------------------------------------------------------------

const IVR_USER = [
  {
    id: '77',
    login: 'nora',
    createdAt: '2019-05-01T10:00:00Z',
    followers: 12345,
    roles: { isAffiliate: false, isPartner: true, isStaff: null },
    verifiedBot: false,
    chatColor: '#FF69B4',
    badges: [{ setID: 'partner', title: 'Verified' }],
    lastBroadcast: { startedAt: '2025-12-29T10:00:00Z', title: 'cozy‮ stream' },
    stream: null,
  },
];
const SUBAGE = { statusHidden: false, followedAt: '2024-01-01T00:00:00Z', cumulative: { months: 14 }, meta: { type: 'gift', tier: '2', giftMeta: { gifter: { login: 'zed', displayName: 'Zed' } } } };

describe('user card data', () => {
  it('reads api.ivr.fi’s user, dropping odd fields', () => {
    const u = readIvrUser(IVR_USER)!;
    expect(u).toMatchObject({ id: '77', followers: 12345, partner: true, staff: false, affiliate: false, chatColor: '#ff69b4', badges: ['Verified'], live: false });
    expect(u.lastTitle).toBe('cozy  stream');
    expect(readIvrUser([])).toBeNull();
    expect(readIvrUser([{ id: '1 or 1', chatColor: 'red', followers: -3 }])).toMatchObject({ id: null, chatColor: null, followers: null });
  });

  it('reads the sub status: gifts, anonymous gifts, prime, hidden', () => {
    const s = readSubAge(SUBAGE)!;
    expect(s).toMatchObject({ months: 14, active: true, tier: '2', gift: true, gifter: 'Zed' });
    expect(subText(s, true)).toBe('Tier 2, 14 months, gift from Zed');
    expect(subText(s, false)).toBe('Tier 2, 14 months, a gift');
    expect(subText(readSubAge({ cumulative: { months: 3 }, meta: { type: 'gift', giftMeta: { gifter: null } } })!, true)).toBe('Tier 1, 3 months, gift from someone anonymous');
    expect(subText(readSubAge({ meta: { type: 'prime' } })!, true)).toBe('Prime');
    expect(subText(readSubAge({ cumulative: { months: 38 }, meta: null })!, true)).toBe('Not now, 38 months before');
    expect(subText(readSubAge({ statusHidden: true })!, true)).toBe('Hidden by them');
  });

  it('reads roles.tv’s counts and a page of channels', () => {
    expect(readRoleCounts({ data: { roles: { moderators: 3, vips: 1, founders: 0, artists: 'x' } } })).toEqual({ mod: 3, vip: 1, founder: 0, artist: 0 });
    const p = readRolePage({ total: 5, data: [{ login: 'Chan', displayName: 'Chan' }, { login: 'bad name' }, { login: 'old', active: false }] });
    expect(p).toEqual({ total: 5, channels: [{ login: 'chan', name: 'Chan', active: true }, { login: 'old', name: 'old', active: false }] });
  });

  it('finds a 7TV profile by Twitch id, and only puts digits in the address', async () => {
    const fetch = vi.fn(async () => ({ user: { id: '01FE3XY4KG000ABCDEF' } }));
    expect(await seventvProfile(fetch, '77')).toBe('https://7tv.app/users/01FE3XY4KG000ABCDEF');
    expect(fetch).toHaveBeenCalledWith('https://7tv.io/v3/users/twitch/77');
    expect(await seventvProfile(fetch, '../x')).toBeNull();
    expect(await seventvProfile(async () => null, '77')).toBeNull();
  });

  it('says how long ago, and colours as hex', () => {
    expect(ago(now - 3 * 31_536_000_000, now)).toBe('3 years');
    expect(ago(now - 60_000, now)).toBe('1 minute');
    expect(hexColor('rgb(255, 105, 180)')).toBe('#ff69b4');
    expect(hexColor('rgba(0, 0, 0, 0)')).toBeNull();
    expect(hexColor('transparent')).toBeNull();
  });
});

// --- The card on a page ---------------------------------------------------------------------------

describe('the user card', () => {
  const lists = (cmds: unknown = []): LocalLists => ({ commands: { list: () => readCommands(cmds) } }) as unknown as LocalLists;
  const fetchFor = (fail?: string) =>
    vi.fn(async (url: string) => {
      if (fail && url.includes(fail)) throw new Error('no_permission (0) for ' + url);
      if (url.includes('/v2/twitch/user')) return IVR_USER;
      if (url.includes('/subage/')) return SUBAGE;
      if (url.includes('roles.tv/api/user/id/')) return { data: { roles: { moderators: 2, vips: 0, founders: 1, artists: 0 } } };
      if (url.includes('roles.tv/api/stats/')) return { total: 2, data: [{ login: 'alpha', displayName: 'Alpha' }, { login: 'beta', displayName: 'Beta' }] };
      if (url.includes('7tv.io')) return { user: { id: '01FE3XY4KG000ABCDEF' } };
      return null;
    });

  it('reads id, colour, badges and paint from their latest line', () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    document.querySelector('.chat-author__display-name')!.setAttribute('data-cyextv-paint-name', 'Sunset (7TV)');
    expect(fromLine({ doc: document, site: twitch }, 'nora')).toEqual({ id: '701', color: '#ff69b4', badges: [{ src: 'https://static-cdn.jtvnw.net/badges/v1/sub/1', alt: 'Subscriber' }], paint: 'Sunset (7TV)' });
    expect(fromLine({ doc: document, site: twitch }, 'zed').id).toBeNull();
  });

  it('matches custom pictures to the right account and honors still mode', () => {
    const custom = { animated: true, sizes: [256,128].map(size => ({ size,
      static_url: `https://cdn.cyex.tv/avatars/${size}.webp`, animated_url: `https://cdn.cyex.tv/avatars/${size}-a.webp` })) };
    const raw = { users: [{ platform_user_id: '701', custom }] };
    expect(cyexPicture(raw, '701', true)).toBe('https://cdn.cyex.tv/avatars/128-a.webp');
    expect(cyexPicture(raw, '701', false)).toBe('https://cdn.cyex.tv/avatars/128.webp');
    expect(cyexPicture(raw, '700', true)).toBeNull();
    const host = { url: '//cdn.7tv.app/user/123/profile-picture/456', files: [{ name: '2x.webp', static_name: '2x_static.webp' }] };
    const user = { connections: [{ platform: 'TWITCH', id: '701' }] };
    const bridge = [{ type: 'cosmetic.create', body: { object: { kind: 'AVATAR', data: { host, user } } } }];
    expect(sevenCard(bridge,'701',false).picture).toContain('/2x_static.webp');
    expect(sevenCard(bridge,'702',true).picture).toBeNull();
  });

  it('reads account roles from the open Twitch profile and checks the login', async () => {
    const client = {query:vi.fn(async () => ({data:{user:{id:'77',login:'Nora',roles:{isAffiliate:true,isPartner:false},followers:{totalCount:55}}}}))};
    const result = await twitchProfile(client,'nora');
    expect(readIvrUser([result])).toMatchObject({affiliate:true,partner:false,followers:55});
    expect(await twitchProfile(client,'other')).toBeNull();
  });

  it('loads only equipped cosmetics when the bridge has no paint or badge', async () => {
    const paint_id = '123456789012', badge_id = 'abcdefabcdef';
    const fetch = vi.fn(async (url: string) => url.endsWith('/gql') ? {data:{cosmetics:{
      paints:[{id:'other',name:'Wrong',color:0},{id:paint_id,name:'Sky',color:12345}],
      badges:[{id:badge_id,name:'Star',host:{url:'//cdn.7tv.app/badge/' + badge_id,files:[{name:'1x.webp'}]}}]
    }}} : {id:'701',user:{style:{paint_id,badge_id}}});
    const look = await equipped(fetch, '701');
    expect(look?.paint?.name).toBe('Sky');
    expect(look?.badge?.title).toBe('Star');
    expect(fetch).toHaveBeenCalledWith('https://7tv.io/v3/gql', expect.objectContaining({body:expect.objectContaining({variables:{ids:[paint_id,badge_id]}})}));
    expect(await equipped(fetch, '702')).toBeUndefined();
    const empty = vi.fn(async () => ({user:{style:{}}}));
    await equipped(empty,'701');
    expect(empty).toHaveBeenCalledOnce();
  });

  it('adds header actions, one copy of earned badges, channel roles and paint, then restores the native card', async () => {
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + `<div class="viewer-card">
      <div class="viewer-card-header__banner"><div class="tw-avatar"><img alt="native"></div>
      <div class="viewer-card-header__display-name"><h4><a href="/nora">Nora</a></h4></div></div>
      <div class="viewer-card-drag-cancel"><div><div><div><button><div><img src="https://static-cdn.jtvnw.net/badges/v1/sub/4"></div></button></div></div></div></div>
      <details data-cyextv-usercard-notes><summary>Notes</summary></details></div>`;
    document.querySelector('.chat-line__message')!.setAttribute('data-cyextv-badges', 'moderator,vip');
    const profile = document.querySelector<HTMLAnchorElement>('.viewer-card-header__display-name a')!;
    Object.assign(profile,{__reactFiber$test:{memoizedProps:{user:{login:'nora',followers:{totalCount:132},createdAt:'2020-04-02T12:00:00Z'}}}});
    profile.addEventListener('cyextv-public-card',()=>publicCard(profile));
    running.start!(ctx(with_({}), { fetch: fetchFor(), nameFont: () => '"cyextv-name-1"', cardPaint: () => ({
      name: 'Sky', source: '7TV', css: { backgroundImage: 'linear-gradient(red, blue)', backgroundSize: 'cover', backgroundRepeat: '', filter: '' }
    }) }));
    await tick(5);
    const card = document.querySelector('.viewer-card')!;
    expect(card.querySelectorAll('img[src*="/badges/v1/"]')).toHaveLength(1);
    expect(card.querySelector('.cyextv-tools a[title="7TV profile"]')).not.toBeNull();
    expect(card.querySelector('.cyextv-card-painted')).not.toBeNull();
    expect(card.classList.contains('cyextv-log-paint')).toBe(true);
    expect([profile.dataset.cyextvFont, card.hasAttribute('data-cyextv-font-rows')]).toEqual(['name', true]);
    expect((card as HTMLElement).style.getPropertyValue('--cx-art')).toBe('linear-gradient(red, blue)');
    expect(card.querySelector('.cyextv-seven-logo')).not.toBeNull();
    expect(card.textContent).toContain('Followers132');
    expect(card.textContent).toContain('Created2020/04/02');
    const badge = card.querySelector<HTMLImageElement>('button img[src*="/badges/v1/"]')!;
    Object.assign(badge, {__reactFiber$test:{memoizedProps:{badge:{title:'Award',description:'Earned in June'}}}});
    badgeInfo(badge);
    badge.dispatchEvent(new MouseEvent('mouseover',{bubbles:true}));
    expect(document.querySelector('.cyextv-badge-tip')?.textContent).toContain('Earned in June');
    // Twitch's own tooltip is hidden meanwhile: one at a time.
    expect(document.documentElement.hasAttribute('data-cyextv-badge-tip')).toBe(true);
    expect(document.querySelector('.cyextv-badge-tip img')).toBeNull();
    const clicked = vi.fn();
    badge.parentElement!.addEventListener('click',clicked);
    badge.click();
    expect(clicked).not.toHaveBeenCalled();
    badge.dispatchEvent(new MouseEvent('mouseout',{bubbles:true}));
    expect(document.querySelector('.cyextv-badge-tip')).toBeNull();
    expect(document.documentElement.hasAttribute('data-cyextv-badge-tip')).toBe(false);
    card.insertAdjacentHTML('beforeend','<div class="viewer-card-drag-cancel"><img src="/badges/v1/a/4"><button>Back</button><p>Earned</p><a>Learn More</a></div>');
    await tick(2);
    expect(card.querySelector('.cyextv-badge-more')?.textContent).toBe('Learn More');
    expect(card.querySelectorAll('.cyextv-badge-more')).toHaveLength(1);
    expect(card.querySelector('.cyextv-cf-chips')).toBeNull();
    profile.dispatchEvent(new CustomEvent('cyextv-profile-answer',{detail:JSON.stringify({login:'nora',id:'701',roles:{isAffiliate:true}})}));
    await tick(2);
    expect(card.querySelector('.cyextv-cf-chips')?.textContent).toBe('Affiliate');
    expect(card.querySelector('h4 [title="Copy name"]')).not.toBeNull();
    expect(card.querySelector('.cyextv-paint-hint')?.textContent).toBe('Sky');
    card.querySelector<HTMLButtonElement>('[title="Nickname and notes"]')!.click();
    expect(card.querySelector('details')!.open).toBe(true);
    running.stop!();
    expect(card.querySelector('.cyextv-card-painted,.cyextv-tools,.cyextv-native-badges')).toBeNull();
    expect(profile.dataset.cyextvFont).toBeUndefined();
    expect(card.hasAttribute('data-cyextv-font-rows')).toBe(false);
    expect(card.querySelector('.tw-avatar img')).not.toBeNull();
  });

  it('cycles cyex.tv, 7TV and Twitch pictures without changing the native image', async () => {
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + `<div class="viewer-card">
      <div class="viewer-card-header__banner"><div class="tw-avatar"><img alt="native"></div>
      <div class="viewer-card-header__display-name"><h4><a href="/nora">Nora</a></h4></div></div></div>`;
    const create = vi.spyOn(document,'createElement');
    const host = { url: '//cdn.7tv.app/user/123/profile-picture/456', files: [{ name: '2x.webp' }] };
    const user = { connections: [{ platform: 'TWITCH', id: '701' }] };
    const fetch = async (url: string) => {
      if (url.includes('/avatars/users')) return { users: [{ platform_user_id: '701', custom: { static_url: 'https://cdn.cyex.tv/avatars/701.webp' } }] };
      if (url.includes('bridge/event-api')) return [{ type: 'cosmetic.create', body: { object: { kind: 'AVATAR', data: { host, user } } } }];
      return null;
    };
    try {
      running.start!(ctx(with_({}), { fetch }));
      await tick(4);
      const probes = create.mock.results.map(r => r.value).filter(el => el instanceof HTMLImageElement && el.classList.contains('cyextv-picture'));
      expect(probes).toHaveLength(2);
      for (const img of probes) img.dispatchEvent(new Event('load'));
      const toggle = document.querySelector<HTMLButtonElement>('.cyextv-pic-switch')!;
      const picture = () => document.querySelector<HTMLImageElement>('.cyextv-picture')?.src;
      expect(picture()).toContain('cdn.cyex.tv');
      toggle.click();
      expect(picture()).toContain('cdn.7tv.app');
      toggle.click();
      expect(picture()).toBeUndefined();
      expect(document.querySelector('img[alt="native"]')).not.toBeNull();
      toggle.click();
      expect(picture()).toContain('cdn.cyex.tv');
    } finally { create.mockRestore(); }
  });

  it('keeps a place for every detail on its way, and offers the lookup only once one is known to be missing', async () => {
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + `<div class="viewer-card"><div class="viewer-card-header__banner">
      <div class="viewer-card-header__display-name"><h4><a href="/nora">Nora</a></h4></div></div></div>`;
    const link = document.querySelector('.viewer-card-header__display-name a')!;
    const answer = (more: object) => link.dispatchEvent(new CustomEvent('cyextv-profile-answer', { detail: JSON.stringify({ login: 'nora', id: '701', roles: {}, ...more }) }));
    const open = vi.fn();
    running.start!(ctx(with_({}), { openUsercardSettings: open }));
    await tick(2);
    const root = document.querySelector('[data-cyextv-cardfacts]')!;
    const keys = () => [...root.querySelectorAll('.cyextv-cf-key')].map((k) => k.textContent);
    const all = ['User ID', 'Chat color', 'Created', 'Followers', 'Last live'];
    expect(keys()).toEqual(all);
    expect(root.textContent).toContain('Created…Followers…Last live…');
    expect(root.textContent).not.toContain('Enable account details');
    const parts = root.childElementCount;
    answer({ createdAt: '2020-04-02T12:00:00Z' });
    await tick(2);
    expect(keys()).toEqual(all);
    expect(root.childElementCount).toBe(parts);
    expect(root.textContent).toContain('Created2020/04/02');
    expect(root.textContent).toContain('Last liveNo recent stream found');
    // Followers is the one missing: the offer stands in its place.
    const offers = [...root.querySelectorAll('button')].filter((b) => b.textContent === 'Enable account details');
    expect(offers).toHaveLength(1);
    expect(offers[0]!.parentElement!.previousElementSibling!.textContent).toBe('Followers');
    offers[0]!.click();
    expect(open).toHaveBeenCalledWith('card.ivr');
  });

  it('shows what the page knows without asking anyone, when lookups are off', async () => {
    const fetch = fetchFor();
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    running.start!(ctx(with_({ card: { show: { seventvProfile: false } } }), { fetch }));
    document.body.insertAdjacentHTML('beforeend', CARD('nora'));
    await tick();
    const text = document.querySelector('[data-cyextv-cardfacts]')!.textContent!;
    expect(text).toContain('User ID701');
    expect(text).toContain('#ff69b4');
    expect(document.querySelector('[data-cyextv-cardfacts] .cyextv-cf-badges img')!.getAttribute('alt')).toBe('Subscriber');
    // Twitch's card has no follow button here: a way to their page instead.
    expect(document.querySelector<HTMLAnchorElement>('[data-cyextv-cardfacts] a')!.href).toBe('https://www.twitch.tv/nora');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('adds api.ivr.fi’s and roles.tv’s facts once switched on, and lists a role’s channels', async () => {
    const fetch = fetchFor();
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    running.start!(ctx(with_({ card: { ivr: true, roles: true } }), { fetch }));
    document.body.insertAdjacentHTML('beforeend', CARD('nora', true));
    await tick(5);
    const root = document.querySelector('[data-cyextv-cardfacts]')!;
    const text = root.textContent!;
    expect(text).toContain('Partner');
    expect(text).toContain('Followers12.345');
    expect(text).toContain('Created2019/05/01');
    expect(text).toContain('Last live');
    expect(root.querySelector('[title*="cozy"]')?.getAttribute('title')).toContain('2 days ago');
    expect(root.querySelector('[title*="followers on Twitch"]')).not.toBeNull();
    expect(text).toContain('SubTier 2, 14 months, gift from Zed');
    expect(text).toContain('Followssince 2024/01/01');
    expect(text).toContain('Mod in 2');
    expect(text).not.toContain('VIP in');
    expect(root.querySelector('a[href^="https://7tv.app/users/"]')).not.toBeNull();
    // Twitch's own follow button is there: no link of ours.
    expect(root.querySelector('a[href="https://www.twitch.tv/nora"]')).toBeNull();
    const urls = fetch.mock.calls.map((c) => c[0] as string);
    expect(urls).toContain('https://api.ivr.fi/v2/twitch/user?login=nora');
    expect(urls).toContain('https://api.ivr.fi/v2/twitch/subage/nora/chan');
    expect(urls).toContain('https://roles.tv/api/user/id/701');
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Mod in 2')!.click();
    await tick(3);
    expect(Array.from(document.querySelectorAll('.cyextv-cf-list a'), a => a.textContent)).toEqual(['Alpha', 'Beta']);
  });

  it('says when a host needs the browser’s OK, with a way to the settings', async () => {
    const send = vi.fn(async () => true);
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE('');
    running.start!(ctx(with_({ card: { ivr: true } }), { fetch: fetchFor('api.ivr.fi'), openUsercardSettings: send }));
    document.body.insertAdjacentHTML('beforeend', CARD('nora'));
    await tick(4);
    const note = document.querySelector('[data-cyextv-cardfacts] [role="status"]')!;
    expect(note.textContent).toContain('api.ivr.fi needs your OK in the browser.');
    note.querySelector('button')!.click();
    expect(send).toHaveBeenCalledOnce();
  });

  it('runs your buttons through your custom commands, from your message box', async () => {
    const sent: string[] = [];
    running = cardFacts({ lists: lists([{ name: 'so', body: '!so {1} in {channel}' }]), sender: () => (t) => (sent.push(t), true) });
    document.body.innerHTML = PAGE('');
    running.start!(ctx(with_({ card: { buttons: [{ label: 'SO', command: '/so {user}' }, { label: 'Hi', command: 'hello {user}' }] } })));
    document.body.insertAdjacentHTML('beforeend', CARD('nora'));
    await tick();
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-cyextv-cardfacts] .cyextv-cf-buttons button')) b.click();
    expect(sent).toEqual(['!so nora in chan', 'hello nora']);
    expect(buttonText({ label: 'x', command: '{user}' }, { user: '', channel: 'c', self: 'me' }, lists(), 'twitch')).toBeNull();
    // With custom commands switched off, one is only words.
    expect(buttonText({ label: 'SO', command: '/so {user}' }, { user: 'nora', channel: 'c', self: 'me' }, lists([{ name: 'so', body: '!so {1}' }]), 'twitch', false)).toBe('/so nora');
  });

  it('gives a card whose login is only guessed no buttons of yours and no nickname or notes', async () => {
    const stored = vi.fn(async () => {});
    const notesFeature = usercardNotes({ get: () => null, set: stored } as never);
    const settings = with_({ chat: { usercardNotes: true }, card: { buttons: [{ label: 'Out', command: '/ban {user}' }] } });
    running = cardFacts({ lists: lists() });
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const c = ctx(settings);
    running.start!(c);
    notesFeature.start!(c);
    const out = () => [...document.querySelectorAll('[data-cyextv-cardfacts] button')].filter((b) => b.textContent === 'Out');
    const section = () => document.querySelector('[data-cyextv-usercard-notes]');
    const tool = () => document.querySelector('.cyextv-tools [aria-label="Nickname and notes"]');
    // No name link: "nora" is only a name in what they wrote.
    document.body.insertAdjacentHTML('beforeend', '<div class="viewer-card"><div class="viewer-card-header__banner"><div class="viewer-card-header__display-name"><h4></h4></div></div><p>hey @nora look</p></div>');
    await tick();
    expect(out()).toHaveLength(0);
    expect(section()).toBeNull();
    expect(tool()).toBeNull();
    // Everything else stays.
    expect(document.querySelector('[data-cyextv-cardfacts]')!.textContent).toContain('User ID701');
    expect(document.querySelector('.cyextv-tools [aria-label="Recent messages"], .cyextv-tools [aria-label="Twitch profile"]')).not.toBeNull();

    // The card's own name link arrives, for the same login.
    const heading = document.querySelector('.viewer-card h4')!;
    heading.insertAdjacentHTML('afterbegin', '<a href="/nora">Nora</a>');
    await tick();
    expect(out()).toHaveLength(1);
    expect(tool()).not.toBeNull();
    expect(section()!.getAttribute('data-cyextv-usercard-notes')).toBe('twitch:nora');

    // And goes again: what was typed for the person it showed is saved, then all of it is gone.
    const nick = section()!.querySelector('input')!;
    nick.value = 'Nor';
    nick.dispatchEvent(new Event('input'));
    heading.querySelector('a')!.remove();
    await tick();
    expect(stored).toHaveBeenCalledWith('twitch', 'nora', expect.objectContaining({ nick: 'Nor' }));
    expect(stored).toHaveBeenCalledTimes(1);
    expect(section()).toBeNull();
    expect(out()).toHaveLength(0);
    expect(tool()).toBeNull();
    notesFeature.stop!();
  });

  it('takes the notes off a card that loses its name link, with nothing else redrawing it', async () => {
    const notesFeature = usercardNotes({ get: () => null, set: async () => {} } as never);
    document.body.innerHTML = PAGE('');
    notesFeature.start!(ctx(with_({ chat: { usercardNotes: true } })));
    document.body.insertAdjacentHTML('beforeend', '<div class="viewer-card"><h4><a href="/nora">Nora</a></h4><p>hey @nora</p></div>');
    await tick();
    expect(document.querySelector('[data-cyextv-usercard-notes]')).not.toBeNull();
    document.querySelector('.viewer-card h4 a')!.remove();
    await tick();
    expect(document.querySelector('[data-cyextv-usercard-notes]')).toBeNull();
    notesFeature.stop!();
  });

  it('runs your buttons only for the person the card’s own name link shows', async () => {
    const sent: string[] = [];
    running = cardFacts({ lists: lists(), sender: () => (t) => (sent.push(t), true) });
    document.body.innerHTML = PAGE('');
    running.start!(ctx(with_({ card: { buttons: [{ label: 'Out', command: '/ban {user}' }] } })));
    const press = () => [...document.querySelectorAll<HTMLButtonElement>('[data-cyextv-cardfacts] button')].find((b) => b.textContent === 'Out')!.click();
    // No name link: "lena" is a name in what they wrote.
    document.body.insertAdjacentHTML('beforeend', CARD('nora'));
    await tick();
    // The link goes and nothing is drawn again (an attribute only): the button still asks first.
    document.querySelector('[data-a-target="viewer-card"] a')!.removeAttribute('href');
    document.querySelector('[data-a-target="viewer-card"]')!.setAttribute('title', '');
    document.querySelector('[data-a-target="viewer-card"] a')!.textContent = '@nora';
    press();
    expect(sent).toEqual([]);
    expect(document.querySelector('#cyextv-not-sent')!.textContent).toBe('Not sent: Out');
    document.querySelector('[data-a-target="viewer-card"] a')!.setAttribute('href', '/zed');
    press();
    expect(sent).toEqual([]);
    document.querySelector('[data-a-target="viewer-card"] a')!.setAttribute('href', '/nora');
    press();
    expect(sent).toEqual(['/ban nora']);
  });

  it('runs on Kick and draws nothing without a card (Kick cards: tests/kick-card.test.ts)', () => {
    running = cardFacts();
    running.start!(ctx(DEFAULTS, {}, kick));
    expect(document.querySelector('[data-cyextv-cardfacts]')).toBeNull();
    // Its styles cost every new chat line, so they come and go with a card.
    expect(document.getElementById('cyextv-cardfacts')).toBeNull();
  });
});

// --- Extra badge sets --------------------------------------------------------------------------------

describe('extra badge sets', () => {
  it('FFZ:AP: a picture per supporter, staff named, tint only when coloured', () => {
    const m = readFfzap([{ id: 4867723 }, { id: '47965880', badge_color: '#ff0000', badge_is_colored: 1 }, { id: 'x' }, {}]);
    expect(m.get('4867723')![0]).toMatchObject({ provider: 'ffzap', title: 'FFZ:AP Helper', urls: ['https://api.ffzap.com/v1/user/badge/4867723/1', 'https://api.ffzap.com/v1/user/badge/4867723/2', 'https://api.ffzap.com/v1/user/badge/4867723/3'] });
    expect(m.get('4867723')![0]!.color).toBeUndefined();
    expect(m.get('47965880')![0]).toMatchObject({ title: 'FFZ:AP Supporter', color: '#ff0000' });
    expect(m.size).toBe(2);
  });

  it('Chatsen: the most important badge a person wears', () => {
    const m = readChatsen({
      badges: [
        { name: 'patreon_tier1', title: 'Patreon', image: 'https://raw.githubusercontent.com/chatsen/resources/master/assets/p1.png' },
        { name: 'developer', title: 'Developer', image: 'https://raw.githubusercontent.com/chatsen/resources/master/assets/dev.png' },
        { name: 'evil', title: 'x', image: 'javascript:alert(1)' },
      ],
      users: [{ id: '5', badges: [{ badgeName: 'patreon_tier1' }, { badgeName: 'developer' }] }, { id: '6', badges: [{ badgeName: 'evil' }] }],
    });
    expect(m.get('5')!.map((b) => b.title)).toEqual(['Developer']);
    expect(m.has('6')).toBe(false);
  });

  it('DankChat: types with their wearers, the hidden one left out', () => {
    const m = readDankchat([
      { type: 'DankChat Supporter', url: 'https://api.dank.chat/badges/supporter.png', users: ['62882992', ''] },
      { type: 'DankChat Top Supporter', url: 'https://api.dank.chat/badges/top.png', users: ['7'] },
      { type: 'No picture', url: '', users: ['8'] },
    ]);
    expect(m.get('62882992')![0]).toMatchObject({ provider: 'dankchat', id: 'dankchat-supporter', title: 'DankChat Supporter' });
    expect([m.has('7'), m.has('8'), m.has('')]).toEqual([false, false, false]);
  });

  it('Chatterino Homies: the team’s lists first, then people’s own; one failing list is skipped', async () => {
    const team = { badges: [{ tooltip: 'Homie', image1: 'https://cdn.chatterinohomies.com/badges/a.png', users: ['1', ''] }] };
    const made = { badges: [{ userId: '1', tooltip: 'My own', image1: 'https://cdn.chatterinohomies.com/badges/b.png', image2: 'http://not-https' }] };
    const m = readHomies(made, team, null);
    expect(m.get('1')!.map((b) => b.title)).toEqual(['Homie', 'My own']);
    expect(m.get('1')![1]!.urls).toEqual(['https://cdn.chatterinohomies.com/badges/b.png', 'https://cdn.chatterinohomies.com/badges/b.png', 'https://cdn.chatterinohomies.com/badges/b.png']);
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('chatterinohomies')) throw new Error('timeout');
      return url.endsWith('badges') ? team : null;
    });
    expect((await homiesBadges(fetch)).get('1')!.map((b) => b.title)).toEqual(['Homie']);
    await expect(homiesBadges(async () => Promise.reject(new Error('offline')))).rejects.toThrow();
  });

  it('only draws plain https pictures', () => {
    expect(badgePicture('dankchat', 'https://flxrs.com/a.png')).toBe('https://flxrs.com/a.png');
    for (const bad of ['http://flxrs.com/a.png', 'https://flxrs.com/a b.png', 'https://flxrs.com/"onerror', 'data:image/png;base64,x', 'https://flxrs.com:81/a.png', 'https://a@flxrs.com/a.png', 'https://flxrs.com.example.org/a.png']) expect(badgePicture('dankchat', bad), bad).toBe('');
    expect(badgePicture('chatsen', 'https://raw.githubusercontent.com/chatsen/../someone/a.png')).toBe('');
    expect(badgePicture('cyexdeck', 'https://notcyex.app/a.png')).toBe('');
  });

  it('leaves out badges whose picture is on another host', () => {
    const at = 'https://example.org/a.png';
    expect(readChatsen({ badges: [{ name: 'developer', image: at }], users: [{ id: '5', badges: [{ badgeName: 'developer' }] }] }).size).toBe(0);
    expect(readDankchat([{ type: 'Supporter', url: at, users: ['5'] }]).size).toBe(0);
    expect(readHomies({ badges: [{ userId: '1', tooltip: 'x', image1: at }] }, { badges: [{ tooltip: 'x', image1: at, users: ['2'] }] }, null).size).toBe(0);
  });
});

// --- More mod tools ---------------------------------------------------------------------------------

describe('more mod tools', () => {
  let sent: string[] = [];
  const timers = () => {
    let clock = 0;
    return { now: () => clock, set: (fn: () => void, ms: number) => ((clock += ms), fn(), null), clear: () => {} };
  };
  const startMod = (settings: Settings, deps: Parameters<typeof moderation>[0] = {}) => {
    running = moderation({ sender: () => (t) => (sent.push(t), true), timers: timers(), ...deps });
    running.start!(ctx(settings));
    return running;
  };
  const feed = (f: Feature) => {
    for (const m of twitch.messages(document)) f.message!(m, { sender: null, login: twitch.login(m), text: twitch.body(m)?.textContent ?? '', at: now } as MessageInfo);
  };
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(null)));
  beforeEach(() => {
    sent = [];
  });
  const asBroadcaster = (over: Record<string, unknown> = {}) => merge({ chat: { myNames: ['chan'] }, ...over });

  it('builds the role and ad break commands, Twitch only', () => {
    expect(command('twitch', { kind: 'mod', login: 'nora' })).toBe('/mod nora');
    expect(command('twitch', { kind: 'unvip', login: 'nora' })).toBe('/unvip nora');
    expect(command('twitch', { kind: 'vip', login: 'no ra' })).toBeNull();
    expect(command('twitch', { kind: 'commercial', seconds: 90 })).toBe('/commercial 90');
    expect(command('twitch', { kind: 'commercial', seconds: 45 })).toBeNull();
    expect(command('kick', { kind: 'mod', login: 'nora' })).toBeNull();
    expect([supports('kick', 'pin'), supports('twitch', 'pin'), supports('kick', 'commercial')]).toEqual([true, true, false]);
  });

  it.each([
    ['a badge list’s', readHomies({ badges: [{ userId: '701', tooltip: 'Moderator', image1: 'https://cdn.chatterinohomies.com/badges/a.png' }] }, null, null).get('701')![0]!],
    ['cyex deck’s, under a path like Twitch’s', { title: 'Broadcaster', urls: ['https://api.cyex.app/badges/v1/img/x/1x.png'] }],
  ])('keeps the mod bar and Twitch’s own buttons for someone whose badge only has a mod’s name: %s', async (_, badge) => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('otto', 'hi', 1)) + CARD('otto').replace('</h4>', '</h4><button aria-label="Ban otto"></button>');
    document.querySelector('.chat-line__username')!.insertAdjacentHTML('beforebegin', `<span class="cyextv-badges"><img alt="${badge.title}" src="${badge.urls[0]}"></span>`);
    const facts = cardFacts();
    facts.start!(ctx(merge({})));
    try {
      feed(startMod(merge({})));
      await tick(3);
      // On the card twice: in our row, and as another extension would put it there.
      expect(document.querySelector(`.cyextv-cf-badges img[alt="${badge.title}"]`)).not.toBeNull();
      document.querySelector('[data-a-target="viewer-card"]')!.insertAdjacentHTML('beforeend', `<img alt="${badge.title}" src="${badge.urls[0]}">`);
      await tick(3);
      expect(document.querySelector('[data-cyextv-modbar="otto"]')).not.toBeNull();
      expect(document.querySelector('.cyextv-protected-action')).toBeNull();
    } finally {
      facts.stop!();
    }
  });

  it('puts mod and VIP on the card for the broadcaster, not for a mod', async () => {
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + CARD('nora');
    startMod(asBroadcaster());
    await raf();
    const roles = [...document.querySelectorAll('[data-cyextv-modbar] button')].map((b) => b.textContent);
    expect(roles).toEqual(expect.arrayContaining(['Mod', 'Unmod', 'VIP', 'Un-VIP']));
    [...document.querySelectorAll<HTMLButtonElement>('[data-cyextv-modbar] button')].find((b) => b.textContent === 'VIP')!.click();
    expect(sent).toEqual(['/vip nora']);
    running!.stop!();
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + CARD('nora');
    document.documentElement.dataset.cyextvRole = 'mod';
    startMod(merge({}));
    await raf();
    expect([...document.querySelectorAll('[data-cyextv-modbar] button')].map((b) => b.textContent)).not.toContain('VIP');
  });

  it('offers ad breaks to the broadcaster in the mode menu', async () => {
    document.body.innerHTML = PAGE('');
    startMod(asBroadcaster({ modPlus: { adPresets: [30, 90] } }));
    document.querySelector<HTMLButtonElement>('.cyextv-modes-btn')!.click();
    const ads = [...document.querySelectorAll('.cyextv-mp button')].map((b) => b.textContent);
    expect(ads).toEqual(expect.arrayContaining(['30s', '1m 30s']));
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === '1m 30s')!.click();
    expect(sent).toEqual(['/commercial 90']);
  });

  it('pins from the line button through Twitch’s own menu', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    const pin = vi.fn(async () => true);
    const f = startMod(merge({ mod: { buttons: ['pin'] } }), { pin });
    feed(f);
    document.querySelector<HTMLButtonElement>('[data-cyextv-mod-act="pin"]')!.click();
    await Promise.resolve();
    expect(pin).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    expect(document.getElementById('cyextv-mod-toast')!.textContent).toBe('Pinned: nora’s message');
  });

  it('clicks Twitch’s Pin item, and clicks nothing when the menu isn’t there', async () => {
    document.body.innerHTML = `<div id="m"><button aria-label="More options"></button></div>`;
    const msg = document.getElementById('m')!;
    const picked = vi.fn();
    msg.querySelector('button')!.addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', '<div role="menu"><button role="menuitem">Reply</button><button role="menuitem">Pin</button></div>');
      document.querySelector<HTMLElement>('[role="menu"] button:last-child')!.addEventListener('click', picked);
    });
    const now0 = (fn: () => void) => fn();
    expect(await pinFromMenu(document, msg, now0)).toBe(true);
    expect(picked).toHaveBeenCalledTimes(1);
    document.body.innerHTML = '<div id="m"></div>';
    expect(await pinFromMenu(document, document.getElementById('m')!, now0)).toBe(false);
  });

  it('stays out of a channel switched off, and offers to turn back on', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1)) + CARD('nora');
    const save = vi.fn(async (change: (s: Settings) => Settings) => (change(merge({ modPlus: { offIn: ['chan'] } })).modPlus.offIn.length === 0));
    const f = startMod(merge({ modPlus: { offIn: ['chan'] } }), { save });
    feed(f);
    await raf();
    expect(document.querySelector('[data-cyextv-mod]')).toBeNull();
    expect(document.querySelector('[data-cyextv-modbar]')).toBeNull();
    document.querySelector<HTMLButtonElement>('.cyextv-modes-btn')!.click();
    const back = [...document.querySelectorAll<HTMLButtonElement>('.cyextv-mp button')].find((b) => b.textContent === 'Turn them on here')!;
    back.click();
    await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('bans from a name click only after you confirm', async () => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    running = nameClicks();
    running.start!(ctx(merge({ names: { click: { plain: 'ban' } } })));
    const name = document.querySelector<HTMLElement>('.chat-author__display-name')!;
    name.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    const ask = document.querySelector('.cyextv-ban-ask')!;
    expect(ask.textContent).toContain('Ban nora?');
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('');
    [...ask.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    expect(document.querySelector('.cyextv-ban-ask')).toBeNull();
    name.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-ban-ask button')].find((b) => b.textContent === 'Ban')!.click();
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('/ban nora');
  });

  it('bans nobody when you are in another channel by the time you confirm', () => {
    history.replaceState(null, '', '/chan');
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(line('nora', 'hi', 1));
    running = nameClicks();
    running.start!(ctx(merge({ names: { click: { plain: 'ban' } } })));
    document.querySelector<HTMLElement>('.chat-author__display-name')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    history.replaceState(null, '', '/other');
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-ban-ask button')].find((b) => b.textContent === 'Ban')!.click();
    expect(document.querySelector('.cyextv-ban-ask')).toBeNull();
    expect(document.querySelector('[data-a-target="chat-input"]')!.textContent).toBe('');
    history.replaceState(null, '', '/');
  });
});

// --- Message box ---------------------------------------------------------------------------------------

describe('message box helpers', () => {
  it('sums cheers, counts toward the limit, turns flags, reads Twitch’s notices', () => {
    expect(cheerBits('hi Cheer100 kappa50 cheer1x nope100')).toBe(150);
    // A channel's own cheers are its prefix, "Cheer" and the number; its name and a number are none.
    expect(cheerBits('bobrossCheer1000 NORA99CHEER5')).toBe(1005);
    expect(cheerBits('nora2024 was great, chan20')).toBe(0);
    expect(measure('a'.repeat(10))).toEqual({ used: 10, limit: 500 });
    expect(measure('/me 😀😀')).toEqual({ used: 2, limit: 491 });
    expect(measure('/ban x')).toBeNull();
    expect(flagShortcodes('go :flag_ch: :FLAG_de: :flag_xyz:')).toBe('go 🇨🇭 🇩🇪 :flag_xyz:');
    expect(readNotice('This room is now in slow mode. You may send messages every 30 seconds.')).toEqual({ slow: 30 });
    expect(readNotice('This room is no longer in slow mode.')).toEqual({ slow: 0 });
    expect(readNotice('You are timed out for 10 minutes.')).toEqual({ timeout: 600 });
    expect(readNotice('nora: hello')).toBeNull();
  });

  const enter = (target: Element) => {
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    return e;
  };
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), map: m } as unknown as Storage & { map: Map<string, string> };
  };

  it('asks before a big cheer goes out, and lets a small one through', () => {
    document.body.innerHTML = PAGE('');
    running = chatBox({ storage: store() });
    running.start!(ctx(DEFAULTS));
    const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
    box.textContent = 'gg Cheer500 Cheer500';
    const e = enter(box);
    expect(e.defaultPrevented).toBe(true);
    expect(document.querySelector('.cyextv-cheer-ask')!.textContent).toContain('This cheers 1.000 Bits.');
    const clicked = vi.fn();
    document.querySelector('[data-a-target="chat-send-button"]')!.addEventListener('click', clicked);
    [...document.querySelectorAll<HTMLButtonElement>('.cyextv-cheer-ask button')].find((b) => b.textContent === 'Send')!.click();
    expect(clicked).toHaveBeenCalledTimes(1);
    box.textContent = 'gg Cheer100';
    expect(enter(box).defaultPrevented).toBe(false);
  });

  it('asks before any cheer whose word is an emote’s name too, whatever the limit', () => {
    const emote = (name: string) => ({ provider: '7tv' as const, id: name, name, zeroWidth: false, animated: false, images: [{ scale: 1 as const, url: 'https://cdn.7tv.app/emote/1/1x.webp', width: 28, height: 28 }] });
    const index = new EmoteIndex([]);
    index.setSets([{ provider: '7tv', scope: 'channel', emotes: ['chanCheer20', 'Cheer5', 'gg100', 'chan20'].map(emote) }]);
    // Neither drawn nor offered, and still known here: another extension's menu can put it in the box.
    expect([index.find('Cheer5'), index.all().map((e) => e.name)]).toEqual([undefined, ['gg100', 'chan20']]);
    for (const cheerConfirm of [1000, 0]) {
      document.body.innerHTML = PAGE('');
      running = chatBox({ storage: store() });
      running.start!(ctx(with_({ box: { cheerConfirm } }), { index }));
      const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
      const asked = (text: string) => {
        document.querySelector('.cyextv-cheer-ask')?.remove();
        box.textContent = text;
        const held = enter(box).defaultPrevented;
        expect(!!document.querySelector('.cyextv-cheer-ask')).toBe(held);
        return held;
      };
      expect(['hi chanCheer20', 'Cheer5', 'Cheer50 chanCheer20'].map(asked)).toEqual([true, true, true]);
      expect(document.querySelector('.cyextv-cheer-ask')!.textContent).toContain('“chanCheer20” is an emote’s name, but Twitch can read it as a cheer. This cheers 70 Bits.');
      // A cheer that is no emote, and an emote that is no cheer.
      expect(['Cheer50', 'gg100 hi', 'chan20'].map(asked)).toEqual([false, false, false]);
      running.stop!();
    }
    running = null;
  });

  it('turns flag shortcodes into flags as the message goes', () => {
    document.body.innerHTML = PAGE('');
    running = chatBox({ storage: store() });
    running.start!(ctx(DEFAULTS));
    const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
    box.textContent = 'hello :flag_ch:';
    enter(box);
    expect(box.textContent).toBe('hello 🇨🇭');
  });

  it('keeps a draft per channel and puts it back', () => {
    document.body.innerHTML = PAGE('');
    const s = store();
    let channel = 'chan';
    running = chatBox({ storage: s });
    vi.useFakeTimers();
    try {
      running.start!({ ...ctx(DEFAULTS), channel: () => ({ platform: 'twitch', id: '1', login: channel }) });
      const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
      box.textContent = 'half a thought';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      expect(s.map.get('cyextv-draft:chan')).toBe('half a thought');
      channel = 'other';
      box.textContent = '';
      vi.advanceTimersByTime(1000);
      expect(box.textContent).toBe('');
      channel = 'chan';
      vi.advanceTimersByTime(1000);
      expect(box.textContent).toBe('half a thought');
    } finally {
      vi.useRealTimers();
    }
  });

  it('forgets a draft that was cleared or sent without an input event, and never takes the focus', () => {
    document.body.innerHTML = PAGE('');
    const s = store();
    s.map.set('cyextv-draft:chan', 'half a thought');
    running = chatBox({ storage: s });
    vi.useFakeTimers();
    try {
      const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
      const parent = box.parentElement!;
      box.remove();
      running.start!({ ...ctx(DEFAULTS), channel: () => ({ platform: 'twitch', id: '1', login: 'chan' }) });
      // The box appears after the channel is known.
      parent.append(box);
      vi.advanceTimersByTime(1000);
      expect(box.textContent).toBe('half a thought');
      expect(document.activeElement).not.toBe(box);
      vi.advanceTimersByTime(3000);
      expect(s.map.get('cyextv-draft:chan')).toBe('half a thought');
      box.textContent = '';
      vi.advanceTimersByTime(1000);
      expect(s.map.has('cyextv-draft:chan')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts characters near the limit, and counts down slow mode after you send', () => {
    document.body.innerHTML = PAGE('');
    running = chatBox({ storage: store(), later: (fn) => fn() });
    running.start!(ctx(DEFAULTS));
    const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
    box.textContent = 'a'.repeat(450);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.querySelector('.cyextv-boxinfo')!.textContent).toBe('450/500');
    box.textContent = 'a'.repeat(501);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.querySelector('.cyextv-boxinfo')!.hasAttribute('data-over')).toBe(true);
  });

  it('starts the countdown from Twitch’s slow mode notice', async () => {
    document.body.innerHTML = PAGE('');
    running = chatBox({ storage: store(), later: (fn) => fn() });
    running.start!(ctx(DEFAULTS));
    const notice = document.createElement('div');
    notice.className = 'chat-line__status';
    notice.textContent = 'This room is now in slow mode. You may send messages every 30 seconds.';
    document.querySelector('[data-test-selector="chat-scrollable-area__message-container"]')!.append(notice);
    await Promise.resolve();
    const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
    box.textContent = 'hi';
    enter(box);
    expect(document.querySelector('.cyextv-boxinfo')!.textContent).toBe('Slow mode: 30s');
    // Enter again while it runs: Twitch turns that message down, so the wait doesn't start over.
    const at = now;
    try {
      now += 20_000;
      box.textContent = 'hi again';
      enter(box);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      expect(document.querySelector('.cyextv-boxinfo')!.textContent).toBe('Slow mode: 10s');
    } finally {
      now = at;
    }
  });
});

// --- Live alerts and the bell -------------------------------------------------------------------------

describe('live alerts and the bell', () => {
  const live = (logins: string[]) => ({ ...twitch, followedLive: () => logins.map((login) => ({ login, game: '' })) });

  it('tell only about listed channels when asked to', () => {
    vi.useFakeTimers();
    try {
      let on = ['nora'];
      const site = { ...twitch, followedLive: () => on.map((login) => ({ login, game: '' })) };
      const send = vi.fn(async () => true);
      running = liveAlerts();
      running.start!({ ...ctx(merge({ notify: { live: true }, alerts: { liveScope: 'listed', liveChannels: ['zed'] } }), { send }), site });
      on = ['nora', 'zed', 'amy'];
      vi.advanceTimersByTime(30_000);
      expect(send.mock.calls.map((c) => (c as unknown as [{ request: { channel: string } }])[0].request.channel)).toEqual(['zed']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('plays the sound alone without sending a notification', () => {
    const send = vi.fn(async () => true);
    running = liveAlerts();
    expect(running.enabled(merge({ alerts: { liveSound: true } }))).toBe(true);
    running.start!({ ...ctx(merge({ alerts: { liveSound: true } }), { send }), site: live(['nora']) });
    expect(send).not.toHaveBeenCalled();
  });

  it('notifies when the bell’s count grows, not on the first look', () => {
    expect([bellRise(null, 3), bellRise(3, 3), bellRise(3, 5), bellRise(5, 1)]).toEqual([0, 0, 2, 0]);
    vi.useFakeTimers();
    try {
      let n = 2;
      const send = vi.fn(async () => true);
      running = bellAlerts();
      running.start!({ ...ctx(merge({ alerts: { bell: true } }), { send }), site: { ...twitch, bellCount: () => n } });
      expect(send).not.toHaveBeenCalled();
      n = 4;
      vi.advanceTimersByTime(30_000);
      expect(send).toHaveBeenCalledWith({ type: 'notify', request: { kind: 'bell', count: 4 } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads the bell count from Twitch’s top bar', () => {
    document.body.innerHTML = '<nav data-a-target="top-nav-container"><button aria-label="Open Notifications (3 unread)"></button></nav>';
    expect(twitch.bellCount!(document)).toBe(3);
    document.body.innerHTML = '<nav><button aria-label="Notifications"><span class="tw-pill">12</span></button></nav>';
    expect(twitch.bellCount!(document)).toBe(12);
    document.body.innerHTML = '';
    expect(twitch.bellCount!(document)).toBeNull();
  });

  it('shows the bell’s pop-up once across tabs', async () => {
    expect(readNotifyRequest({ kind: 'bell', count: 0 })).toBeNull();
    expect(readNotifyRequest({ kind: 'bell', count: 2.5 })).toBeNull();
    const create = vi.fn(async () => '');
    const api = { notifications: { create, clear: vi.fn(async () => true), onClicked: { addListener: vi.fn() } }, permissions: { contains: async () => true }, runtime: { getURL: (p: string) => `ext://${p}` }, tabs: {} } as unknown as ExtApi;
    const n = createNotifier({ api: () => api, now: () => 1000 });
    expect(await n.show({ kind: 'bell', count: 3 }, {} as ExtMessageSender)).toBe(true);
    expect(await n.show({ kind: 'bell', count: 3 }, {} as ExtMessageSender)).toBe(false);
    expect((create.mock.calls[0] as unknown as [string, { title: string }])[1].title).toBe('3 new on Twitch');
  });
});

it('keeps the sent messages over a settings change, each once', () => {
  document.body.innerHTML = '<textarea data-a-target="chat-input"></textarea>';
  const box = document.querySelector('textarea')!;
  let time = 100;
  const c = { ...ctx(DEFAULTS, {}, { ...twitch, self: () => 'nora' }), now: () => time };
  const say = (text: string, at: number) => running!.message!(document.createElement('div'), { login: 'nora', sender: '1', text, at });
  running = chatBox({ storage: null });
  running.start!(c);
  say('one', 12);
  say('two', 13);
  time = 200;
  running.stop!();
  running = chatBox({ storage: null });
  running.start!(c);
  // The new start goes over the line still on screen; 'one' has scrolled away.
  say('two', 13);
  say('three', 210);
  const up = () => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    return box.value;
  };
  expect([up(), up(), up()]).toEqual(['three', 'two', 'one']);
});

it('cycles through confirmed own messages and restores a draft without sending', () => {
  document.body.innerHTML = '<textarea data-a-target="chat-input">draft</textarea>';
  const box = document.querySelector('textarea')!;
  running = chatBox({ storage: null });
  running.start!(ctx(DEFAULTS, {}, { ...twitch, self: () => 'nora' }));
  for (const text of ['one','two','/ban skip']) running.message!(document.createElement('div'), {login:'nora',sender:'1',text,at:12});
  const step = (key: string) => {
    box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return box.value;
  };
  expect(step('ArrowUp')).toBe('two');
  expect(step('ArrowUp')).toBe('one');
  expect(step('ArrowDown')).toBe('two');
  expect(step('ArrowDown')).toBe('draft');
});

describe('a command that never went out says so', () => {
  const box = () => document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
  const note = () => document.querySelector('#cyextv-not-sent')?.textContent ?? '';
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  const LINE = '<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="nora"><span class="chat-line__username-container"><span class="chat-line__username"><span class="chat-author__display-name" data-a-user="nora">nora</span></span></span><span data-a-target="chat-line-message-body">hi</span></div>';
  const openNames = (action: string) => {
    document.documentElement.dataset.cyextvRole = 'mod';
    document.body.innerHTML = PAGE(LINE);
    running = nameClicks();
    running.start!(ctx(merge({ names: { click: { plain: action } } } as never)));
    click(document.querySelector('.chat-author__display-name')!);
  };
  const ban = () => click([...document.querySelectorAll('.cyextv-ban-ask button')].find((b) => b.textContent === 'Ban')!);

  it('from a click on a name', async () => {
    openNames('timeout');
    expect(note()).toBe('');
    box().textContent += ' and more';
    await tick(2);
    expect(note()).toMatch(/^Not sent: Time out .+: nora$/);
  });
  it('from a ban asked in another channel, or without a message box', () => {
    openNames('ban');
    history.replaceState(null, '', '/other');
    ban();
    history.replaceState(null, '', '/');
    expect(note()).toBe('Not sent: Ban: nora');
    openNames('ban');
    box().remove();
    ban();
    expect(note()).toBe('Not sent: Ban: nora');
  });
  it('from a button on the user card, and says nothing when it went', async () => {
    document.body.innerHTML = PAGE('');
    running = cardFacts();
    running.start!(ctx(with_({ card: { buttons: [{ label: 'Hi', command: 'hello {user}' }] } })));
    document.body.insertAdjacentHTML('beforeend', CARD('nora'));
    await tick(3);
    const hi = [...document.querySelectorAll('[data-cyextv-cardfacts] button')].find((b) => b.textContent === 'Hi')!;
    click(hi);
    await tick(3);
    expect(note()).toBe('');
    box().textContent = '';
    // The first one is done with the box by then.
    await vi.waitFor(() => expect(commandInBox(document)).toBe(false));
    click(hi);
    box().textContent += '!';
    await tick(2);
    expect(note()).toBe('Not sent: Hi');
  });
});
