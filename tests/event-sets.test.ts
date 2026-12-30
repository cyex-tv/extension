// @vitest-environment jsdom
// Earned event sets in chat (ADR 0044) and the switchable global set (ADR 0045): the lookup's new
// fields are read strictly, merged after each chatter's personal set, and kept up to date over
// cyex.tv's events socket.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooltip } from '../src/chat/render';
import { ASK_AGAIN_MS, App, LOOKUP_HELD_MS } from '../src/content/app';
import type { SocketLike } from '../src/live/socket';
import { CYEXTV_EVENTS, RELOAD_MS } from '../src/live/sources';
import { EVENT_PER_CHATTER_MAX, EVENT_SETS_MAX, chatterSets, eventSet, eventSetsById } from '../src/providers/cyextv';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import * as F from './fixtures';

const API = 'https://api.cyex.tv/v1';

/** A set member with files, the shape the API sends. */
const member = (id: string, name: string) => ({
  name,
  zero_width: false,
  emote: {
    id,
    name,
    animated: false,
    host: `https://cdn.cyex.tv/emotes/${id}`,
    files: [{ name: '1x.webp', format: 'webp', width: 32, height: 32, is_static: false }],
  },
});
const evSet = (id: string, name: string, version: number, ...emotes: string[]) => ({
  id,
  name,
  kind: 'event',
  version,
  emotes: emotes.map((n) => member(`${id}-${n}`, n)),
});

describe('reading the lookup', () => {
  const lookup = {
    sets: [{ platform_user_id: '111', set: { emotes: [member('P1', 'mine')] } }],
    event_holders: [
      { platform_user_id: '111', set_ids: ['9002', '9001', '9002', 'bad id!', '404'] },
      { platform_user_id: '333', set_ids: ['9001'] },
      { platform_user_id: 'x/y', set_ids: ['9001'] },
      { platform_user_id: '555', set_ids: 'nope' },
      'junk',
    ],
    event_sets: [evSet('9001', 'Winter  Fest', 3, 'snowy'), evSet('9002', 'Spooky', 1, 'boo'), { id: '9003', name: 'Empty', emotes: [] }, { name: 'no id' }, 7, null],
  };

  it('keeps sets unchanged and adds holders and event sets, newest first, each set once', async () => {
    const { fetch } = F.table({ [`${API}/personal-sets/lookup`]: lookup });
    const got = await chatterSets(fetch, 'twitch', ['111', '333']);
    expect([...got.personal.keys()]).toEqual(['111']);
    expect(got.holders.get('111')).toEqual(['9002', '9001']);
    // 333 holds a set but wasn't the one with the order; 'x/y' and 555 are dropped.
    expect(got.holders.get('333')).toEqual(['9001']);
    expect([...got.holders.keys()]).toEqual(['111', '333']);
    expect([...got.events.keys()]).toEqual(['9001', '9002']);
    const e = got.events.get('9001')!;
    expect(e).toMatchObject({ id: '9001', name: 'Winter Fest', version: 3 });
    expect(e.set).toMatchObject({ provider: 'cyextv', scope: 'personal', setId: '9001' });
    expect(e.set.emotes[0]).toMatchObject({ name: 'snowy', event: 'Winter Fest' });
  });

  it('works against an old answer without the new fields, and an answer of the wrong shape', async () => {
    const old = F.table({ [`${API}/personal-sets/lookup`]: F.CYEX_LOOKUP });
    const got = await chatterSets(old.fetch, 'twitch', ['111']);
    expect(got.holders.size).toBe(0);
    expect(got.events.size).toBe(0);
    expect([...got.personal.keys()]).toEqual(['111']);
    const odd = F.table({ [`${API}/personal-sets/lookup`]: { sets: 4, event_holders: {}, event_sets: 'x' } });
    const none = await chatterSets(odd.fetch, 'twitch', ['111']);
    expect([none.personal.size, none.holders.size, none.events.size]).toEqual([0, 0, 0]);
  });

  it('ignores holders of chatters nobody asked about and sets a holder lists but the answer lacks', async () => {
    const { fetch } = F.table({
      [`${API}/personal-sets/lookup`]: {
        sets: [],
        event_holders: [{ platform_user_id: '999', set_ids: ['9001'] }, { platform_user_id: '111', set_ids: ['9777'] }],
        event_sets: [evSet('9001', 'A', 1, 'a')],
      },
    });
    const got = await chatterSets(fetch, 'twitch', ['111']);
    expect(got.holders.size).toBe(0);
  });

  it('caps the sets, the sets a chatter shows and the name', async () => {
    const many = Array.from({ length: EVENT_SETS_MAX + 20 }, (_, i) => evSet(String(1000 + i), 'S', 1, 'x'));
    const ids = many.map((s) => s.id);
    const { fetch } = F.table({
      [`${API}/personal-sets/lookup`]: { sets: [], event_holders: [{ platform_user_id: '111', set_ids: ids }], event_sets: many },
    });
    const got = await chatterSets(fetch, 'twitch', ['111']);
    expect(got.events.size).toBe(EVENT_SETS_MAX);
    expect(got.holders.get('111')).toHaveLength(EVENT_PER_CHATTER_MAX);
    expect(eventSet({ ...evSet('1', 'n'.repeat(500), 1, 'a') })!.name).toHaveLength(64);
    expect(eventSet({ ...evSet('1', '   ', 1, 'a') })!.name).toBe('Event');
    expect(eventSet({ ...evSet('1', 'ok', -4, 'a') })!.version).toBe(0);
  });

  it('refreshes sets by ID, 25 a request, and refuses a bad answer', async () => {
    const asked: string[][] = [];
    const fetch = async (url: string, init?: { body?: unknown; fresh?: boolean }) => {
      if (url !== `${API}/sets/lookup`) return null;
      const ids = (init?.body as { ids: string[] }).ids;
      asked.push(ids);
      expect(init?.fresh).toBe(true);
      return { sets: ids.filter((i) => i !== '1003').map((i) => evSet(i, `S${i}`, 2, 'a')) };
    };
    const ids = Array.from({ length: 30 }, (_, i) => String(1000 + i));
    const got = await eventSetsById(fetch, ids);
    expect(asked.map((a) => a.length)).toEqual([25, 5]);
    expect(got.has('1003')).toBe(false);
    expect(got.size).toBe(29);
    await expect(eventSetsById(async () => null, ['1'])).rejects.toThrow();
  });
});

