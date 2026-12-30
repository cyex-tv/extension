// @vitest-environment jsdom
// Kick's user card (`#user-identity`): our header layer, facts from Kick's own endpoint, the
// session messages with Kick's line badges, the narrow card watch and the drag. Fixtures follow
// the markup captured live on 2026/12/22.
import { type Mock, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { badgeHover } from '../src/features/people/badge-hover';
import { cardDrag } from '../src/features/people/card-drag';
import { kickUser, readKickUser } from '../src/features/people/card-data';
import { COPIED_MS, cardFacts, copied } from '../src/features/people/card-facts';
import { watchBodyCard, watchCard } from '../src/features/people/card-watch';
import { KICK_CSS, kickLineBadges, kickParts, kickShape, kickSlug, markKick, nativeCells, unmarkKick } from '../src/features/people/kick-card';
import { usercardNotes } from '../src/features/people/notes-card';
import { MessageLog, usercardMessages } from '../src/features/people/usercard';
import type { Feature, FeatureContext } from '../src/features/types';
import { DEFAULTS, type Settings, merge } from '../src/settings';
import type { Site } from '../src/sites/index';
import { kick } from '../src/sites/kick';

const NOW = Date.UTC(2026, 11, 22, 12);
const SVG = '<svg width="16" height="16" viewBox="0 0 16 16"><path d="M1 1h14v14H1z" fill="#00c7ff"></path></svg>';
const SUB = 'https://ext.cdn.kick.com/chat/badges/sub/1.png?width=72,format=webp,quality=50';
const SEVEN = 'https://cdn.7tv.app/badge/01ABCDEFGH/1x.webp';

const row = (login: string, text: string, n: number, badges = true) => `
<div data-index="${n}" class="absolute inset-x-0 top-0" style="transform: translateY(${n * 30}px);" data-cyextv-uid="4242">
 <div class="next:px-1.5 group/message relative px-2 lg:px-3"><div class="rounded-lg px-2 break-words">
  <div class="inline-flex max-w-full flex-nowrap items-baseline">
   <span class="text-neutral pr-1 font-semibold whitespace-nowrap">11:11 PM</span>
   <div class="inline-flex min-w-0 flex-nowrap items-baseline rounded cursor-pointer">
    ${badges ? `<span class="cyextv-badges"><img alt="7TV Subscriber" src="${SEVEN}"></span>
    <div class="flex items-center gap-1 self-center pr-1">
     <div class="inline-flex shrink-0 items-center justify-center"><div class="flex items-center justify-center" data-state="closed">${SVG}</div></div>
     <div class="inline-flex shrink-0 items-center"><div data-state="closed"><img width="72" alt="Subscriber" src="${SUB}"></div></div>
    </div>` : ''}
    <button class="inline font-bold truncate" title="${login}" data-prevent-expand="true" style="color: rgb(49, 214, 194);">${login}</button>
   </div>
   <span class="inline-flex font-bold" aria-hidden="true">:&nbsp;</span>
  </div>
  <span class="leading-[1.55] font-normal">${text}</span>
 </div></div>
</div>`;

const CHAT = (rows: string) => `<div id="channel-chatroom"><div data-chat-entries="true"><div id="chatroom-messages" data-testid="chatroom-messages" class="relative h-full w-full overflow-y-auto contain-strict"><div>${rows}</div></div></div></div>`;

const CARD = (login = 'Viewer_1', slug = 'viewer-1', cells = [['Joined', 'Apr 18, 2023'], ['Followed', 'Jan 2, 2025']]) => `
<div id="user-identity" class="fixed z-dialog w-[min(var(--card-width),100vw)]" style="right: clamp(0px, var(--chat-width), 100vw);">
 <div class="flex cursor-auto flex-col gap-2">
  <div class="flex w-full flex-col gap-4 rounded bg-surface-bg-default px-2">
   <div class="relative aspect-[304/107] rounded-lg">
    <img alt="" src="/img/default-channel-banners/1.jpg">
    <div class="absolute top-2 left-2"><span>x0</span></div>
    <button aria-label="Close" class="absolute top-2 right-2">x</button>
   </div>
   <div class="-mt-12 flex flex-col items-center">
    <div class="size-16.5 rounded-full overflow-hidden"><img alt="${login}" src="https://files.kick.com/images/user/4242/profile_image/conversion/a.webp"></div>
    <div class="flex items-center"><a href="https://kick.com/${slug}" title="${login}" class="text-xl font-semibold">${login}</a></div>
   </div>
   <div class="flex items-center flex-wrap justify-center gap-2">
    <div data-testid="identity-badge-sub_gifter">${SVG}</div>
    <div data-testid="identity-badge-subscriber"><img alt="Subscriber" src="${SUB}"></div>
   </div>
   <div class="grid auto-cols-fr grid-flow-col">
    ${cells.map(([k, v]) => `<div class="flex flex-col items-center"><span class="text-sm font-semibold">${k}</span><span class="text-xs text-surface-fg-subtle">${v}</span></div>`).join('')}
   </div>
   <div class="flex justify-between"><button aria-label="Follow">Follow</button><button aria-label="Mute">Mute</button></div>
  </div>
 </div>
</div>`;

const ANSWER = {
  id: 4242,
  username: 'Viewer_1',
  slug: 'viewer-1',
  profile_pic: 'https://files.kick.com/images/user/4242/profile_image/conversion/a.webp',
  created_at: '2023-04-18T10:00:00.000000Z',
  following_since: '2025-01-02T10:00:00.000000Z',
  subscribed_for: 14,
  is_moderator: true,
  is_channel_owner: false,
  is_staff: false,
  banned: null,
  badges: [
    { type: 'moderator', text: 'Moderator', active: true },
    { type: 'sub_gifter', text: 'Sub Gifter', count: 50, active: true },
    { type: 'subscriber', text: 'Subscriber', count: 14, active: true },
  ],
  badges_v2: [{ badge_type: 'subscriber', name: 'Subscriber', image_url: SUB, selected: true, sort_order: 1, metadata: { level: 14 } }],
};

// The Site contract agreed for this run (WP1 implements it in src/sites/kick.ts).
const site: Site = {
  ...kick,
  userCardSelector: '#user-identity',
  userCard(doc) {
    const card = doc.querySelector('#user-identity');
    const login = card?.querySelector('a[title]')?.getAttribute('title')?.toLowerCase();
    return card && login ? { card, login } : null;
  },
};

const respond = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;
const tick = async (n = 3) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 20));
};
function ctx(settings: Settings = DEFAULTS, extra: Partial<FeatureContext> = {}): FeatureContext {
  return { doc: document, site, settings, index: new EmoteIndex([]), now: () => NOW, channel: () => ({ platform: 'kick', id: '99', login: 'chan' }), others: () => [], local: null, ...extra };
}

