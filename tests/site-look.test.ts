// @vitest-environment jsdom
// What we draw on Twitch and Kick: one set of colours and corners, one look for the buttons by the
// message box and for the short notes, readable in both themes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actionsCss } from '../src/features/actions/row';
import { openPopover } from '../src/features/composer/popover';
import { count } from '../src/features/people/card-data';
import { LAYER_CSS } from '../src/features/people/card-header';
import { HOVER_MS, linkPreviews } from '../src/features/links/index';
import { modCss } from '../src/features/moderation/style';
import { statRows } from '../src/features/page/player';
import { DEFAULTS } from '../src/settings';
import { twitch } from '../src/sites/twitch';
import { SITE_TOKENS_CSS, iconButtonCss, siteLook, siteTheme } from '../src/ui/site-tokens';
import { TOAST_CSS, closeToast, siteToast } from '../src/ui/site-toast';

// Read from disk: the test runner empties stylesheets imported as modules.
type Fs = { readFileSync(path: string, encoding: 'utf8'): string };
const fs = (globalThis as unknown as { process: { getBuiltinModule(name: string): Fs } }).process.getBuiltinModule('node:fs');
const src = (path: string) => fs.readFileSync(`src/${path}`, 'utf8');

/** Files whose CSS is put on Twitch and Kick. */
const ON_SITE = [
  'features/actions/row.ts', 'features/cleanup/hide-emote.ts', 'features/cleanup/rich-tooltips.ts',
  'features/composer/box.ts', 'features/composer/emote-click.ts', 'features/composer/menu.ts',
  'features/composer/popover.ts', 'features/composer/quick.ts', 'features/links/index.ts',
  'features/moderation/style.ts', 'features/names/clicks.ts', 'features/page/player.ts',
  'features/page/sidebar.ts', 'features/page/ui.ts', 'features/scroll/pause.ts', 'features/scroll/chat-layout.ts',
  'features/actions/reply.ts', 'features/lines/marks.ts', 'features/people/card-facts.ts',
  'features/people/card-header.ts', 'features/people/notes-card.ts', 'features/people/shortcuts.ts',
  'features/people/usercard.ts', 'features/scroll/select.ts', 'health/panel.ts', 'ui/site-toast.ts',
  'content/index.ts',
];

/** Chips over a banner picture, and see-through greys: the same in every theme. */
const ANY_THEME = ['#18181bd9', '#0e0e10db', '#ffffff30', '#18181be8', 'rgba(127,127,127,.12)'];