describe('tooltips', () => {
  it('say which event an emote comes from', () => {
    const e = eventSet(evSet('9001', 'Winter Fest', 1, 'snowy'))!.set.emotes[0]!;
    expect(tooltip(e)).toBe('snowy\nEvent: Winter Fest');
    expect(tooltip({ ...e, event: undefined as never, owner: 'Fox' })).toBe('snowy\ncyex.tv · by Fox');
  });
});

class FakeSocket implements SocketLike {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: { op: string; d: { topics?: string[] } }[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(frame: unknown) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  topics(): string[] {
    return this.sent.filter((f) => f.op === 'subscribe').flatMap((f) => f.d.topics ?? []);
  }
}
const factory = (url: string) => new FakeSocket(url);

const line = (uid: string, text: string) => `
<div class="chat-line__message" data-a-target="chat-line-message" data-a-user="u${uid}" data-cyextv-uid="${uid}">
  <span class="chat-author__display-name">u${uid}</span><span aria-hidden="true">: </span>
  <span data-a-target="chat-line-message-body"><span class="text-fragment" data-a-target="chat-message-text">${text}</span></span>
</div>`;

describe('the app with event sets', () => {
  let answers: Record<string, unknown>;
  let calls: { url: string; fresh: boolean | undefined; body?: unknown }[];
  const fetch = async (url: string, init?: { fresh?: boolean; body?: unknown }) => {
    calls.push({ url, fresh: init?.fresh, body: init?.body });
    return url in answers ? answers[url] : null;
  };
  const site = { ...twitch, channel: async () => ({ platform: 'twitch' as const, id: '141981764', login: 'lumen_fox' }) };
  const winter = evSet('9001', 'Winter Fest', 1, 'snowy', 'shared');
  const spooky = evSet('9002', 'Spooky', 1, 'boo', 'shared');

  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    document.body.innerHTML = '';
    delete document.documentElement.dataset.cyextvOthers;
    calls = [];
    answers = {
      [`${API}/sets/global`]: { emotes: [member('G1', 'globalOne')] },
      [`${API}/channels/twitch/141981764`]: { ...F.CYEX_CHANNEL, allow_personal_emotes: true },
      [`${API}/sets/S1`]: F.CYEX_SET,
      [`${API}/personal-sets/lookup`]: {
        sets: [{ platform_user_id: '111', set: { emotes: [member('P1', 'mine'), member('P2', 'shared')] } }],
        event_holders: [
          { platform_user_id: '111', set_ids: ['9002', '9001'] },
          { platform_user_id: '222', set_ids: ['9001'] },
        ],
        event_sets: [winter, spooky],
      },
    };
  });
  afterEach(() => vi.useRealTimers());

