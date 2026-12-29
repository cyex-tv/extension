import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFetcher, FRESH_MS } from '../src/background/fetcher';
import { EmoteIndex } from '../src/chat';
import { emoteChange } from '../src/features/emotes/changes';
import { LiveSocket, MAX_DELAY, type SocketLike } from '../src/live/socket';
import { ChannelLive, RELOAD_MS } from '../src/live/sources';
import { CosmeticsLive } from '../src/live/cosmetics';
import { allowsPersonal, channelModifiers, cyextv, eventSetsById, set } from '../src/providers/cyextv';
import type { FetchJson } from '../src/providers/types';

const url = 'https://api.cyex.tv/v1/sets/global';
const json = (data: unknown) => Response.json(data, { headers: { etag: '"one"' } });

describe('shared background reads', () => {
  it('shares a missing channel across its three settings reads and checks again after 30 seconds', async () => {
    let now = 0;
    const fetch = vi.fn(async () => new Response(null, { status: 404 }));
    const handle = createFetcher(fetch, () => now);
    const read: FetchJson = async (url, opts) => {
      const result = await handle({ url, ...opts });
      return result.ok ? result.data : null;
    };
    await cyextv.channel(read, 'twitch', '7');
    expect(await allowsPersonal(read, 'twitch', '7')).toBe(true);
    expect(await channelModifiers(read, 'twitch', '7')).toBe('all');
    expect(fetch).toHaveBeenCalledTimes(1);
    now = 30_000;
    await cyextv.channel(read, 'twitch', '7');
    await cyextv.channel(read, 'twitch', '7', true);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('loads the same channel once across simultaneous tabs and revalidates once', async () => {
    let now = 0;
    const fetch = vi.fn(async (address: string, init?: RequestInit) => {
      if (new Headers(init?.headers).has('if-none-match')) return new Response(null, { status: 304 });
      return json(address.includes('channels/') ? { active_set_id: 'set' } : { emotes: [] });
    });
    const handle = createFetcher(fetch as typeof globalThis.fetch, () => now);
    const read: FetchJson = async (url, opts) => {
      const result = await handle({ url, ...opts });
      return result.ok ? result.data : null;
    };
    const open = () => cyextv.channel(read, 'twitch', '7');
    await Promise.all([open(), open()]);
    expect(fetch).toHaveBeenCalledTimes(2);
    now = FRESH_MS + 1;
    expect((await Promise.all([open(), open()])).map((s) => s.setId)).toEqual(['set', 'set']);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('releases failed requests, and a confirmed deletion evicts the old cached set', async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(json([1]))
      .mockResolvedValueOnce(new Response(null, { status: 404 })).mockRejectedValue(new Error('offline'));
    const handle = createFetcher(fetch);
    await Promise.all([handle({ url }), handle({ url })]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await handle({ url })).toEqual({ ok: true, data: [1] });
    expect(await handle({ url, fresh: true })).toEqual({ ok: true, data: null });
    expect(await handle({ url })).not.toEqual({ ok: true, data: [1] });
  });

  it('does not let a slower initial request overwrite a newer live refresh', async () => {
    let release!: (value: Response) => void;
    const first = new Promise<Response>((resolve) => { release = resolve; });
    const handle = createFetcher(vi.fn().mockReturnValueOnce(first).mockResolvedValueOnce(json(2)));
    const original = handle({ url });
    await handle({ url, fresh: true });
    release(json(1));
    await original;
    expect(await handle({ url })).toEqual({ ok: true, data: 2 });
  });
});

it('refreshes every held event set across multiple lookup batches', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => String(i));
  const asked: string[] = [];
  await eventSetsById(async (_url, opts) => {
    asked.push(...(opts?.body as { ids: string[] }).ids);
    return { sets: [] };
  }, ids);
  expect(asked).toEqual(ids);
});

it('distinguishes a broken lookup response from a list of removed event sets', async () => {
  await expect(eventSetsById(async () => ({}), ['1'])).rejects.toThrow();
});

function aliases(...names: string[]) {
  return set({ emotes: names.map((name) => ({
    name, zero_width: true, emote: { id: '123', host: 'https://cdn.cyex.tv/emotes/123',
      files: [{ name: '1x.webp', format: 'WEBP', width: 32, height: 32 }] },
  })) }, 'channel');
}

it('keeps aliases independently, including changes to a non-final name', () => {
  const before = aliases('First', 'Keep');
  const index = new EmoteIndex(['cyextv']);
  index.setSets([before]);
  expect(index.find('First')?.zeroWidth).toBe(true);
  expect(emoteChange(before, aliases('Keep', 'First'))).toBeNull();
  expect(emoteChange(before, aliases('Keep'))?.removed).toEqual(['First']);
  expect(emoteChange(before, aliases('New', 'Keep'))?.renamed).toEqual([['First', 'New']]);
  expect(emoteChange(before, aliases('Extra', 'First', 'Keep'))?.added).toEqual(['Extra']);
  index.setSets([aliases('Keep')]);
  expect(index.find('First')).toBeUndefined();
  expect(index.find('Keep')?.id).toBe('123');
});

afterEach(() => vi.useRealTimers());

it('honours the deployment delay, resyncs both connections and avoids duplicate user subscriptions', () => {
  vi.useFakeTimers();
  const sockets: SocketLike[] = [];
  const send = vi.fn();
  const factory = () => {
    const ws: SocketLike = { readyState: 1, send, close() { this.onclose?.({}); }, onopen: null, onclose: null, onerror: null, onmessage: null };
    sockets.push(ws);
    return ws;
  };
  const changed = vi.fn();
  const resync = vi.fn();
  const channel = new ChannelLive(factory);
  channel.watch({ platform: 'kick', channelId: '5', cyextv: true, seventv: false }, changed);
  const looks = new CosmeticsLive('kick', { event() {}, resync }, factory);
  looks.start();
  looks.watchUsers(['42']);
  const hello = (ws: SocketLike) => {
    ws.onopen?.({});
    ws.onmessage?.({ data: JSON.stringify({ op: 'hello', d: { heartbeat_interval: 20000 } }) });
  };
  sockets.forEach(hello);
  vi.advanceTimersByTime(300);
  expect(send.mock.calls.filter(([s]) => s.includes('user:kick:42'))).toHaveLength(1);
  for (const ws of sockets) ws.onmessage?.({ data: JSON.stringify({ op: 'reconnect', d: { retry_in_ms: 12000 } }) });
  vi.advanceTimersByTime(11999);
  expect(sockets).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(sockets).toHaveLength(4);
  sockets.slice(2).forEach(hello);
  vi.advanceTimersByTime(RELOAD_MS[1]);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(resync).toHaveBeenCalledTimes(1);
  channel.stop();
  looks.stop();
});

it('caps jitter and backs off even when the server opens and drops immediately', () => {
  expect(LiveSocket.delay(20, () => 0.99)).toBeLessThanOrEqual(MAX_DELAY);
  vi.useFakeTimers();
  const sockets: SocketLike[] = [];
  const client = new LiveSocket('wss://example.invalid', { open() {}, frame() {} }, () => {
    const ws: SocketLike = { readyState: 1, send() {}, close() {}, onopen: null, onclose: null, onerror: null, onmessage: null };
    sockets.push(ws);
    return ws;
  }, () => 0.5);
  client.start();
  for (const wait of [1000, 2000, 4000]) {
    const ws = sockets.at(-1)!;
    ws.onopen?.({});
    ws.onclose?.({});
    vi.advanceTimersByTime(wait - 1);
    expect(sockets.at(-1)).toBe(ws);
    vi.advanceTimersByTime(1);
    expect(sockets.at(-1)).not.toBe(ws);
  }
  client.stop();
});