it('takes every on-site surface colour and corner from the shared properties', () => {
  const found: string[] = [];
  for (const file of ON_SITE) {
    const text = src(file);
    for (const [, value] of text.matchAll(/background(?:-color)?\s*:\s*(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\))/g)) {
      if (!ANY_THEME.includes(value!)) found.push(`${file}: background ${value}`);
    }
    for (const [rule, value] of text.matchAll(/border(?:-[a-z]+)*-color\s*:\s*(#[0-9a-fA-F]{3,8})|border(?:-top|-bottom)?\s*:\s*1px solid (#[0-9a-fA-F]{6})\b/g)) {
      if (!/#(?:ffffff|fff)/.test(value ?? rule)) found.push(`${file}: ${rule}`);
    }
    // 1 and 2px are marks (a swatch, a badge, a scroll tick), not corners.
    for (const [rule] of text.matchAll(/border-radius\s*:[^;}\n]*?\b(?:[3-9]|\d{2})px/g)) found.push(`${file}: ${rule}`);
  }
  expect(found).toEqual([]);
});

type Palette = Record<string, string>;
const block = (selector: string): Palette => {
  const start = SITE_TOKENS_CSS.indexOf(`${selector}{`);
  expect(start).toBeGreaterThanOrEqual(0);
  const body = SITE_TOKENS_CSS.slice(start + selector.length + 1, SITE_TOKENS_CSS.indexOf('}', start));
  return Object.fromEntries(body.split(';').map((d) => d.trim().split(/:(.*)/s).slice(0, 2)).filter((d) => d[0]));
};

const rgb = (c: string): number[] => {
  if (c.startsWith('#')) return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return c.match(/[\d.]+/g)!.map(Number);
};
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const dark = block('html');
const themes: [string, Palette][] = [
  ['Twitch dark', dark],
  ['Kick dark', { ...dark, ...block('html[data-cyextv-site="kick"]') }],
  ['light', { ...dark, ...block('html[data-cyextv-theme="light"]') }],
];

describe.each(themes)('contrast, %s', (_, p) => {
  it('keeps text at 4.5:1 and field outlines and rings at 3:1', () => {
    for (const ground of ['--cx-surface', '--cx-raised', '--cx-over']) {
      for (const ink of ['--cx-text', '--cx-muted', '--cx-dim', '--cx-warn', '--cx-danger']) {
        expect(contrast(p[ink]!, p[ground]!), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(p['--cx-text']!, p['--cx-pick']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(p['--cx-field']!, p['--cx-surface']!)).toBeGreaterThanOrEqual(3);
    expect(contrast('#ffffff', p['--cx-danger-fill']!)).toBeGreaterThanOrEqual(4.5);
    // The picked tab or segment is another fill than the hovered one.
    expect(contrast(p['--cx-pick']!, p['--cx-over']!)).toBeGreaterThanOrEqual(1.2);
  });
});

it('draws the picked segment of the extension’s pages in a fill of its own', () => {
  const css = src('popup/popup.css');
  const values = (name: string) => [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]{6});`, 'g'))].map((m) => m[1]!);
  const [picked, hover, text] = [values('--elevated-2'), values('--surface-hover'), values('--text')];
  for (const i of [0, 1]) {
    expect(contrast(picked[i]!, hover[i]!)).toBeGreaterThanOrEqual(1.2);
    expect(contrast(text[i]!, picked[i]!)).toBeGreaterThanOrEqual(4.5);
  }
});

describe('theme and corners', () => {
  let light = false;
  const listeners: (() => void)[] = [];
  const stub = () => {
    window.matchMedia = ((query: string) => ({
      get matches() {
        return light && query.includes('light');
      },
      addEventListener: (_: string, fn: () => void) => listeners.push(fn),
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia;
  };
  afterEach(() => {
    light = false;
  });

  it('follows the setting, and the OS on "system"; Kick is light only when asked', () => {
    expect(siteTheme('system', 'twitch', true)).toBe('light');
    expect(siteTheme('system', 'kick', true)).toBe('dark');
    expect(siteTheme('light', 'kick', false)).toBe('light');
    expect(siteTheme('dark', 'twitch', true)).toBe('dark');
    stub();
    const root = document.documentElement;
    siteLook(document, 'system', 'twitch');
    expect(root.dataset.cyextvTheme).toBe('dark');
    light = true;
    listeners.forEach((fn) => fn());
    expect(root.dataset.cyextvTheme).toBe('light');
    siteLook(document, 'dark');
    listeners.forEach((fn) => fn());
    expect(root.dataset.cyextvTheme).toBe('dark');
    expect(listeners).toHaveLength(1);
    expect(document.querySelectorAll('#cyextv-tokens')).toHaveLength(1);
  });

  it('matches Twitch’s own theme on "system", also when it is switched', async () => {
    const root = document.documentElement;
    siteLook(document, 'system', 'twitch');
    root.classList.add('tw-root--theme-light');
    await Promise.resolve();
    expect(root.dataset.cyextvTheme).toBe('light');
    root.classList.replace('tw-root--theme-light', 'tw-root--theme-dark');
    await Promise.resolve();
    expect(root.dataset.cyextvTheme).toBe('dark');
    root.className = '';
    expect(siteTheme('dark', 'twitch', true)).toBe('dark');
  });

  it('reaches a panel in a shadow root', () => {
    delete document.documentElement.dataset.cyextvSite;
    openPopover(document, 'p', 'light', 'x').close();
    expect(document.documentElement.dataset.cyextvTheme).toBe('light');
    expect(document.getElementById('cyextv-tokens')).not.toBeNull();
  });

  it('rounds surfaces 8px and controls 6px, and everything 3px when sharp', () => {
    expect(block('html')).toMatchObject({ '--cx-r-s': '8px', '--cx-r-c': '6px', '--cx-r-i': '50%' });
    expect(block('html[data-cyextv-corners="sharp"]')).toEqual({ '--cx-r-s': '3px', '--cx-r-c': '3px', '--cx-r-i': '3px' });
  });
});

it('gives the three buttons by the message box one look', () => {
  const rule = iconButtonCss('.x');
  for (const part of ['width:32px;height:32px', 'border-radius:var(--cx-r-i)', 'width:20px;height:20px', 'stroke-width:2.2', '.x:active', 'outline:2px solid currentColor']) {
    expect(rule).toContain(part);
  }
  for (const [file, name] of [['features/composer/menu.ts', 'cyextv-em-btn'], ['features/composer/quick.ts', 'cyextv-qr-btn'], ['features/moderation/style.ts', 'cyextv-modes-btn']]) {
    expect(src(file!)).toContain(`iconButtonCss('.${name}')`);
    expect(src(file!)).not.toContain(`.${name}{`);
  }
});

it('rounds the icon buttons as each site rounds its own, and squares them in Sharp', () => {
  const css = src('ui/site-tokens.ts');
  expect(css).toMatch(/\nhtml\{[^}]*--cx-r-i:50%/);
  const kick = css.indexOf('html[data-cyextv-site="kick"]{--cx-r-i:12px');
  expect(kick).toBeGreaterThan(0);
  // Same weight, so the later rule wins.
  expect(css.indexOf('html[data-cyextv-corners="sharp"]{--cx-r-s:3px;--cx-r-c:3px;--cx-r-i:3px}')).toBeGreaterThan(kick);
});

it('keeps the size of the top bar button under the pointer, like the ones beside it', () => {
  expect(src('menu/button.ts')).not.toMatch(/scale:\s*1\.\d/);
});

it('lines “Copy name” up with the emote’s name above it, and writes cyex.tv the same everywhere', () => {
  const pad = /\.cx-copy\{[^}]*padding:0 (\d+)px;margin-left:-(\d+)px\}/.exec(src('features/composer/emote-click.ts'))!;
  expect(pad[1]).toBe(pad[2]);
  expect(src('features/composer/menu.ts')).not.toContain('cyexTV');
});

it('stacks two notes instead of laying one over the other', () => {
  vi.useFakeTimers();
  const run = vi.fn();
  siteToast(document, 'a', 'Copied', { ms: 1000 });
  siteToast(document, 'b', 'Ban: nora', { ms: 5000, action: { label: 'Undo', run } });
  const stack = document.getElementById('cyextv-toasts')!;
  expect([...stack.children].map((c) => c.id)).toEqual(['a', 'b']);
  expect(document.getElementById('a')!.getAttribute('role')).toBe('status');
  siteToast(document, 'a', 'Copied again', { ms: 1000 });
  expect(stack.childElementCount).toBe(2);
  vi.advanceTimersByTime(1000);
  expect(document.getElementById('a')).toBeNull();
  stack.querySelector('button')!.click();
  expect(run).toHaveBeenCalledOnce();
  expect(document.getElementById('cyextv-toasts')).toBeNull();
  closeToast(document, 'b');
  vi.useRealTimers();
});

it('gives the small buttons 24px to hit without a taller chat line', () => {
  const mod = modCss(DEFAULTS.mod);
  for (const name of ['cyextv-mod-btn', 'cyextv-mod-grip']) {
    expect(mod).toContain(`.${name}{all:unset;box-sizing:border-box;width:24px;height:24px;margin-block:-3px;`);
  }
  expect(LAYER_CSS).toContain('place-items:center;width:24px;height:24px');
  expect(actionsCss('.line')).toContain('width: 24px; height: 24px');
});

it('writes numbers the cyex way', () => {
  expect(count(1234567)).toBe('1.234.567');
  expect(statRows({ source: 'player', latency: 1.5, dropped: 1200 })).toEqual([['Latency', '1,50 s'], ['Dropped', '1.200 frames']]);
  for (const file of ['features/people/card-facts.ts', 'features/people/kick-card.ts']) {
    expect(src(file)).not.toContain('toLocale');
  }
});

it('names every icon button it draws as a cross', () => {
  for (const file of ['features/composer/quick.ts', 'features/composer/emote-click.ts']) {
    expect(src(file)).toContain("'M18 6 6 18M6 6l12 12'");
    expect(src(file)).not.toContain("'×'");
  }
  expect(src('features/actions/reply.ts')).toContain("template.title = 'Reply'");
});

it('themes the permission frame’s button', () => {
  const html = src('menu/permission.html');
  expect(html).toContain("[data-theme='light']");
  expect(html).toContain("[data-corners='sharp']");
});

it('sizes are px on the sites: Twitch’s root font is 10px, so a rem is too small to read there', () => {
  for (const f of [...ON_SITE, 'features/translate/index.ts']) expect(src(f).match(/[\d.]+rem\b/g) ?? [], f).toEqual([]);
});

it('mod surfaces: the slider’s words have their own fill, cards scroll, and high contrast shows progress', () => {
  const css = modCss(DEFAULTS.mod);
  expect(css).toMatch(/\.cyextv-mod-slide>span\{[^}]*width:108px[^}]*background:var\(--cx-surface\)/);
  expect(css).toMatch(/\.cyextv-mp\{[^}]*overflow:auto/);
  expect(css).toMatch(/\[data-wide\]::after\{content:attr\(data-wide\);height:0/);
  expect(css).toMatch(/\.cyextv-mp\[data-kind="progress"\]\{width:240px/);
  expect(css).toMatch(/forced-colors:active\)\{.*\.cyextv-mp-bar>span\{background:Highlight/);
  expect(css).not.toMatch(/margin-(left|right):4px/);
});

it('a second note doesn’t move the first, and in a chat popout neither covers the message box', () => {
  expect(TOAST_CSS).toMatch(/flex-direction:column-reverse/);
  expect(TOAST_CSS).toMatch(/max-width:600px\)\{#cyextv-toasts\{top:8px;bottom:auto;flex-direction:column\}/);
  expect(TOAST_CSS).toMatch(/\.cyextv-toast\{[^}]*min-height:38px/);
});

it('a page that is only chat has its notes at the top at any width', () => {
  const from = location.href;
  for (const [path, top] of [['/popout/nora/chat', true], ['/nora/chatroom', true], ['/nora', false], ['/chatroomfan', false]] as const) {
    history.replaceState(null, '', path);
    siteToast(document, 'cyextv-top-test', 'Hi', { ms: 1000 });
    expect(document.getElementById('cyextv-toasts')!.hasAttribute('data-top'), path).toBe(top);
    closeToast(document, 'cyextv-top-test');
  }
  history.replaceState(null, '', from);
});

it('the page check, translation and stats keep the site’s look and size', () => {
  expect(src('health/panel.ts')).toContain("slimScroll('.list')");
  expect(src('health/panel.ts')).not.toContain('IBM Plex Sans');
  expect(src('features/translate/index.ts')).toContain("text.dir = 'auto'");
  expect(src('features/page/player.ts')).toMatch(/\.box \{[^}]*[^-]width: 220px/);
});

it('a link card that fits on neither side of its link goes without its picture', async () => {
  vi.useFakeTimers();
  document.body.innerHTML = '<div data-test-selector="chat-scrollable-area__message-container"><div class="chat-line__message" data-a-target="chat-line-message"><a href="https://example.com/a">a</a></div></div>';
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(900);
  const f = linkPreviews();
  const data = { url: 'https://example.com/a', host: 'example.com', via: '', kind: '', site: '', title: 'Title', lines: [], image: 'data:image/png;base64,AA', nsfw: false, from: 'chatterino' };
  const settings = { ...DEFAULTS, links: { ...DEFAULTS.links, enabled: true, thumbnails: 'large' as const } };
  f.start!({ doc: document, site: twitch, settings, send: async () => ({ ok: true, ...data }), now: () => 0, others: () => [], channel: () => null, local: null, index: undefined } as never);
  document.querySelector('a')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await vi.advanceTimersByTimeAsync(HOVER_MS + 50);
  const card = [...document.querySelectorAll('[data-cyextv]')].find((h) => h.shadowRoot?.querySelector('#card'))!.shadowRoot!;
  expect(card.textContent).toContain('Title');
  expect(card.querySelector('img')).toBeNull();
  f.stop!();
  height.mockRestore();
  vi.useRealTimers();
});