  async function start(over: Partial<typeof DEFAULTS> = {}) {
    const app = new App({ site, fetch, settings: { ...DEFAULTS, ...over }, sockets: factory });
    await app.loadGlobals();
    await app.syncChannel();
    await app.channelLoad;
    app.start();
    return app;
  }
  const cyex = () => FakeSocket.all.filter((s) => s.url === CYEXTV_EVENTS);
  /** The socket the chat's live events (cosmetics, event sets, global) come over: the one that subscribes to `global`. */
  const chatSocket = () => {
    const ws = cyex().find((s) => (s.open(), s.receive({ op: 'hello', d: { heartbeat_interval: 20000 } }), s.topics().includes('global')))!;
    return ws;
  };

  it('shows a chatter their personal set first, then event sets newest first, the first name winning', async () => {
    const app = await start();
    document.body.innerHTML = line('111', 'snowy boo mine shared') + line('222', 'snowy shared');
    const lines = document.querySelectorAll('[data-a-target="chat-line-message"]');
    lines.forEach((l) => app.process(l));
    await app.flushPersonal();
    const id = (name: string, user: string) => app.index.find(name, user)?.id;
    expect(id('mine', '111')).toBe('P1');
    expect(id('shared', '111')).toBe('P2'); // personal beats both event sets
    expect(id('boo', '111')).toBe('9002-boo');
    expect(id('snowy', '111')).toBe('9001-snowy');
    expect(id('shared', '222')).toBe('9001-shared');
    expect(app.index.find('snowy', '999')).toBeUndefined();
    // Both lines were drawn again, with the tooltip naming the event.
    const first = lines[0]!.querySelectorAll<HTMLElement>('.cyextv-emote');
    expect([...first].map((e) => e.title.split('\n').slice(0, 2).join('|'))).toEqual(['snowy|Event: Winter Fest', 'boo|Event: Spooky', 'mine|cyex.tv', 'shared|cyex.tv']);
    expect(lines[1]!.querySelectorAll('.cyextv-emote')).toHaveLength(2);
    app.stop();
  });

  it('puts an event set before another when a chatter holds two with the same name', async () => {
    const app = await start();
    document.body.innerHTML = line('111', 'x');
    app.process(document.querySelector('[data-a-target="chat-line-message"]')!);
    answers[`${API}/personal-sets/lookup`] = {
      sets: [],
      event_holders: [{ platform_user_id: '111', set_ids: ['9002', '9001'] }],
      event_sets: [winter, spooky],
    };
    await app.flushPersonal();
    expect(app.index.find('shared', '111')?.id).toBe('9002-shared');
    app.stop();
  });

  it('hides event sets, and asks for nothing, where the channel turned personal emotes off', async () => {
    answers[`${API}/channels/twitch/141981764`] = { ...F.CYEX_CHANNEL, allow_personal_emotes: false };
    const app = await start();
    document.body.innerHTML = line('111', 'snowy');
    const l = document.querySelector('[data-a-target="chat-line-message"]')!;
    app.process(l);
    await vi.advanceTimersByTimeAsync(1000);
    await app.flushPersonal();
    expect(calls.some((c) => c.url.endsWith('/personal-sets/lookup'))).toBe(false);
    expect(app.index.find('snowy', '111')).toBeUndefined();
    // A live grant for that chatter changes nothing either.
    const ws = chatSocket();
    ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:111', event_set_ids: ['9001'] } } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(app.index.find('snowy', '111')).toBeUndefined();
    app.stop();
  });

