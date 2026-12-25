// @vitest-environment jsdom
// Names on hover (badges, paints), and what the emote card says about an emote.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { EMOTE_CLASS } from '../src/chat/render';
import { hoverNames } from '../src/features/cleanup/hover-names';
import { emoteClick } from '../src/features/composer/emote-click';
import type { Feature, FeatureContext } from '../src/features/types';
import { emote as bttvEmote } from '../src/providers/bttv';
import { member } from '../src/providers/cyextv';
import { active, adderName } from '../src/providers/seventv';
import type { Emote } from '../src/providers/types';
import { DEFAULTS } from '../src/settings';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

const ctx = (extra: Partial<FeatureContext> = {}): FeatureContext => ({ doc: document, site: twitch, settings: DEFAULTS, index: null as never, now: () => 0, channel: () => null, others: () => [], local: null, ...extra });
let running: Feature | null = null;
const start = (f: Feature, c = ctx()) => { running = f; f.start!(c); };
const point = (el: Element) => el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
const tip = () => document.querySelector<HTMLElement>('.cyextv-hover-name');

beforeEach(() => { document.head.innerHTML = document.body.innerHTML = ''; });
afterEach(() => { running?.stop!(); running = null; });

describe('names on hover', () => {
  beforeEach(() => {
    document.body.innerHTML = `<p><span class="cyextv-badges"><img alt="FFZ Supporter"><img alt="7TV Subscriber"></span>
      <b data-cyextv-paint="p" data-cyextv-paint-name="Arctic Aurora (7TV)" style="background-image: linear-gradient(red, blue); color: transparent">lumen</b><i>text</i></p>`;
  });

  it('looks like the site’s own label, on Kick too', () => {
    const css = () => document.getElementById('cyextv-hoverNames')!.textContent!;
    start(hoverNames());
    expect(css()).not.toContain('500 14px/20px');
    running!.stop!();
    start(hoverNames(), ctx({ site: kick }));
    expect(css()).toContain('500 14px/20px');
    point(document.querySelector('img')!);
    expect(tip()!.textContent).toBe('FFZ Supporter');
  });

  it('shows a badge’s name alone, one label at a time, and goes with the pointer', () => {
    start(hoverNames());
    const [a, b] = document.querySelectorAll('img');
    point(a!);
    expect(tip()!.textContent).toBe('FFZ Supporter');
    point(b!);
    expect(document.querySelectorAll('.cyextv-hover-name')).toHaveLength(1);
    expect(tip()!.textContent).toBe('7TV Subscriber');
    b!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    expect(tip()).toBeNull();
  });

  it('shows a paint’s name in that paint', () => {
    start(hoverNames());
    point(document.querySelector('b')!);
    expect(tip()!.dataset.of).toBe('paint');
    expect(tip()!.textContent).toBe('Arctic Aurora');
    expect(tip()!.querySelector('span')!.style.backgroundImage).toContain('linear-gradient');
    point(document.querySelector('i')!);
    expect(tip()).toBeNull();
  });

  it('goes when its line scrolls away, and leaves nothing behind when switched off', () => {
    const f = hoverNames();
    expect(f.enabled(DEFAULTS)).toBe(true);
    expect(f.enabled({ ...DEFAULTS, tooltips: false })).toBe(false);
    start(f);
    const img = document.querySelector('img')!;
    point(img);
    document.dispatchEvent(new Event('scroll'));
    expect(tip()).not.toBeNull();
    img.getBoundingClientRect = () => new DOMRect(0, -200, 18, 18);
    document.dispatchEvent(new Event('scroll'));
    expect(tip()).toBeNull();
    point(img);
    f.stop!();
    expect(tip()).toBeNull();
    expect(document.getElementById('cyextv-hoverNames')).toBeNull();
    point(img);
    expect(tip()).toBeNull();
  });
});

