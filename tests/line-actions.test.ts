// @vitest-environment jsdom
// Reply, pin and the mod buttons on one chat line: where reply stands, that nothing overlaps, and
// that an action never shows twice.
import { afterEach, describe, expect, it } from 'vitest';
import { lastRow, REPLY_SIZE, replySpot, type Box } from '../src/features/actions/reply-place';
import { modCss } from '../src/features/moderation/style';
import { lineCss } from '../src/features/looks/lines';
import { DEFAULTS, type ModButton } from '../src/settings';

/** Like the browser's DOMRect: the numbers are getters of its class, not fields that can be spread. */
class Rect implements Box {
  constructor(private v: [number, number, number, number]) {}
  get left() { return this.v[0]; }
  get top() { return this.v[1]; }
  get right() { return this.v[2]; }
  get bottom() { return this.v[3]; }
}
const rect = (left: number, top: number, right: number, bottom: number) => new Rect([left, top, right, bottom]);
/** The pin in the corner of a line 340 px wide. */
const PIN = rect(314, 3, 338, 27);
const hits = (a: { x: number; y: number }, b: Box) => a.x < b.right && a.x + REPLY_SIZE > b.left && a.y < b.bottom && a.y + REPLY_SIZE > b.top;

describe('where the reply button stands', () => {
  it('right after the last word, level with its row', () => {
    expect(replySpot([rect(80, 6, 200, 23)], PIN, true)).toEqual({ x: 204, y: 2.5, inCorner: false });
    // Two rows: after the end of the second, however far the first one reaches.
    expect(replySpot([rect(80, 6, 312, 23), rect(20, 26, 90, 43)], PIN, true)).toEqual({ x: 94, y: 22.5, inCorner: false });
  });

  it('beside the pin when the last row has no room left, without touching it', () => {
    const spot = replySpot([rect(80, 6, 312, 23), rect(20, 26, 300, 43)], PIN, true);
    expect(spot).toEqual({ x: 288, y: 3, inCorner: true });
    expect(hits(spot, PIN)).toBe(false);
  });

  it('never overlaps the pin or leaves the line, wherever the text ends', () => {
    for (let end = 1; end <= 400; end++) {
      for (const rows of [[rect(0, 6, end, 23)], [rect(0, 6, 312, 23), rect(0, 26, end, 43)], [rect(0, 4, end, 32)]]) {
        for (const pinned of [true, false]) {
          const spot = replySpot(rows, PIN, pinned);
          if (pinned) expect(hits(spot, PIN)).toBe(false);
          expect(spot.x + REPLY_SIZE).toBeLessThanOrEqual(338);
          expect(Number.isFinite(spot.x) && Number.isFinite(spot.y)).toBe(true);
        }
      }
    }
  });

  it('takes the corner itself without a pin, and mirrors for right-to-left pages', () => {
    expect(replySpot([rect(0, 6, 330, 23)], PIN, false)).toEqual({ x: 314, y: 3, inCorner: true });
    const left = rect(2, 3, 26, 27);
    expect(replySpot([rect(100, 6, 330, 23)], left, true, true)).toEqual({ x: 72, y: 2.5, inCorner: false });
    expect(replySpot([rect(30, 6, 330, 23)], left, true, true)).toEqual({ x: 28, y: 3, inCorner: true });
  });

  it('counts a tall emote on the row, and copes with nothing drawn', () => {
    expect(lastRow([rect(80, 12, 120, 29), rect(124, 4, 152, 32), rect(156, 12, 170, 29)])).toEqual({ left: 80, right: 170, middle: 18 });
    expect(lastRow([rect(5, 5, 5, 20)])).toBeNull();
    expect(replySpot([], PIN, true).inCorner).toBe(true);
  });
});

