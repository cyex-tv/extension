// @vitest-environment jsdom
// Kick and Twitch draw chat with React, which updates and removes the very text nodes it made.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { swap, dropParts, unswap } from '../src/chat/text';
import { renderEmotes } from '../src/chat/render';
import { linkMentions, wrapMentions } from '../src/features/lines/messages';
import { App } from '../src/content/app';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import type { Emote } from '../src/providers/types';

const EMOTE = { id: '1', name: 'Hydra', provider: '7tv', animated: false, zeroWidth: false, images: [{ url: 'https://cdn.7tv.app/emote/1/1x.webp', scale: 1, width: 28, height: 28 }] } as unknown as Emote;
const find = (name: string) => (name === 'Hydra' ? EMOTE : undefined);
const opts = { animations: 'on', tooltips: false } as const;

/** A line whose text sits between other elements, as React keeps it: three nodes of its own. */
function line(text: string) {
  document.body.innerHTML = '<span id="body"><b>a</b><b>z</b></span>';
  const body = document.getElementById('body')!;
  const node = document.createTextNode(text);
  body.insertBefore(node, body.lastChild);
  return { body, node };
}

const REWRITES: [string, (body: Element) => void][] = [
  ['emotes', (b) => void renderEmotes(b, find as never, '', opts)],
  ['mention colors', (b) => wrapMentions(b, 'a')],
  ['mention buttons', (b) => linkMentions(b)],
  ['all of them', (b) => (renderEmotes(b, find as never, '', opts), wrapMentions(b, 'a'), linkMentions(b))],
];

describe('the site’s own text nodes', () => {
  for (const [name, rewrite] of REWRITES) {
    it(`stay in place under ${name}, so the site can remove and update them`, () => {
      const { body, node } = line('hi @nora Hydra there');
      rewrite(body);
      expect(body.children.length).toBeGreaterThan(2);
      expect(node.parentNode).toBe(body);
      const before = document.createElement('i');
      expect(() => body.insertBefore(before, node)).not.toThrow();
      expect(() => body.removeChild(node)).not.toThrow();
      dropParts(node);
      expect(body.innerHTML).toBe('<b>a</b><i></i><b>z</b>');
    });
  }

  it('get their words back once ours are taken out', () => {
    const { body, node } = line('hi @nora Hydra there');
    renderEmotes(body, find as never, '', opts);
    wrapMentions(body, 'a');
    unswap(body.querySelector('.cyextv-emote')!, 'Hydra');
    expect(node.data).toBe('');
    unswap(body.querySelector('[data-cyextv-mn]')!, '@nora');
    expect(node.data).toBe('hi @nora Hydra there');
    expect(body.childNodes).toHaveLength(3);
  });

  it('leaves an element that stands in for nothing alone', () => {
    document.body.innerHTML = '<p><u>x</u></p>';
    swap(document.querySelector('u')!, 'y');
    expect(document.body.innerHTML).toBe('<p>y</p>');
    expect(dropParts(document.body)).toBe(false);
  });
});

describe('a line the site changes later', () => {
  const settle = () => new Promise((r) => setTimeout(r, 60));
  beforeEach(() => {
    document.body.innerHTML = '<div class="chat-scrollable-area__message-container"></div>';
  });

  async function chat() {
    const set = { provider: '7tv', scope: 'global', emotes: [EMOTE] };
    const app = new App({ doc: document, settings: DEFAULTS, site: twitch, fetch: async () => null });
    (app as unknown as { globals: Map<string, unknown> }).globals.set('7tv', set);
    (app as unknown as { rebuild(): void }).rebuild();
    app.start();
    const list = document.querySelector('.chat-scrollable-area__message-container')!;
    const row = document.createElement('div');
    row.className = 'chat-line__message';
    row.dataset.aTarget = 'chat-line-message';
    row.innerHTML = '<span class="chat-author__display-name">Nora</span><span data-a-target="chat-line-message-body"><b></b><b></b></span>';
    const body = row.querySelector('[data-a-target="chat-line-message-body"]')!;
    const node = document.createTextNode('hey Hydra you');
    body.insertBefore(node, body.lastChild);
    list.append(row);
    await vi.waitFor(() => expect(body.querySelector('.cyextv-emote')).not.toBeNull());
    return { app, body, node };
  }

  it('shows the new words, with their emotes, and none of the old ones', async () => {
    const { app, body, node } = await chat();
    node.nodeValue = 'now Hydra Hydra';
    await vi.waitFor(() => expect(body.querySelectorAll('.cyextv-emote')).toHaveLength(2));
    expect(body.textContent).toBe('now  ');
    app.stop();
  });

  it('shows nothing of words the site took out', async () => {
    const { app, body, node } = await chat();
    body.removeChild(node);
    await settle();
    expect(body.innerHTML).toBe('<b></b><b></b>');
    app.stop();
  });
});

describe('a provider that didn’t answer', () => {
  it('is asked again on its own, and at once when the connection is back', async () => {
    vi.useFakeTimers();
    try {
      let down = true;
      const asked: string[] = [];
      const app = new App({ doc: document, settings: DEFAULTS, site: twitch, now: () => Date.now(), fetch: async (url: string) => {
        asked.push(url);
        if (down) throw new Error('offline');
        return null;
      } });
      app.start();
      await app.loadGlobals();
      const first = asked.length;
      await vi.advanceTimersByTimeAsync(6_100);
      const each = asked.length - first; // The providers' sets; badge lists have a beat of their own.
      expect(each).toBeGreaterThanOrEqual(4);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(asked.length).toBe(first + each);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(10);
      expect(asked.length).toBe(first + each * 2);
      app.stop();
      down = false;
      await vi.advanceTimersByTimeAsync(900_000);
      expect(asked.length).toBe(first + each * 2);
    } finally {
      vi.useRealTimers();
    }
  });
});