let running: Feature[] = [];
beforeEach(() => {
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  delete document.documentElement.dataset.cyextvCorners;
});
afterEach(() => {
  for (const f of running) f.stop?.();
  running = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('Kick card look', () => {
  it('moves the tools clear of Kick’s Close wherever it sits, and only then', () => {
    const rule = /([^\n]*)\{right:48px\}/.exec(KICK_CSS)![1]!;
    const card = (inBanner: boolean) =>
      `<div data-cyextv-kc="card">${inBanner ? '' : '<button aria-label="Close"></button>'}<div data-cyextv-kc="banner">${inBanner ? '<button aria-label="Close"></button>' : ''}<div class="cyextv-tools"><button aria-label="Close"></button></div></div></div>`;
    for (const inBanner of [true, false]) {
      document.body.innerHTML = card(inBanner);
      expect(document.querySelector('.cyextv-tools')!.matches(rule)).toBe(true);
    }
    // Our own tools' close doesn't count.
    document.body.innerHTML = card(true).replace('<button aria-label="Close"></button><div class', '<div class');
    expect(document.querySelector('.cyextv-tools')!.matches(rule)).toBe(false);
  });
});

describe("Kick's endpoint", () => {
  it('reads the card answer and drops odd fields', () => {
    const u = readKickUser(ANSWER)!;
    expect(u).toMatchObject({ id: '4242', slug: 'viewer-1', subMonths: 14, moderator: true, owner: false, banned: false });
    expect(u.createdAt).toBe(Date.parse('2023-04-18T10:00:00Z'));
    expect(u.badges.map((b) => b.type)).toEqual(['moderator', 'sub_gifter', 'subscriber']);
    expect(u.badges[1]!.count).toBe(50);
    expect(u.art).toEqual([{ name: 'Subscriber', src: SUB }]);
    const odd = readKickUser({ id: '12a', slug: '../x', subscribed_for: -3, banned: {}, badges: [{ type: 'Bad Type!' }, { type: 'vip', active: false }], badges_v2: [{ name: 'x', image_url: 'javascript:alert(1)' }] })!;
    expect(odd).toMatchObject({ id: null, slug: null, subMonths: 0, banned: true, badges: [], art: [] });
    expect(readKickUser([ANSWER])).toBeNull();
  });

  it('asks once, same origin, with the viewer cookies; 404 is nobody, other errors throw', async () => {
    const fetch = vi.fn(async () => respond(ANSWER));
    expect((await kickUser(fetch, 'Chan', 'viewer-1'))?.id).toBe('4242');
    expect(fetch).toHaveBeenCalledWith('/api/v2/channels/chan/users/viewer-1', expect.objectContaining({ credentials: 'include' }));
    expect(await kickUser(async () => respond(null, 404), 'chan', 'x1')).toBeNull();
    await expect(kickUser(async () => respond(null, 500), 'chan', 'x1')).rejects.toThrow();
    expect(await kickUser(fetch, 'chan', '../admin')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('Kick card parts', () => {
  it("finds Kick's banner, avatar, name, badges, grid and actions", () => {
    document.body.innerHTML = CARD();
    const p = kickParts(document.querySelector('#user-identity')!);
    expect(p.panel.className).toContain('bg-surface-bg-default');
    expect(p.banner?.className).toContain('aspect-[304/107]');
    expect(p.avatar?.className).toContain('rounded-full');
    expect(p.name?.title).toBe('Viewer_1');
    expect(p.badges?.querySelector('[data-testid^="identity-badge-"]')).not.toBeNull();
    expect([...nativeCells(p.grid).keys()]).toEqual(['joined', 'followed']);
    expect(p.actions?.querySelectorAll('button')).toHaveLength(2);
    expect(kickSlug(p)).toBe('viewer-1');
  });

  it('leaves the card its height: Kick itself moves it up until its end is in the window', () => {
    document.body.innerHTML = CARD();
    const p = kickParts(document.querySelector('#user-identity')!);
    // Kick's top follows from the height: a limit taken from it made the card shrink step by step.
    p.card.getBoundingClientRect = () => ({ top: innerHeight - 355 }) as DOMRect;
    const before = p.card.style.cssText;
    markKick(p, {} as never, NOW);
    expect(p.card.style.cssText).toBe(before);
    // The card itself: the panel would cut off Kick's header, which reaches past it.
    expect(KICK_CSS).toContain('[data-cyextv-kc="card"]:not([data-vaul-drawer]){max-height:min(82dvh,760px);overflow-y:auto');
    expect(KICK_CSS).not.toMatch(/"panel"\]\{[^}]*overflow/);
  });

  it('falls back when the classes change', () => {
    document.body.innerHTML = CARD().replace('aspect-[304/107] ', '').replace('grid auto-cols-fr grid-flow-col', 'cells').replace('size-16.5 ', '');
    const p = kickParts(document.querySelector('#user-identity')!);
    expect(p.banner?.querySelector('button[aria-label="Close"]')).not.toBeNull();
    expect(p.avatar?.querySelector('img')?.alt).toBe('Viewer_1');
    expect([...nativeCells(p.grid).keys()]).toEqual(['joined', 'followed']);
  });
});

describe('Kick card header and facts', () => {
  type KickMock = Mock<(url: string, init?: RequestInit) => Promise<Response>>;
  async function open(extra: Partial<FeatureContext> = {}, fetch: KickMock = vi.fn(async (_url: string) => respond(ANSWER)), settings = DEFAULTS, card = CARD()) {
    document.body.innerHTML = CHAT(row('Viewer_1', 'hi', 0)) + card;
    const f = cardFacts({ kickFetch: fetch });
    running.push(f);
    const kept = {
      banner: document.querySelector('[class*="aspect-"] > img'),
      avatar: document.querySelector('.rounded-full > img'),
      name: document.querySelector('#user-identity a[title]'),
      follow: document.querySelector('button[aria-label="Follow"]'),
      mute: document.querySelector('button[aria-label="Mute"]'),
    };
    f.start!(ctx(settings, extra));
    await tick(4);
    return { card: document.querySelector<HTMLElement>('#user-identity')!, fetch, kept };
  }

  it('adds the toolbar, copy, roles, paint and our badges, keeping every native part', async () => {
    const copied: string[] = [];
    Object.assign(navigator, { clipboard: { writeText: async (t: string) => void copied.push(t) } });
    const { card, kept } = await open({
      cardPaint: (id) => (id === '4242' ? { name: 'Sunset', source: '7TV', css: { backgroundImage: 'linear-gradient(red, blue)', backgroundSize: 'cover', backgroundRepeat: '', filter: '' } } : null),
    });
    const tools = card.querySelector('[data-cyextv-kc="banner"] > .cyextv-tools')!;
    expect(tools).not.toBeNull();
    expect(tools.querySelector<HTMLAnchorElement>('a[aria-label="Kick profile"]')!.href).toBe('https://kick.com/viewer-1');
    // The name line: Kick's link and our copy button, centred together.
    const line = card.querySelector('[data-cyextv-kc="nameline"]')!;
    expect(line.querySelector('a[title]')!.nextElementSibling?.classList.contains('cyextv-name-copy')).toBe(true);
    line.querySelector<HTMLButtonElement>('.cyextv-name-copy')!.click();
    await tick(1);
    expect(copied).toEqual(['viewer_1']);
    // Roles from Kick's answer go under the name with the paint swatch.
    const identity = line.nextElementSibling!;
    expect(identity.classList.contains('cyextv-identity')).toBe(true);
    expect([...identity.querySelectorAll('.cyextv-cf-chip')].map((c) => c.textContent)).toEqual(['Mod']);
    expect(identity.querySelector('.cyextv-paint-hint')?.textContent).toBe('Sunset');
    expect(card.querySelector('a.cyextv-card-painted')).toBe(kept.name);
    expect(card.style.getPropertyValue('--cx-art')).toBe('linear-gradient(red, blue)');
    // Our provider badge joins Kick's row; Kick's own sub badge isn't drawn twice.
    const badges = card.querySelector('[data-cyextv-kc="badges"]')!;
    expect(badges.querySelectorAll(`img[src="${SEVEN}"]`)).toHaveLength(1);
    expect(card.querySelectorAll(`img[src="${SUB}"]`)).toHaveLength(1);
    for (const node of Object.values(kept)) expect(node!.isConnected).toBe(true);
  });

  it('keeps the copy button beside the name where Kick stacks name and badges in one block', () => {
    document.body.innerHTML = '<div id="user-identity"><div id="stack" style="display:flex;flex-direction:column;align-items:center"><a href="https://kick.com/viewer1" title="viewer1">viewer1</a><div id="badges"></div></div></div>';
    const card = document.querySelector<HTMLElement>('#user-identity')!;
    const copy = document.createElement('button');
    const identity = document.createElement('div');
    const shape = kickShape(card, kickParts(card));
    shape.place(copy, identity);
    shape.place(copy, identity);
    const stack = document.querySelector('#stack')!;
    expect(stack.getAttribute('data-cyextv-kc')).toBe('namestack');
    expect([...stack.children].map((e) => (e === copy ? 'copy' : e === identity ? 'identity' : e.id || 'name'))).toEqual(['name', 'copy', 'identity', 'badges']);
  });

  it("enriches Kick's own cells instead of repeating them, and adds what Kick doesn't show", async () => {
    const { card, fetch } = await open();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('/api/v2/channels/chan/users/viewer-1', expect.objectContaining({ credentials: 'include' }));
    const joined = [...card.querySelectorAll('[data-cyextv-kc="grid"] span')].find((s) => s.textContent === 'Apr 18, 2023')!;
    expect(joined.getAttribute('data-cyextv-age')).toBe('3 years');
    expect(joined.getAttribute('title')).toContain('3 years ago');
    const facts = card.querySelector('[data-cyextv-cardfacts]')!;
    // Inside Kick's panel, right under its grid.
    expect(facts.previousElementSibling?.getAttribute('data-cyextv-kc')).toBe('grid');
    expect(facts.textContent).toContain('User ID4242');
    expect(facts.textContent).toContain('Chat color#31d6c2');
    expect(facts.textContent).toContain('Sub14 months');
    expect(facts.textContent).toContain('Gifted50 subs');
    expect(facts.textContent).not.toContain('Created');
    expect(facts.textContent).not.toContain('Follows');
    expect(facts.textContent).not.toContain('Looking');
  });

  it("shows account and follow age itself when Kick's grid lacks them", async () => {
    const { card } = await open({}, undefined, DEFAULTS, CARD('Viewer_1', 'viewer-1', []));
    const facts = card.querySelector('[data-cyextv-cardfacts]')!;
    expect(facts.textContent).toContain('Created2023/04/18 (3 years)');
    expect(facts.textContent).toContain('Followssince 2025/01/02 (1 year)');
  });

  it("falls back to Kick's own cells when the ask fails", async () => {
    const { card, fetch } = await open({}, vi.fn(async (_url: string): Promise<Response> => { throw new TypeError('Failed to fetch'); }));
    expect(fetch).toHaveBeenCalledTimes(1);
    const followed = [...card.querySelectorAll('[data-cyextv-kc="grid"] span')].find((s) => s.textContent === 'Jan 2, 2025')!;
    expect(followed.getAttribute('data-cyextv-age')).toBe('1 year');
    const facts = card.querySelector('[data-cyextv-cardfacts]')!;
    expect(facts.textContent).toContain('User ID4242');
    expect(facts.textContent).not.toContain('Sub');
    expect(card.querySelector('.cyextv-cf-chip')).toBeNull();
    expect(card.querySelector('.cyextv-tools')).not.toBeNull();
  });

  it("uses Kick's id when they have no line here, and finds their 7TV profile by it", async () => {
    document.body.innerHTML = CHAT('') + CARD();
    const json = vi.fn(async (url: string) => (url === 'https://7tv.io/v3/users/kick/4242' ? { user: { id: '01FE3XY4KG000ABCDEF', avatar_url: 'https://cdn.7tv.app/user/01FE3XY4KG000ABCDEF/av_1/3x.webp' } } : null));
    const f = cardFacts({ kickFetch: async () => respond(ANSWER) });
    running.push(f);
    f.start!(ctx(DEFAULTS, { fetch: json }));
    await tick(5);
    const card = document.querySelector('#user-identity')!;
    expect(card.querySelector('[data-cyextv-cardfacts]')!.textContent).toContain('User ID4242');
    expect(card.querySelector<HTMLAnchorElement>('.cyextv-tools a[aria-label="7TV profile"]')?.href).toBe('https://7tv.app/users/01FE3XY4KG000ABCDEF');
    expect(json).toHaveBeenCalledWith('https://7tv.io/v3/users/kick/4242');
    expect(json.mock.calls.some(([u]) => u.includes('twitch'))).toBe(false);
  });

  it('takes everything back on stop', async () => {
    const { card, kept } = await open({ nameFont: () => '"cyextv-name-1"', cardPaint: () => ({ name: 'Sunset', source: '7TV', css: { backgroundImage: 'linear-gradient(red, blue)', backgroundSize: 'cover', backgroundRepeat: '', filter: '' } }) });
    expect(kept.name!.hasAttribute('data-cyextv-font')).toBe(true);
    running.pop()!.stop!();
    expect(card.querySelector('[data-cyextv-kc],[data-cyextv-age],.cyextv-tools,.cyextv-identity,.cyextv-name-copy,[data-cyextv-cardfacts],.cyextv-card-painted,.cyextv-cf-badges,[data-cyextv-font]')).toBeNull();
    expect(card.hasAttribute('data-cyextv-font-rows')).toBe(false);
    expect(card.hasAttribute('data-cyextv-kc')).toBe(false);
    expect(card.style.getPropertyValue('--cx-art')).toBe('');
    expect(document.getElementById('cyextv-cardfacts')).toBeNull();
    for (const node of Object.values(kept)) expect(node!.isConnected).toBe(true);
  });

  it('follows the card to the next person', async () => {
    const fetch = vi.fn(async (url: string) => respond(url.endsWith('viewer-2') ? { ...ANSWER, id: 77, slug: 'viewer-2', is_moderator: false, subscribed_for: 0 } : ANSWER));
    const { card } = await open({}, fetch);
    document.body.querySelector('#user-identity')!.remove();
    document.body.insertAdjacentHTML('beforeend', CARD('viewer2', 'viewer-2'));
    await tick(4);
    const next = document.querySelector('#user-identity')!;
    expect(card.isConnected).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(next.querySelector('[data-cyextv-cardfacts]')!.textContent).toContain('SubNot subscribed');
    expect(next.querySelectorAll('.cyextv-tools')).toHaveLength(1);
  });

  it('styles rounded by default and sharp on request, in Kick colours', () => {
    expect(KICK_CSS).toContain('html[data-cyextv-corners="sharp"] [data-cyextv-kc="card"]');
    expect(KICK_CSS).toContain('rgb(83 252 24)');
    expect(KICK_CSS).toContain('prefers-reduced-motion');
  });
});

describe('Kick card with a guessed login', () => {
  it('has no buttons of yours and no nickname or notes; the card with its name link has both', async () => {
    const settings = merge({ chat: { usercardNotes: true }, card: { buttons: [{ label: 'Out', command: '/ban {user}' }] } });
    const facts = cardFacts({ kickFetch: async () => respond(ANSWER) });
    const notes = usercardNotes({ get: () => null, set: async () => {} } as never);
    running.push(facts, notes);
    const c = ctx(settings);
    facts.start!(c);
    notes.start!(c);
    const out = () => [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Out');
    const section = () => document.querySelector('[data-cyextv-usercard-notes]');
    // A popup with only a profile link: whose card it is can't be told for sure.
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog" id="pop"><a href="/viewer_1">Viewer_1</a></div>');
    expect(kick.userCard(document)).toMatchObject({ login: 'viewer_1', guessed: true });
    // Kick's card watch only follows its own card: start over, as a page that has the popup already.
    facts.stop!();
    notes.stop!();
    facts.start!(c);
    notes.start!(c);
    await tick(4);
    expect(out()).toHaveLength(0);
    expect(section()).toBeNull();
    document.getElementById('pop')!.remove();
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    expect(out()).toHaveLength(1);
    expect(section()).not.toBeNull();
  });
});

describe('Kick card messages and notes', () => {
  it("captures Kick's line badges (pictures and SVGs) and our providers'", () => {
    document.body.innerHTML = CHAT(row('viewer1', 'hi', 0));
    const badges = kickLineBadges(document.querySelector('[data-index]')!);
    expect(badges.map((b) => b.label)).toEqual(['7TV Subscriber', '', 'Subscriber']);
    expect(badges[0]!.src).toBe(SEVEN);
    expect(badges[1]!.src.startsWith('data:image/svg+xml;')).toBe(true);
    expect(decodeURIComponent(badges[1]!.src)).toContain('#00c7ff');
    expect(badges[2]!.src).toBe(SUB);
    document.body.innerHTML = CHAT(row('viewer1', 'hi', 0, false));
    expect(kickLineBadges(document.querySelector('[data-index]')!)).toEqual([]);
  });

  it("lists this session's lines with their badges inside Kick's panel, notes above them", async () => {
    document.body.innerHTML = CHAT(row('Viewer_1', 'hello there', 0));
    const messages = usercardMessages();
    const notes = usercardNotes({ get: () => null, set: async () => {} } as never);
    running.push(messages, notes);
    const c = ctx(merge({ chat: { usercardMessages: true, usercardNotes: true } }));
    messages.start!(c);
    notes.start!(c);
    messages.message!(document.querySelector('[data-index]')!, { sender: '4242', login: 'viewer_1', text: 'hello there', at: 0 });
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    const panel = document.querySelector('#user-identity .bg-surface-bg-default')!;
    const section = panel.querySelector('[data-cyextv-usercard]')!;
    expect(section).not.toBeNull();
    expect(section.textContent).toContain('hello there');
    expect(section.querySelectorAll('.cyextv-uc-badge')).toHaveLength(3);
    expect(section.querySelector<HTMLImageElement>('.cyextv-uc-badge[src^="data:image/svg+xml"]')).not.toBeNull();
    expect(section.querySelector('.cyextv-uc-name')!.getAttribute('style')).toContain('rgb(49, 214, 194)');
    expect(panel.querySelector('[data-cyextv-usercard-notes]')?.nextElementSibling).toBe(section);
  });
});

describe('Kick card history and the channel lookup', () => {
  it('keeps lines seen before Kick’s channel was known', async () => {
    document.body.innerHTML = CHAT(row('Viewer_1', 'early', 0) + row('Viewer_1', 'later', 1));
    const messages = usercardMessages();
    running.push(messages);
    let channel: { platform: 'kick'; id: string; login: string } | null = null;
    messages.start!(ctx(merge({ chat: { usercardMessages: true } }), { channel: () => channel }));
    const [first, second] = [...document.querySelectorAll('[data-index]')];
    messages.message!(first!, { sender: '4242', login: 'viewer_1', text: 'early', at: 0 });
    channel = { platform: 'kick', id: '99', login: 'chan' };
    messages.message!(second!, { sender: '4242', login: 'viewer_1', text: 'later', at: 0 });
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    const section = () => document.querySelector('[data-cyextv-usercard]')!.textContent!;
    expect(section()).toContain('early');
    expect(section()).toContain('later');
  });
});

it('lists lines in the order they were sent, though Kick draws older ones later', () => {
  const at = (h: number, m: number) => Date.UTC(2026, 11, 22, h, m);
  const log = new MessageLog();
  log.add('a', 'third', at(12, 2), { row: 8 });
  log.add('a', 'fourth', at(12, 2), { row: 9 });
  // Scrolling up: older rows, one of them from the same minute, and one that is here already.
  log.add('a', 'first', at(12, 1), { row: 3 }, true);
  log.add('a', 'second', at(12, 2), { row: 5 }, true);
  log.add('a', 'third', at(12, 2), { row: 8 }, true);
  // Kick dropped old rows and counts from lower down: a new line is still the last.
  log.add('a', 'fifth', at(12, 2), { row: 4 });
  expect(log.latest('a', 9).map((e) => e.text).reverse()).toEqual(['first', 'second', 'third', 'fourth', 'fifth']);
});

describe('Kick card history fixes', () => {
  const KEKW = '<span class="relative mx-px inline-block h-[1.2em] align-middle" data-emote-id="5747996" data-emote-name="goldKEKW"><div class="absolute" data-state="closed"><img class="h-full w-full" alt="goldKEKW" draggable="false" src="https://files.kick.com/emotes/5747996/fullsize"></div></span>';
  afterEach(() => history.replaceState(null, '', '/'));

  it('keeps badges on the name’s line under Kick’s preflight (every img a block)', async () => {
    document.head.innerHTML = '<style>img{display:block}</style>';
    document.body.innerHTML = CHAT(row('Viewer_1', 'hello', 0));
    const messages = usercardMessages();
    running.push(messages);
    messages.start!(ctx(merge({ chat: { usercardMessages: true } })));
    messages.message!(document.querySelector('[data-index]')!, { sender: '4242', login: 'viewer_1', text: 'hello', at: 0 });
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    const badge = document.querySelector('[data-cyextv-usercard] .cyextv-uc-badge')!;
    expect(getComputedStyle(badge).display).toBe('inline-block');
    expect(getComputedStyle(badge).verticalAlign).toBe('middle');
  });

  it('drops the last channel’s lines on a switch in a quiet chat, before Kick’s lookup, and keeps the new one’s', async () => {
    history.replaceState(null, '', '/chan-a');
    document.body.innerHTML = CHAT(row('Viewer_1', 'from a', 0));
    const messages = usercardMessages();
    running.push(messages);
    let channel: { platform: 'kick'; id: string; login: string } | null = null;
    messages.start!(ctx(merge({ chat: { usercardMessages: true } }), { channel: () => channel }));
    messages.message!(document.querySelector('[data-index]')!, { sender: '4242', login: 'viewer_1', text: 'from a', at: 0 });
    channel = { platform: 'kick', id: '1', login: 'chan-a' };
    // Switched: no line comes, and the lookup still answers the last channel.
    history.pushState(null, '', '/chan-b');
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    const section = () => document.querySelector('[data-cyextv-usercard]')!.textContent!;
    expect(section()).not.toContain('from a');
    document.querySelector('#user-identity')!.remove();
    document.body.innerHTML = CHAT(row('Viewer_1', 'from b', 0) + row('Viewer_1', 'b again', 1));
    const [first, second] = [...document.querySelectorAll('[data-index]')];
    messages.message!(first!, { sender: '4242', login: 'viewer_1', text: 'from b', at: 0 });
    channel = { platform: 'kick', id: '2', login: 'chan-b' };
    messages.message!(second!, { sender: '4242', login: 'viewer_1', text: 'b again', at: 0 });
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    expect(section()).toContain('from b');
    expect(section()).toContain('b again');
    expect(section()).not.toContain('from a');
  });

  it('draws Kick’s own emotes in the history as pictures, by checked id', async () => {
    document.body.innerHTML = CHAT(row('Viewer_1', `hi ${KEKW}  there ${KEKW.replace(/5747996/g, '12x')}`, 0));
    const messages = usercardMessages();
    running.push(messages);
    messages.start!(ctx(merge({ chat: { usercardMessages: true } })));
    messages.message!(document.querySelector('[data-index]')!, { sender: '4242', login: 'viewer_1', text: 'hi goldKEKW there goldKEKW', at: 0 });
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(4);
    const text = document.querySelector('[data-cyextv-usercard] .cyextv-uc-text')!;
    const pics = [...text.querySelectorAll<HTMLImageElement>('img.cyextv-uc-emote')];
    expect(pics.map((p) => p.src)).toEqual(['https://files.kick.com/emotes/5747996/fullsize']);
    expect(pics[0]!.alt).toBe('goldKEKW');
    // The one with a bad id stays a word.
    expect([...text.childNodes].map((n) => (n.nodeName === 'IMG' ? '[img]' : n.textContent)).join('')).toBe('hi [img] there goldKEKW');
  });
});

describe('copy buttons', () => {
  it('say Copied for a moment, then go back', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<button aria-label="Copy user ID" title="Copy user ID">Copy</button><button aria-label="Copy name"><svg></svg></button>';
    const [text, icon] = [...document.querySelectorAll('button')];
    copied(text!);
    copied(icon!);
    expect(text!.textContent).toBe('Copied');
    expect(text!.title).toBe('Copied');
    expect(icon!.getAttribute('aria-label')).toBe('Copied');
    expect(icon!.querySelector('svg')).not.toBeNull();
    vi.advanceTimersByTime(COPIED_MS);
    expect(text!.textContent).toBe('Copy');
    expect(text!.title).toBe('Copy user ID');
    expect(icon!.getAttribute('aria-label')).toBe('Copy name');
    vi.useRealTimers();
  });
});

describe('Kick card watch', () => {
  it('watches only <body> children, then the open card, never the chat', async () => {
    document.body.innerHTML = CHAT(row('viewer1', 'hi', 0));
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const seen: MutationRecord[][] = [];
    const stop = watchBodyCard(document, '#user-identity', (r) => seen.push(r));
    expect(observe).toHaveBeenCalledWith(document.body, { childList: true });
    expect(observe.mock.calls.some(([, o]) => o?.subtree)).toBe(false);
    document.querySelector('#chatroom-messages > div')!.insertAdjacentHTML('beforeend', row('viewer2', 'yo', 1));
    document.body.insertAdjacentHTML('beforeend', '<div class="toast">x</div>');
    await tick(1);
    expect(seen).toHaveLength(0);
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(1);
    expect(seen).toHaveLength(1);
    const card = document.querySelector('#user-identity')!;
    expect(observe).toHaveBeenCalledWith(card, { childList: true, subtree: true });
    card.querySelector('[data-testid^="identity-badge-"]')!.parentElement!.insertAdjacentHTML('beforeend', '<div data-testid="identity-badge-vip"></div>');
    await tick(1);
    expect(seen).toHaveLength(2);
    card.remove();
    await tick(1);
    expect(seen).toHaveLength(3);
    document.querySelector('#chatroom-messages > div')!.insertAdjacentHTML('beforeend', row('viewer3', 'yo', 2));
    await tick(1);
    expect(seen).toHaveLength(3);
    stop();
  });

  it('shares one Kick watch across the card sections', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const c = ctx();
    const a = vi.fn(), b = vi.fn();
    const stopA = watchCard(c, a), stopB = watchCard(c, b);
    expect(observe.mock.calls.filter(([t]) => t === document.body)).toHaveLength(1);
    expect(observe.mock.calls.every(([, o]) => !o?.subtree)).toBe(true);
    document.body.insertAdjacentHTML('beforeend', CARD());
    await tick(1);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    stopA();
    stopB();
  });
});

describe('Kick card drag and badge tips', () => {
  it("moves #user-identity on top of Kick's own translate and puts it back", () => {
    document.body.innerHTML = CARD();
    const card = document.querySelector<HTMLElement>('#user-identity')!;
    card.style.translate = '0px -50%';
    const banner = document.querySelector<HTMLElement>('[class*="aspect-"]')!;
    banner.setPointerCapture = vi.fn();
    banner.hasPointerCapture = () => false;
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ left: 400, top: 100, width: 320, height: 500 } as DOMRect);
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => (f(0), 1));
    const stop = cardDrag(banner, card);
    const fire = (type: string, x: number, y: number, target: Element = banner) =>
      target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1, isPrimary: true }));
    fire('pointerdown', 10, 10, banner.querySelector('button')!);
    expect(banner.setPointerCapture).not.toHaveBeenCalled();
    fire('pointerdown', 10, 10);
    fire('pointermove', -20, 30);
    expect(card.style.translate).toBe('calc(0px + -30px) calc(-50% + 20px)');
    fire('pointerup', -20, 30);
    expect(raf).toHaveBeenCalled();
    stop();
    expect(card.style.translate).toBe('0px -50%');
  });

  it('gives our badges on the Kick card their tooltip, and leaves Kick its own', async () => {
    document.body.innerHTML = CHAT(row('Viewer_1', 'hi', 0)) + CARD();
    const f = cardFacts({ kickFetch: async () => respond(ANSWER) });
    running.push(f);
    f.start!(ctx());
    await tick(4);
    const ours = document.querySelector<HTMLImageElement>(`#user-identity .cyextv-cf-badges img[src="${SEVEN}"]`)!;
    ours.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('.cyextv-badge-tip')?.textContent).toBe('7TV Subscriber');
    ours.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    document.querySelector('[data-testid="identity-badge-subscriber"] img')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(document.querySelector('.cyextv-badge-tip')).toBeNull();
    const stop = badgeHover(document);
    stop();
  });
});