describe('one button per action', () => {
  const icon = (label: string) => `<div><div><div><button class="mod-icon" aria-label="${label}"></button></div></div></div>`;
  const EN = ['Ban nora', 'Timeout nora', 'Warn nora', 'Delete message'];
  const DE = ['nora bannen', 'nora auszeiten', 'nora verwarnen', 'Nachricht löschen'];
  /** The site's own buttons still shown on a line with ours. */
  function shown(buttons: ModButton[], labels: string[], { lang = 'en-US', ours = true } = {}): string[] {
    document.documentElement.lang = lang;
    document.head.innerHTML = `<style>${modCss({ ...DEFAULTS.mod, buttons })}</style>`;
    document.body.innerHTML = `<div data-a-target="chat-line-message"${ours ? ' data-cyextv-modded' : ''}><div><div class="icons">${labels.map(icon).join('')}</div><span>nora</span></div></div>`;
    return [...document.querySelectorAll<HTMLElement>('.mod-icon')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.getAttribute('aria-label')!);
  }
  afterEach(() => {
    document.documentElement.removeAttribute('lang');
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('hides Twitch’s own for each action we show, and keeps the rest', () => {
    expect(shown(['delete', 'timeout', 'ban'], EN)).toEqual(['Warn nora']);
    expect(shown(['timeout'], EN)).toEqual(['Ban nora', 'Warn nora', 'Delete message']);
    expect(shown(['delete', 'timeout', 'ban', 'warn'], EN)).toEqual([]);
    // Unban stands where Ban was: it stays unless we show it too.
    expect(shown(['delete', 'timeout', 'ban'], ['Unban nora', 'Timeout nora', 'Warn nora'])).toEqual(['Unban nora', 'Warn nora']);
    expect(shown(['unban'], ['Unban nora'])).toEqual([]);
  });

  it('keeps all of Twitch’s where ours aren’t: no buttons picked, or a line without them', () => {
    expect(shown([], EN)).toEqual(EN);
    expect(shown(['pin'], EN)).toEqual(EN);
    expect(shown(['delete', 'timeout', 'ban', 'warn'], EN, { ours: false })).toEqual(EN);
  });

  it('works in other languages, and never takes an Unban for a Ban', () => {
    expect(shown(['delete', 'timeout', 'ban'], DE, { lang: 'de' })).toEqual(['nora verwarnen']);
    expect(shown(['delete', 'timeout', 'ban'], ['Bann von nora aufheben', 'nora auszeiten', 'nora verwarnen'], { lang: 'de' })).toEqual(['Bann von nora aufheben', 'nora verwarnen']);
  });

  it('can’t be made to hide a chatter: names like “ban” stay on Kick', () => {
    document.head.innerHTML = `<style>${modCss({ ...DEFAULTS.mod, buttons: ['timeout', 'ban'] })}</style>`;
    document.body.innerHTML = '<div id="chatroom-messages"><div data-index="0" data-cyextv-modded><button title="ban" data-prevent-expand="true">ban</button><button aria-label="Ban"></button><button aria-label="Timeout"></button><button class="cyextv-mod-btn" aria-label="Ban"></button><button aria-label="Delete"></button></div></div>';
    const seen = [...document.querySelectorAll('button')].map((b) => getComputedStyle(b).display !== 'none');
    expect(seen).toEqual([true, false, false, true, true]);
  });

  it('gives the pin the reply button’s shape and hides Twitch’s own pin bubble', () => {
    const css = modCss({ ...DEFAULTS.mod, buttons: ['pin'] });
    expect(css).toContain('.cyextv-mod-btn[data-cyextv-pin]{margin:0;border-radius:var(--cx-r-i)');
    document.head.innerHTML = `<style>${css}</style>`;
    document.body.innerHTML = '<div data-a-target="chat-line-message" data-cyextv-pinnable><div class="chat-line__pin-icon"><button aria-label="Pin this message"></button></div></div>';
    expect(getComputedStyle(document.querySelector('.chat-line__pin-icon')!).visibility).toBe('hidden');
  });

  it('keeps the pin inside the box the site colours on hover', () => {
    const css = modCss({ ...DEFAULTS.mod, buttons: ['pin'] });
    document.head.innerHTML = `<style>${css}</style>`;
    document.body.innerHTML = '<div id="chatroom-messages"><div data-index="0" data-cyextv-pinnable><div class="cyextv-context"><div></div></div><div id="row"><div id="box"></div></div></div></div>';
    const end = (id: string) => getComputedStyle(document.getElementById(id)!).getPropertyValue('padding-inline-end');
    // Kick: the room for it is in the coloured box, not beside it.
    expect([end('row'), end('box')]).toEqual(['', '26px']);
    // Twitch: the line keeps 30px, its box goes on 24px into them, and the pin starts 6px from the edge.
    expect(css).toContain('[data-cyextv-pinnable]{padding-inline-end:30px}');
    expect(css).toContain('.chat-line__message-highlight{inset-inline-end:-24px!important}');
    expect(css).toContain('min(calc(50% - 12px),3px);inset-inline-end:6px}');
  });

  it('makes a message inside a Twitch notice a block, so nothing is drawn under it, and leaves it untinted', () => {
    document.head.innerHTML = `<style>.chat-line--inline{display:inline}${modCss({ ...DEFAULTS.mod, buttons: ['pin'] })}</style>`;
    const line = '<div class="chat-line--inline" data-a-target="chat-line-message" data-cyextv-pinnable data-cyextv-odd></div>';
    document.body.innerHTML = `<div data-cyextv-notice="">${line}</div>${line}`;
    const [inside, outside] = [...document.querySelectorAll('.chat-line--inline')] as [Element, Element];
    expect([getComputedStyle(inside).display, getComputedStyle(outside).display]).toEqual(['block', 'inline']);
    const sel = /([^{}]*\[data-cyextv-odd\][^{}]*)\{/.exec(lineCss('[data-a-target="chat-line-message"]', DEFAULTS.chat))![1]!;
    expect([inside.matches(sel), outside.matches(sel)]).toEqual([false, true]);
  });
});
