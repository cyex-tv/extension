// @vitest-environment jsdom
// Tab in a box that behaves like Twitch's: a word that names one of Twitch's own emotes becomes an
// emote element, with only the space after it left as text. The cycle has to go on from there.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { EmoteIndex } from '../src/chat/index';
import { tabComplete } from '../src/features/composer/tab';
import type { Feature, FeatureContext } from '../src/features/types';
import type { Emote } from '../src/providers/types';
import { listenInsert } from '../src/main/insert';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';

type Leaf = { type: 'text'; text: string } | { type: 'emote'; emoteName: string };
type Point = { path: number[]; offset: number };

const emote = (name: string): Emote => ({ provider: '7tv', id: name, name, zeroWidth: false, animated: false, images: [{ scale: 1, url: `https://cdn.7tv.app/emote/${name}/1x.webp`, width: 32, height: 32 }] });

/** One line of Twitch's editor: `own` are the names it draws itself. */
function twitchBox(own: string[]) {
  document.body.innerHTML = '<div data-a-target="chat-input" data-slate-editor="true" contenteditable="true" tabindex="0"></div><button>next</button>';
  const box = document.querySelector<HTMLElement>('[data-a-target="chat-input"]')!;
  let nodes: Leaf[] = [{ type: 'text', text: '' }];
  let sel: { anchor: Point; focus: Point } | null = null;
  const textAt = (i: number) => nodes[i] as { type: 'text'; text: string };
  const put = (i: number, offset: number) => (sel = { anchor: { path: [0, i], offset }, focus: { path: [0, i], offset } });
  const draw = () => {
    box.replaceChildren(...nodes.map((n) => {
      const el = document.createElement('span');
      if (n.type === 'emote') {
        el.dataset.aTarget = 'wysiwyg-chat-input-emote';
        el.setAttribute('aria-label', n.emoteName);
      } else {
        el.dataset.slateNode = 'text';
        el.append(Object.assign(document.createElement('span'), { textContent: n.text }));
      }
      return el;
    }));
    const { path, offset } = sel!.focus;
    const node = box.children[path[1]!]!.firstElementChild!.firstChild;
    if (node) document.getSelection()!.collapse(node, offset);
  };
  const editor = {
    get children() { return [{ type: 'paragraph', children: nodes }]; },
    get selection() { return sel; },
    select(t: unknown) { sel = 'anchor' in (t as object) ? (t as typeof sel) : { anchor: t as Point, focus: t as Point }; },
    start: () => ({ path: [0, 0], offset: 0 }),
    end: () => ({ path: [0, nodes.length - 1], offset: textAt(nodes.length - 1).text.length }),
    string: () => nodes.map((n) => (n.type === 'text' ? n.text : '')).join(''),
    delete(o: { distance: number }) {
      const { path, offset } = sel!.focus;
      const t = textAt(path[1]!);
      const from = Math.max(0, offset - o.distance);
      t.text = t.text.slice(0, from) + t.text.slice(offset);
      put(path[1]!, from);
    },
    deleteFragment() {
      const { anchor: a, focus: b } = sel!;
      const [i, j] = [a.path[1]!, b.path[1]!];
      const joined = textAt(i).text.slice(0, a.offset) + textAt(j).text.slice(b.offset);
      nodes.splice(i, j - i + 1, { type: 'text', text: joined });
      put(i, a.offset);
    },
    insertText(text: string) {
      const { path, offset } = sel!.focus;
      const i = path[1]!;
      const t = textAt(i);
      t.text = t.text.slice(0, offset) + text + t.text.slice(offset);
      put(i, offset + text.length);
      const m = /(^|.*\s)(\S+) $/.exec(t.text);
      if (m && own.includes(m[2]!)) {
        nodes.splice(i, 1, { type: 'text', text: m[1]! }, { type: 'emote', emoteName: m[2]! }, { type: 'text', text: ' ' });
        put(i + 2, 1);
      }
      draw();
    },
  };
  Object.assign(box, { __reactFiber$x: { memoizedProps: { editor }, return: null } });
  return { box, editor, says: () => nodes.map((n) => (n.type === 'text' ? n.text : `<${n.emoteName}>`)).join('') };
}

let f: Feature;
let stop: () => void;
beforeEach(() => {
  f = tabComplete();
  stop = listenInsert(document);
  const index = new EmoteIndex(DEFAULTS.order);
  index.setSets([{ provider: '7tv', scope: 'channel', emotes: ['LUA', 'LUB', 'LUC'].map(emote) }]);
  f.start!({ doc: document, site: twitch, settings: DEFAULTS, index, channel: () => ({ id: '1', login: 'x' }), now: () => 0, local: null } as unknown as FeatureContext);
});
afterEach(() => {
  f.stop?.();
  stop();
});

/** True when the key stayed in the box (the browser doesn't move the focus on). */
const tab = (box: HTMLElement, shiftKey = false) => !box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true, shiftKey }));

it.each([[[]], [['LUB']], [['LUA', 'LUC']], [['LUA', 'LUB', 'LUC']]])('goes round without end when Twitch has %j itself', (own) => {
  const { box, editor, says } = twitchBox(own);
  editor.select(editor.end());
  editor.insertText('hey LU');
  const shown = (n: string) => (own.includes(n as never) ? `hey <${n}> ` : `hey ${n} `);
  for (let i = 0; i < 20; i++) {
    expect(tab(box)).toBe(true);
    expect(says()).toBe(shown(['LUA', 'LUB', 'LUC'][i % 3]!));
  }
  for (let i = 18; i > 0; i--) {
    expect(tab(box, true)).toBe(true);
    expect(says()).toBe(shown(['LUA', 'LUB', 'LUC'][i % 3]!));
  }
});

it('keeps Tab in the box while the editor is still redrawing, and goes on right after', async () => {
  const { box, editor, says } = twitchBox([]);
  editor.select(editor.end());
  editor.insertText('LU');
  tab(box);
  const s = document.getSelection()!;
  const [node, offset] = [s.anchorNode!, s.anchorOffset];
  s.removeAllRanges();
  expect(tab(box)).toBe(true);
  expect(says()).toBe('LUA ');
  s.collapse(node, offset);
  await new Promise((r) => requestAnimationFrame(r));
  expect(says()).toBe('LUB ');
});