describe('the emote card', () => {
  const ADDER = '01GNRG2MDG0000DM7N933JH49Y';
  const base: Emote = { provider: '7tv', id: 'abc', name: 'sato', zeroWidth: false, animated: false, images: [{ scale: 1, url: 'https://cdn.7tv.app/emote/abc/1x.webp', width: 32, height: 32 }] };
  const open = (e: Emote, fetch?: FeatureContext['fetch']) => {
    document.body.innerHTML = `<div class="chat-line__message" data-a-target="chat-line-message"><span class="${EMOTE_CLASS}" data-name="${e.name}" data-id="${e.id}" data-provider="${e.provider}"></span></div>`;
    const index = new EmoteIndex(['7tv', 'cyextv', 'bttv', 'ffz']);
    index.setSets([{ provider: e.provider, scope: 'channel', emotes: [e] }]);
    start(emoteClick(), ctx({ index, ...(fetch ? { fetch } : {}) }));
    document.querySelector<HTMLElement>('.' + EMOTE_CLASS)!.click();
    return document.querySelector<HTMLElement>('.cyextv-emote-card')!;
  };

  it('says its original name, who added it and when, and not the set', async () => {
    const fetch = vi.fn(async () => ({ id: ADDER, username: 'potatbotat', display_name: 'PotatBotat' }));
    const card = open({ ...base, original: 'wonky', adder: ADDER, addedAt: Date.UTC(2025, 8, 8, 12) }, fetch);
    expect(card.textContent).toContain('Originally wonky');
    expect([...card.querySelectorAll('dt')].map((t) => t.textContent)).toEqual(['Added by', 'Added']);
    await vi.waitFor(() => expect(card.querySelector('dd')!.textContent).toBe('PotatBotat'));
    expect(fetch).toHaveBeenCalledWith('https://7tv.io/v3/users/' + ADDER);
    expect(card.textContent).not.toContain('Channel set');
    expect(card.querySelector('.cx-name-row [aria-label="Copy name"]')!.textContent).toBe('');
  });

  it('leaves both out when nothing says so', () => {
    const card = open(base);
    expect(card.textContent).not.toContain('Originally');
    expect(card.querySelector('dl')).toBeNull();
  });

  it('asks 7TV for a name once, and again after a failure', async () => {
    const other = '01FFRYC79R0007P57XYW0BJDJQ';
    const fetch = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue({ username: 'quietoak' });
    expect(await adderName(fetch, other)).toBeNull();
    expect(await adderName(fetch, other)).toBe('quietoak');
    expect(await adderName(fetch, other)).toBe('quietoak');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('original names and who added an emote', () => {
  const host = { url: '//cdn.7tv.app/emote/abc', files: [{ name: '1x.webp', format: 'WEBP', width: 32, height: 32 }] };
  it('are read from 7TV, cyex.tv and BTTV', () => {
    const seven = (actor_id: string, name = 'sato') => active({ id: 'abc', name, actor_id, data: { name: 'wonky', host } });
    expect(seven('01GNRG2MDG0000DM7N933JH49Y')).toMatchObject({ original: 'wonky', adder: '01GNRG2MDG0000DM7N933JH49Y' });
    expect(seven('00000000000000000000000000')!.adder).toBeUndefined();
    expect(seven('../x')!.adder).toBeUndefined();
    expect(seven('', 'wonky')!.original).toBeUndefined();
    const own = member({ name: 'fast', added_at: '2026-11-30T12:28:33.488Z', added_by_user: { display_name: 'nora_byte' }, emote: { id: '1', name: 'SpeedLaugh', host: 'https://cdn.cyex.tv/emotes/a', files: [{ name: '1x.webp', format: 'WEBP', width: 32, height: 32, scale: 1 }] } });
    expect(own).toMatchObject({ original: 'SpeedLaugh', addedBy: 'nora_byte', addedAt: Date.parse('2026-11-30T12:28:33.488Z') });
    expect(bttvEmote({ id: 'x', code: 'crabPls', codeOriginal: 'CrabPls' })).toMatchObject({ original: 'CrabPls' });
  });
});
