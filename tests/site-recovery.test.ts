// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kick } from '../src/sites/kick';
import { twitch } from '../src/sites/twitch';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
  history.replaceState(null, '', '/');
});

describe('Kick channel resolution', () => {
  const response = (id: number) => ({ ok: true, json: async () => ({ user_id: id }) });

  it('shares a slow lookup across message batches and ignores a response from a previous page', async () => {
    history.replaceState(null, '', '/popout/first_chat/chat');
    let finish!: (res: ReturnType<typeof response>) => void;
    const slow = new Promise<ReturnType<typeof response>>((resolve) => { finish = resolve; });
    const fetch = vi.fn().mockReturnValueOnce(slow).mockResolvedValue(response(222));
    vi.stubGlobal('fetch', fetch);
    const a = kick.channel();
    const b = kick.channel();
    history.replaceState(null, '', '/second_chat');
    const next = await kick.channel();
    finish(response(111));
    expect(await a).toBeNull();
    expect(await b).toBeNull();
    expect(next).toEqual({ platform: 'kick', login: 'second_chat', id: '222' });
    expect(await kick.channel()).toEqual(next);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v2/channels/first_chat');
  });

  it.each(['HTTP error', 'timeout'])('retries a transient %s without retrying on every message', async (failure) => {
    vi.useFakeTimers();
    history.replaceState(null, '', failure === 'timeout' ? '/timeout_room' : '/busy_room');
    const fetch = vi.fn();
    if (failure === 'timeout') fetch.mockRejectedValueOnce(new Error('timed out'));
    else fetch.mockResolvedValueOnce({ ok: false });
    vi.stubGlobal('fetch', fetch.mockResolvedValue(response(333)));
    expect(await kick.channel()).toBeNull();
    expect(await kick.channel()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30000);
    expect((await kick.channel())?.id).toBe('333');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('site adapter fallbacks', () => {
  it('keeps the Kick input, picker slot and send button in the same visible layout', () => {
    const room = '<div><textarea id="message-input"></textarea></div><div class="slot"></div><button id="send-message-button"></button>';
    document.body.innerHTML = `<section hidden>${room}</section><section>${room}</section>`;
    const [phone, desktop] = document.querySelectorAll('section');
    for (const layout of [desktop!, phone!]) {
      phone!.hidden = layout !== phone;
      desktop!.hidden = layout !== desktop;
      expect(kick.chatInput(document)).toBe(layout.querySelector('textarea'));
      expect(kick.inputButtonSlot(document)).toBe(layout.querySelector('.slot'));
      expect(kick.sendButton(document)).toBe(layout.querySelector('button'));
    }
    phone!.hidden = true;
    expect(kick.chatInput(document)).toBeNull();
    expect(kick.sendButton(document)).toBeNull();
  });

  it.each([kick, twitch])('keeps a lone navigation item inside the $platform bar', (site) => {
    document.body.innerHTML = '<main><nav><div><button data-testid="login" data-a-target="login-button"></button></div></nav></main>';
    expect(site.menuSlot(document)?.parent).toBe(document.querySelector('nav'));
  });

  it('treats a malformed Twitch login cookie as unknown', () => {
    document.cookie = 'login=%ZZ';
    try {
      expect(twitch.self(document)).toBeNull();
    } finally {
      document.cookie = 'login=; max-age=0';
    }
  });
});