  it('subscribes to the global topic, the event sets and the chatters, and follows a grant and a revoke', async () => {
    const app = await start();
    document.body.innerHTML = line('111', 'snowy') + line('333', 'boo');
    document.querySelectorAll('[data-a-target="chat-line-message"]').forEach((l) => app.process(l));
    await app.flushPersonal();
    const ws = chatSocket();
    await vi.advanceTimersByTimeAsync(300);
    expect(ws.topics()).toEqual(expect.arrayContaining(['global', 'cosmetics', 'set:9001', 'set:9002', 'user:twitch:111', 'user:twitch:333']));

    // 333 claims the Spooky set (already known): drawn at once, without another lookup.
    const before = calls.length;
    ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:333', event_set_ids: ['9002'] } } });
    await vi.advanceTimersByTimeAsync(10);
    expect(app.index.find('boo', '333')?.event).toBe('Spooky');
    expect(calls.length).toBe(before);
    expect(document.querySelectorAll('[data-cyextv-uid="333"] .cyextv-emote')).toHaveLength(1);

    // A set we don't hold yet is fetched by ID.
    answers[`${API}/sets/lookup`] = { sets: [evSet('9100', 'Brand New', 1, 'fresh')] };
    ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:333', event_set_ids: ['9100', '9002'] } } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(calls.filter((c) => c.url === `${API}/sets/lookup`)).toMatchObject([{ body: { ids: ['9100'] } }]);
    expect(app.index.find('fresh', '333')?.event).toBe('Brand New');
    await vi.advanceTimersByTimeAsync(300);
    expect(ws.topics()).toContain('set:9100');

    // A revoke: nothing held any more.
    ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:333', event_set_ids: [] } } });
    await vi.advanceTimersByTimeAsync(10);
    expect(app.index.find('boo', '333')).toBeUndefined();
    // Lines already drawn stay as they are; new ones show plain words.
    document.body.insertAdjacentHTML('beforeend', line('333', 'boo'));
    app.process(document.querySelectorAll('[data-a-target="chat-line-message"]')[2]!);
    expect(document.querySelectorAll('[data-cyextv-uid="333"] .cyextv-emote')).toHaveLength(1);

    // Malformed events and other platforms' chatters are ignored.
    const ok = calls.length;
    for (const data of [null, 'x', { topic: 'user:kick:333', event_set_ids: ['9001'] }, { topic: 'user:twitch:../x', event_set_ids: ['9001'] }, { event_set_ids: ['9001'] }]) {
      ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data } });
    }
    ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:333', event_set_ids: [1, {}, 'a b', null] } } });
    await vi.advanceTimersByTimeAsync(10);
    expect(calls.length).toBe(ok);
    expect(app.index.find('snowy', '333')).toBeUndefined();
    app.stop();
  });

  it('asks about a changed personal set again after a random wait, once, and only for someone on screen', async () => {
    const app = await start();
    document.body.innerHTML = line('111', 'mine');
    app.process(document.querySelector('[data-cyextv-uid]')!);
    await app.flushPersonal();
    const ws = chatSocket();
    const lookups = () => calls.filter((c) => c.url === `${API}/personal-sets/lookup`).length;
    const change = () => ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: 'user:twitch:111', set_id: '1', emote_id: '2', name: 'mine' } } });
    expect(lookups()).toBe(1);
    for (let i = 0; i < 10; i++) {
      change();
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(lookups()).toBe(1);
    answers[`${API}/personal-sets/lookup`] = { sets: [{ platform_user_id: '111', set: { emotes: [member('P3', 'newer')] } }] };
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1] + 1500);
    expect(lookups()).toBe(2);
    expect(app.index.find('newer', '111')?.id).toBe('P3');

    // Two viewers don't ask in the same moment.
    const random = vi.spyOn(Math, 'random');
    const wait = async (r: number) => {
      random.mockReturnValue(r);
      const [before, from] = [lookups(), Date.now()];
      change();
      while (lookups() === before) await vi.advanceTimersByTimeAsync(100);
      return Date.now() - from;
    };
    const early = await wait(0.1);
    expect((await wait(0.9)) - early).toBeGreaterThan(3000);
    random.mockRestore();

    // Nobody of that name on screen: asked about when they write again.
    const asked = lookups();
    document.querySelector('[data-cyextv-uid]')!.remove();
    change();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(lookups()).toBe(asked);
    document.body.insertAdjacentHTML('beforeend', line('111', 'mine'));
    app.process(document.querySelector('[data-cyextv-uid]')!);
    await vi.advanceTimersByTimeAsync(1500);
    expect(lookups()).toBe(asked + 1);
    app.stop();
  });

  it('refreshes event sets after an edit and redraws their holders', async () => {
    const app = await start();
    document.body.innerHTML = line('222', 'snowy fluffy');
    app.process(document.querySelector('[data-a-target="chat-line-message"]')!);
    await app.flushPersonal();
    const ws = chatSocket();
    expect(app.index.find('fluffy', '222')).toBeUndefined();

    answers[`${API}/sets/lookup`] = { sets: [evSet('9001', 'Winter Fest', 2, 'snowy', 'fluffy'), evSet('9002', 'Spooky', 1, 'boo')] };
    for (let i = 0; i < 3; i++) ws.receive({ op: 'dispatch', d: { type: 'set.emote_added', data: { set_id: '9001' } } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(calls.filter((c) => c.url === `${API}/sets/lookup`)).toHaveLength(1);
    expect(app.index.find('fluffy', '222')?.event).toBe('Winter Fest');
    expect(document.querySelectorAll('[data-cyextv-uid="222"] .cyextv-emote')).toHaveLength(2);

    // The set was emptied: it is gone for its holders.
    answers[`${API}/sets/lookup`] = { sets: [] };
    ws.receive({ op: 'dispatch', d: { type: 'set.emote_removed', data: {} } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(app.index.find('snowy', '222')).toBeUndefined();

    app.stop();
  });

  it('keeps event sets it has when a refresh fails', async () => {
    const app = await start();
    document.body.innerHTML = line('222', 'snowy');
    app.process(document.querySelector('[data-a-target="chat-line-message"]')!);
    await app.flushPersonal();
    const ws = chatSocket();
    delete answers[`${API}/sets/lookup`];
    ws.receive({ op: 'dispatch', d: { type: 'set.emote_added', data: {} } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(calls.some((c) => c.url === `${API}/sets/lookup`)).toBe(true);
    expect(app.index.find('snowy', '222')?.event).toBe('Winter Fest');
    app.stop();
  });

  it('drops personal emotes when the channel turns them off during a session', async () => {
    const app = await start();
    document.body.innerHTML = line('111', 'mine');
    app.process(document.querySelector('[data-cyextv-uid]')!);
    await app.flushPersonal();
    expect(app.index.find('mine', '111')).toBeDefined();
    const url = `${API}/channels/twitch/141981764`;
    expect(calls.filter(c => c.url === url)).toHaveLength(1);
    answers[url] = { ...F.CYEX_CHANNEL, allow_personal_emotes: false };
    const ws = cyex()[0]!;
    ws.open();
    ws.receive({ op: 'resync', d: {} });
    await vi.advanceTimersByTimeAsync(RELOAD_MS[1] + 100);
    expect(app.index.find('mine', '111')).toBeUndefined();
    app.stop();
  });

  it('revalidates visible cosmetics after missed socket events', async () => {
    const app = await start({ cosmetics: { ...DEFAULTS.cosmetics, cyextv: true } });
    document.body.innerHTML = line('111', 'hello');
    const ws = chatSocket();
    ws.receive({ op: 'resync', d: {} });
    await vi.advanceTimersByTimeAsync(300);
    expect(calls.find(c => c.url.includes('/cosmetics/users?'))).toMatchObject({ fresh: true });
    app.stop();
  });

  it('subscribes to the new active cyex.tv set after a switch', async () => {
    const app = await start();
    const ws = cyex()[0]!;
    ws.open();
    ws.receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    expect(ws.topics()).toContain('set:S1');
    answers[`${API}/channels/twitch/141981764`] = { ...F.CYEX_CHANNEL, active_set_id: 'S2' };
    answers[`${API}/sets/S2`] = { ...F.CYEX_SET, id: 'S2' };
    ws.receive({ op: 'dispatch', d: {} });
    await vi.advanceTimersByTimeAsync(RELOAD_MS[1] + 100);
    const next = cyex().at(-1)!;
    next.open();
    next.receive({ op: 'hello', d: { heartbeat_interval: 20000 } });
    expect(next.topics()).toContain('set:S2');
    app.stop();
  });

  it('fetches the global set again when staff switch it, and on a resync', async () => {
    const app = await start();
    expect(app.index.find('globalOne')).toBeDefined();
    const ws = chatSocket();
    answers[`${API}/sets/global`] = { emotes: [member('G2', 'winterGlobal')] };
    ws.receive({ op: 'dispatch', d: { type: 'global.set_changed', data: { set_id: 'G2', previous_set_id: 'G1' } } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    const global = calls.filter((c) => c.url === `${API}/sets/global`);
    expect(global.at(-1)!.fresh).toBe(true);
    expect(app.index.find('globalOne')).toBeUndefined();
    expect(app.index.find('winterGlobal')?.id).toBe('G2');

    answers[`${API}/sets/global`] = { emotes: [member('G3', 'springGlobal')] };
    ws.receive({ op: 'resync', d: {} });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(app.index.find('springGlobal')?.id).toBe('G3');

    // A failing refetch leaves the set on screen.
    delete answers[`${API}/sets/global`];
    ws.receive({ op: 'dispatch', d: { type: 'global.set_changed', data: {} } });
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
    expect(app.index.find('springGlobal')?.id).toBe('G3');
    app.stop();
  });

  it('opens the chat socket for emotes alone, and none with cyex.tv off', async () => {
    const noLooks = await start({ cosmetics: { ...DEFAULTS.cosmetics, cyextv: false } });
    expect(chatSocket()).toBeDefined();
    noLooks.stop();
    FakeSocket.all = [];
    const off = await start({ cosmetics: { ...DEFAULTS.cosmetics, cyextv: false }, emotes: { ...DEFAULTS.emotes, cyextv: false } });
    for (const s of cyex()) {
      s.open();
      s.receive({ op: 'hello', d: {} });
    }
    expect(cyex().some((s) => s.topics().includes('global'))).toBe(false);
    off.stop();
  });

  it('forgets event emotes when the channel changes', async () => {
    const app = await start();
    document.body.innerHTML = line('222', 'snowy');
    app.process(document.querySelector('[data-a-target="chat-line-message"]')!);
    await app.flushPersonal();
    expect(app.index.find('snowy', '222')).toBeDefined();
    answers[`${API}/channels/twitch/5`] = { ...F.CYEX_CHANNEL, allow_personal_emotes: false };
    (site as { channel: unknown }).channel = async () => ({ platform: 'twitch' as const, id: '5', login: 'other' });
    await app.syncChannel();
    await app.channelLoad;
    expect(app.index.find('snowy', '222')).toBeUndefined();
    app.stop();
  });

  describe('what everyone hears of at once is read after a random wait', () => {
    const holder = (ws: FakeSocket, user: string, ids: string[]) =>
      ws.receive({ op: 'dispatch', d: { type: 'personal.updated', data: { topic: `user:twitch:${user}`, event_set_ids: ids } } });
    const to = (path: string) => calls.filter((c) => c.url === `${API}/${path}`);
    const switched = (ws: FakeSocket) => ws.receive({ op: 'dispatch', d: { type: 'global.set_changed', data: {} } });
    const edited = (ws: FakeSocket) => ws.receive({ op: 'dispatch', d: { type: 'set.emote_added', data: {} } });
    const fresh = evSet('9100', 'Brand New', 1, 'fresh');
    const newer = evSet('9101', 'Newer', 1, 'newest');

    /** An App with these chatters' lines looked up and its live socket open. */
    async function watching(users: string[], deps: Partial<ConstructorParameters<typeof App>[0]> = {}) {
      const app = new App({ site, fetch, settings: DEFAULTS, sockets: factory, ...deps });
      await app.loadGlobals();
      await app.syncChannel();
      await app.channelLoad;
      app.start();
      document.body.innerHTML = users.map((u) => line(u, 'hi')).join('');
      document.querySelectorAll('[data-cyextv-uid]').forEach((l) => app.process(l));
      await app.flushPersonal();
      return { app, ws: chatSocket() };
    }

    it('the global set: not at once, one read for several events, marked out of date meanwhile', async () => {
      const outdated = vi.fn();
      const { app, ws } = await watching([], { outdated });
      const before = to('sets/global').length;
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      for (let i = 0; i < 4; i++) {
        switched(ws);
        await vi.advanceTimersByTimeAsync(500);
      }
      expect(outdated).toHaveBeenCalledWith(`${API}/sets/global`);
      expect(to('sets/global')).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(2500);
      expect(to('sets/global')).toHaveLength(before + 1);
      expect(to('sets/global').at(-1)!.fresh).toBe(true);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(to('sets/global')).toHaveLength(before + 1);
      vi.restoreAllMocks();
      app.stop();
    });

    it('waits as long as the dice say, so two viewers don’t read in the same moment', async () => {
      const { app, ws } = await watching(['222']);
      const random = vi.spyOn(Math, 'random');
      const wait = async (r: number, send: () => void, path: string) => {
        random.mockReturnValue(r);
        const [before, from] = [to(path).length, Date.now()];
        send();
        while (to(path).length === before) await vi.advanceTimersByTimeAsync(100);
        return Date.now() - from;
      };
      answers[`${API}/sets/lookup`] = { sets: [winter, spooky] };
      for (const [send, path] of [[() => switched(ws), 'sets/global'], [() => edited(ws), 'sets/lookup']] as const) {
        const early = await wait(0.1, send, path);
        expect(early).toBeGreaterThanOrEqual(ASK_AGAIN_MS[0]);
        expect((await wait(0.9, send, path)) - early).toBeGreaterThan(3000);
      }
      random.mockRestore();
      app.stop();
    });

    it('a resync reads the global set and the catalog once each, not at once, and covers a switch still waiting', async () => {
      const outdated = vi.fn();
      const { app, ws } = await watching([], { outdated });
      const paths = ['sets/global', 'cosmetics'];
      const reads = () => paths.map((p) => to(p).length);
      const [globals, catalogs] = reads() as [number, number];
      switched(ws);
      for (let i = 0; i < 2; i++) ws.receive({ op: 'resync', d: {} });
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[0] - 10);
      expect(reads()).toEqual([globals, catalogs]);
      // An App that starts inside the wait doesn't take the old answers either.
      for (const p of paths) expect(outdated).toHaveBeenCalledWith(`${API}/${p}`);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(reads()).toEqual([globals + 1, catalogs + 1]);
      expect(paths.map((p) => to(p).at(-1)!.fresh)).toEqual([true, true]);
      ws.receive({ op: 'resync', d: {} });
      app.stop();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(reads()).toEqual([globals + 1, catalogs + 1]);
    });

    it('a failed read of edited event sets is tried again, spread out, by the next App too', async () => {
      // Nothing else fails here, so the tries are this read's.
      const settings = { ...DEFAULTS, emotes: { ...DEFAULTS.emotes, '7tv': false, bttv: false, ffz: false }, cosmetics: { ...DEFAULTS.cosmetics, cyextv: false, '7tv': false, bttv: false, ffz: false } };
      const { app, ws } = await watching(['222'], { settings });
      const random = vi.spyOn(Math, 'random').mockReturnValue(0);
      // Not an answer: the read throws.
      delete answers[`${API}/sets/lookup`];
      edited(ws);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[0]);
      expect(to('sets/lookup')).toHaveLength(1);
      expect(app.known(DEFAULTS)!.eventsStale).toBe(true);
      // The first try again comes after 5 s, give or take a fifth, by the dice.
      await vi.advanceTimersByTimeAsync(3900);
      expect(to('sets/lookup')).toHaveLength(1);
      random.mockReturnValue(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(to('sets/lookup')).toHaveLength(2);
      answers[`${API}/sets/lookup`] = { sets: [evSet('9001', 'Winter Fest', 2, 'snowy', 'later'), spooky] };
      await vi.advanceTimersByTimeAsync(17_900);
      expect(to('sets/lookup')).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(100);
      expect(app.index.find('later', '222')?.event).toBe('Winter Fest');
      await vi.advanceTimersByTimeAsync(300_000);
      expect(to('sets/lookup')).toHaveLength(3);
      random.mockRestore();
      app.stop();
    });

    it('new event sets: several chatters and events are one read, a taken set goes at once', async () => {
      const { app, ws } = await watching(['222', '333']);
      expect(app.index.find('snowy', '222')).toBeDefined();
      answers[`${API}/sets/lookup`] = { sets: [fresh, newer] };
      holder(ws, '222', ['9100']);
      holder(ws, '333', ['9100']);
      holder(ws, '333', ['9101']);
      // What 222 no longer holds is gone before anything is read.
      expect(app.index.find('snowy', '222')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[0] - 10);
      expect(to('sets/lookup')).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
      expect(to('sets/lookup')).toHaveLength(1);
      expect((to('sets/lookup')[0]!.body as { ids: string[] }).ids.sort()).toEqual(['9100', '9101']);
      expect(app.index.find('fresh', '222')?.event).toBe('Brand New');
      expect(app.index.find('newest', '333')?.event).toBe('Newer');
      expect(app.index.find('fresh', '333')).toBeUndefined();
      app.stop();
    });

    it('newer news beats an older read still on its way', async () => {
      let answer: (v: unknown) => void = () => {};
      const slow = (url: string, init?: { fresh?: boolean; body?: unknown }) =>
        url === `${API}/sets/lookup` ? new Promise<unknown>((r) => (answer = r)) : fetch(url, init);
      const { app, ws } = await watching(['222'], { fetch: slow });
      holder(ws, '222', ['9100']);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
      holder(ws, '222', ['9002']);
      expect(app.index.find('boo', '222')).toBeDefined();
      answer({ sets: [fresh] });
      await vi.advanceTimersByTimeAsync(10);
      expect(app.index.find('boo', '222')).toBeDefined();
      expect(app.index.find('fresh', '222')).toBeUndefined();
      app.stop();
    });

    it('your own new set is read at once', async () => {
      const { app, ws } = await watching(['222', '333'], { site: { ...site, self: () => 'u333' } });
      answers[`${API}/sets/lookup`] = { sets: [fresh] };
      holder(ws, '333', ['9100']);
      await vi.advanceTimersByTimeAsync(10);
      expect(to('sets/lookup')).toHaveLength(1);
      expect(app.index.find('fresh', '333')?.event).toBe('Brand New');
      app.stop();
    });

    it('a channel change drops what waited for its chatters, not the global set or event sets', async () => {
      const { app, ws } = await watching(['222']);
      answers[`${API}/sets/lookup`] = { sets: [evSet('9001', 'Winter Fest', 2, 'snowy'), spooky] };
      switched(ws);
      edited(ws);
      holder(ws, '222', ['9100']);
      answers[`${API}/channels/twitch/6`] = { ...F.CYEX_CHANNEL, allow_personal_emotes: true };
      const globals = to('sets/global').length;
      const other = { ...site, channel: async () => ({ platform: 'twitch' as const, id: '6', login: 'third' }) };
      (app as unknown as { deps: { site: unknown } }).deps.site = other;
      await app.syncChannel();
      await app.channelLoad;
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
      expect(to('sets/global')).toHaveLength(globals + 1);
      expect(to('sets/lookup').flatMap((c) => (c.body as { ids: string[] }).ids)).not.toContain('9100');
      expect(to('sets/lookup')).toHaveLength(1);
      expect(app.index.find('fresh', '222')).toBeUndefined();
      app.stop();
    });

    it('a settings change inside the wait: the next App still reads both', async () => {
      const { app, ws } = await watching(['222']);
      answers[`${API}/sets/lookup`] = { sets: [evSet('9001', 'Winter Fest', 2, 'snowy', 'later'), spooky] };
      answers[`${API}/sets/global`] = { emotes: [member('G2', 'winterGlobal')] };
      switched(ws);
      edited(ws);
      const known = app.known(DEFAULTS)!;
      const next = new App({ site, fetch, settings: DEFAULTS, sockets: factory, known });
      app.stop({ keepDrawn: true });
      next.start();
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
      expect(next.index.find('winterGlobal')?.id).toBe('G2');
      expect(next.index.find('later', '222')?.event).toBe('Winter Fest');
      next.stop();
    });

    it('a stopped App reads nothing that was waiting', async () => {
      const { app, ws } = await watching(['222']);
      switched(ws);
      edited(ws);
      holder(ws, '222', ['9100']);
      const before = calls.length;
      app.stop();
      await vi.advanceTimersByTimeAsync(20_000);
      expect(calls).toHaveLength(before);
    });

    it('a failed lookup is not asked again at once, and what was here stays', async () => {
      let down = false;
      const failing = async (url: string, init?: { fresh?: boolean; body?: unknown }) => {
        const got = await fetch(url, init);
        if (down && url === `${API}/personal-sets/lookup`) throw new Error('timeout');
        return got;
      };
      const { app } = await watching(['111'], { fetch: failing });
      const lookups = () => to('personal-sets/lookup').length;
      down = true;
      await vi.advanceTimersByTimeAsync(20 * 60_000);
      const before = lookups();
      app.process(document.querySelector('[data-cyextv-uid="111"]')!);
      await vi.advanceTimersByTimeAsync(2000);
      expect(lookups()).toBe(before + 1);
      // They write again right away: nothing goes out for a few seconds.
      app.process(document.querySelector('[data-cyextv-uid="111"]')!);
      await vi.advanceTimersByTimeAsync(LOOKUP_HELD_MS[0] - 2000);
      expect(lookups()).toBe(before + 1);
      expect(app.index.find('mine', '111')?.id).toBe('P1');
      down = false;
      await vi.advanceTimersByTimeAsync(LOOKUP_HELD_MS[1]);
      expect(lookups()).toBe(before + 2);
      app.stop();
    });

    it('a failed read of new event sets brings them with the next lookup, not at once', async () => {
      const { app, ws } = await watching(['222']);
      const lookups = () => to('personal-sets/lookup').length;
      // Not an answer: the read throws.
      delete answers[`${API}/sets/lookup`];
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      holder(ws, '222', ['9001', '9100']);
      await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS[1]);
      vi.restoreAllMocks();
      expect(app.index.find('snowy', '222')).toBeDefined();
      const before = lookups();
      app.process(document.querySelector('[data-cyextv-uid="222"]')!);
      // The read failed at most 4 s ago (the wait was 2 to 6 s): nothing goes out yet.
      await vi.advanceTimersByTimeAsync(LOOKUP_HELD_MS[0] - 4000);
      expect(lookups()).toBe(before);
      await vi.advanceTimersByTimeAsync(LOOKUP_HELD_MS[1]);
      expect(lookups()).toBe(before + 1);
      app.stop();
    });
  });
});
