// @vitest-environment jsdom
// What is kept on this device and couldn't be written: every place over Twitch and Kick says it in the same words.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadLists, makeLists } from '../src/features/composer/lists';
import { quickReplies } from '../src/features/composer/quick';
import { setAlias } from '../src/features/emotes/aliases';
import { NotesStore } from '../src/features/people/notes';
import { buildNotes } from '../src/features/people/notes-card';
import type { FeatureContext } from '../src/features/types';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import { NOT_SAVED } from '../src/ui/not-saved';

const full = (stored: Record<string, unknown> = {}): ExtStorageArea => ({ get: async (k) => (typeof k === 'string' && k in stored ? { [k]: stored[k] } : {}), set: async () => { throw new Error('full'); } });
const said = () => [...document.querySelectorAll('.cyextv-toast')].map((t) => t.textContent);

beforeEach(() => {
  document.body.innerHTML = '<div class="chat-input"><div data-a-target="chat-input" role="textbox" contenteditable="true">gg</div><div><button data-a-target="emote-picker-button">e</button></div></div>';
});
afterEach(() => {
  document.body.innerHTML = '';
});

it('quick replies: saving one and removing one', async () => {
  const lists = makeLists();
  await loadLists(lists, full({ quickReplies: ['hello'] }));
  const f = quickReplies(lists);
  f.start!({ doc: document, site: twitch, settings: DEFAULTS } as unknown as FeatureContext);
  document.querySelector<HTMLButtonElement>('.cyextv-qr-btn')!.click();
  const root = () => document.getElementById('cyextv-quick-replies')!.shadowRoot!;
  for (const sel of ['.btn', '.x']) {
    document.querySelector('.cyextv-toast')?.remove();
    root().querySelector<HTMLButtonElement>(sel)!.click();
    await vi.waitFor(() => expect(said()).toEqual([NOT_SAVED]));
    expect(lists.quickReplies.list()).toEqual(['hello']);
  }
  f.stop!();
});

it('your name for an emote', async () => {
  const lists = makeLists();
  await loadLists(lists, full());
  await setAlias(lists, { provider: '7tv', id: '01GGYKJE2R0001Y933X6Y8JDA0', name: 'KEKW' }, 'lol');
  expect(said()).toEqual([NOT_SAVED]);
});

it('a nickname or note on the user card; nothing is said when it was saved', async () => {
  const store = new NotesStore();
  const type = (value: string) => {
    const nick = buildNotes(document, 'twitch', 'nora', store).querySelector<HTMLInputElement>('input[type="text"]')!;
    nick.value = value;
    nick.dispatchEvent(new Event('change'));
  };
  type('N');
  await vi.waitFor(() => expect(store.get('twitch', 'nora')?.nick).toBe('N'));
  expect(said()).toEqual([]);
  await store.load(full());
  type('No');
  await vi.waitFor(() => expect(said()).toEqual([NOT_SAVED]));
});
