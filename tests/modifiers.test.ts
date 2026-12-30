// @vitest-environment jsdom
// Emote modifiers: the parser, the per-message cap, the channel mode, drawing and completion.
import { describe, expect, it } from 'vitest';
import { MAX_MODIFIED, completions, modeOf, parseModifiers } from '../src/chat/modifiers';
import { EMOTE_CLASS, MODIFIER_STYLES, renderEmotes } from '../src/chat/render';
import { tokenize } from '../src/chat/tokenize';
import { modifierSuggestions } from '../src/features/composer/suggest';
import { channelModifiers } from '../src/providers/cyextv';
import type { Emote } from '../src/providers/types';

const emote = (name: string, zeroWidth = false): Emote => ({
  provider: '7tv',
  id: name,
  name,
  zeroWidth,
  animated: false,
  images: [{ scale: 1, url: `https://x/${name}`, width: 28, height: 28 }],
});
const known = new Map([emote('KEKW'), emote('catJAM'), emote('Zero', true)].map((e) => [e.name, e]));
const find = (w: string) => known.get(w);
const budget = () => ({ left: MAX_MODIFIED });
const all = () => ({ mode: 'all' as const, budget: budget() });

describe('parseModifiers', () => {
  it('reads a name and up to three known codes, once each', () => {
    expect(parseModifiers('KEKW+w')).toEqual({ base: 'KEKW', codes: ['w'] });
    expect(parseModifiers('catJAM+f+rb+fv')).toEqual({ base: 'catJAM', codes: ['f', 'rb', 'fv'] });
    expect(parseModifiers('KEKW+w+w')).toEqual({ base: 'KEKW', codes: ['w'] });
  });
  it('is plain text for four codes, unknown or upper-case codes, and empty parts', () => {
    expect(parseModifiers('KEKW+w+f+t+g')).toBeNull();
    expect(parseModifiers('KEKW+x')).toBeNull();
    expect(parseModifiers('KEKW+W')).toBeNull();
    expect(parseModifiers('KEKW+')).toBeNull();
    expect(parseModifiers('+w')).toBeNull();
    expect(parseModifiers('KEKW')).toBeNull();
  });
  it('reads the channel mode, all when missing or unknown', () => {
    expect([modeOf('still'), modeOf('off'), modeOf('all'), modeOf(undefined), modeOf('x')]).toEqual(['still', 'off', 'all', 'all', 'all']);
  });
});

describe('tokenize with modifiers', () => {
  it('turns Name+codes into the emote with its codes', () => {
    const [t] = tokenize('KEKW+w+f', find, { modifiers: all() });
    expect(t).toMatchObject({ kind: 'emote', text: 'KEKW+w+f', mods: ['w', 'f'] });
    expect((t as { emote: Emote }).emote.name).toBe('KEKW');
  });
  it('leaves the word as text when the base is no emote, a code is unknown, or the setting is off', () => {
    for (const w of ['nope+w', 'KEKW+x', 'KEKW+w+f+t+g']) expect(tokenize(w, find, { modifiers: all() })).toEqual([{ kind: 'text', text: w }]);
    expect(tokenize('KEKW+w', find, { modifiers: { mode: 'off', budget: budget() } })).toEqual([{ kind: 'text', text: 'KEKW+w' }]);
    expect(tokenize('KEKW+w', find)).toEqual([{ kind: 'text', text: 'KEKW+w' }]);
  });
  it('leaves the moving codes off under "still"', () => {
    const [t] = tokenize('KEKW+w+s', find, { modifiers: { mode: 'still', budget: budget() } });
    expect(t).toMatchObject({ kind: 'emote', mods: ['w'] });
    const [u] = tokenize('KEKW+rb', find, { modifiers: { mode: 'still', budget: budget() } });
    expect(u?.kind === 'emote' && u.mods).toBeFalsy();
  });
  it('draws +o over the emote before it, and alone when none is before', () => {
    const [t, rest] = tokenize('catJAM KEKW+o+g', find, { modifiers: all() });
    expect(rest).toBeUndefined();
    expect(t).toMatchObject({ kind: 'emote', text: 'catJAM KEKW+o+g', overlayMods: { 0: ['g'] } });
    expect((t as { overlays: Emote[] }).overlays.map((o) => o.name)).toEqual(['KEKW']);
    const [solo] = tokenize('KEKW+o+g', find, { modifiers: all() });
    expect(solo).toMatchObject({ kind: 'emote', overlays: [] });
    expect((solo as { mods?: string[] }).mods).toBeUndefined();
  });
  it('keeps at most 8 modified emotes a message; the rest are plain text', () => {
    const b = budget();
    const text = Array.from({ length: 10 }, () => 'KEKW+w').join(' ');
    const out = tokenize(text, find, { modifiers: { mode: 'all', budget: b } });
    expect(out.filter((t) => t.kind === 'emote')).toHaveLength(MAX_MODIFIED);
    expect(out.filter((t) => t.kind === 'text' && t.text.includes('KEKW+w'))).toHaveLength(1);
    expect(b.left).toBe(0);
  });
});

describe('drawing', () => {
  const draw = (text: string, mode: 'all' | 'still' | 'off' = 'all') => {
    const body = document.createElement('span');
    body.textContent = text;
    renderEmotes(body, find, '', { animations: 'on', tooltips: true, modifiers: mode });
    return body;
  };
  it('puts the codes, the names and the typed text on the emote', () => {
    const wrap = draw('KEKW+w+f').querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!;
    expect(wrap.dataset.mod).toBe('w f');
    expect(wrap.dataset.modNames).toBe('Wide, Flip');
    expect(wrap.title).toContain('Wide, Flip');
    expect(wrap.dataset.text).toBe('KEKW+w+f');
    expect(wrap.style.getPropertyValue('--cyextv-w')).toBe('28px');
  });
  it('counts the cap over the whole message, across its text pieces', () => {
    const body = document.createElement('span');
    body.append('KEKW+w ', document.createElement('b'), '');
    body.querySelector('b')!.textContent = 'x';
    for (let i = 0; i < 9; i++) {
      const s = document.createElement('i');
      s.textContent = 'KEKW+f';
      body.append(s, ' ');
    }
    renderEmotes(body, find, '', { animations: 'on', tooltips: false, modifiers: 'all' });
    expect(body.querySelectorAll('[data-mod]')).toHaveLength(MAX_MODIFIED);
    expect(body.textContent).toContain('KEKW+f');
  });
  const [STILL, MOVING] = MODIFIER_STYLES.split('@media (prefers-reduced-motion: no-preference)') as [string, string];
  it('doesn’t widen what spins, nor what lies on it; where nothing moves it is wide', () => {
    expect(MOVING).toContain('[data-mod~="s"], [data-mod~="s"] > [data-mod~="w"] { --mw: 1; }');
    expect(MOVING).toContain(`.${EMOTE_CLASS}[data-mod~="s"] { margin-inline: 0.1em; }`);
    expect(STILL).not.toContain('~="s"');
    expect(draw('KEKW+w+s').querySelector<HTMLElement>(`.${EMOTE_CLASS}`)!.dataset.mod).toBe('w s');
  });
  it('draws a picture on top with its own codes only, none of them twice over its stack’s', () => {
    expect(STILL).toContain(`:where(.${EMOTE_CLASS}, .cyextv-zw) > :where(img[data-mod]) { --mw: 1; --mt: 1; --mf: 1; --mfv: 1; --msm: 1; }`);
    const on = (text: string) => {
      const over = draw(text).querySelector<HTMLElement>('img.cyextv-over')!;
      return [over.dataset.mod, over.parentElement!.dataset.modOn];
    };
    expect(on('catJAM KEKW+o+w+s')).toEqual(['w s', 'w s']);
    expect(on('catJAM+w KEKW+o+w+f')).toEqual(['f', 'f']);
    expect(on('catJAM+t KEKW+o+t+s')).toEqual([undefined, undefined]);
    expect(on('catJAM+w KEKW+o+s')).toEqual([undefined, undefined]);
    // Beside an emote of the site's there is no room to make.
    const body = document.createElement('span');
    body.innerHTML = '<img alt="Kappa"><span> Zero+w+f</span>';
    renderEmotes(body, find, '', { animations: 'on', tooltips: false, modifiers: 'all' });
    expect(body.querySelector<HTMLElement>('.cyextv-external img')!.dataset.mod).toBe('f');
  });
  it('makes room in the line for a wide picture on top, and for one that spins', () => {
    const wide = { ...emote('Wide'), images: [{ scale: 1 as const, url: 'https://x/Wide', width: 112, height: 28 }] };
    const width = (text: string) => {
      const body = document.createElement('span');
      body.textContent = text;
      renderEmotes(body, (w) => (w === 'Wide' ? wide : find(w)), '', { animations: 'on', tooltips: false, modifiers: 'all' });
      return body.querySelector<HTMLElement>(`.${EMOTE_CLASS}, .cyextv-zw`)!.style.getPropertyValue('--cyextv-w');
    };
    expect(['Wide+s', 'KEKW+w Wide+o', 'KEKW Wide+o+s', '😀 Wide+o+w', 'Wide KEKW+o+s'].map(width)).toEqual(['112px', '112px', '112px', '112px', '28px']);
    expect(STILL).toContain(`:is(.${EMOTE_CLASS}, .cyextv-zw):is([data-mod~="w"], [data-mod-on~="w"]) { margin-inline: calc(var(--cyextv-w, 28px)`);
    expect(MOVING).toContain(`.${EMOTE_CLASS}:is([data-mod~="s"], [data-mod-on~="s"]) { margin-block: calc(var(--cyextv-edge, -0.3em) + max(var(--mroom, 0px), (var(--cyextv-w, 28px) - 28px) / 2)`);
    expect(MOVING).toContain('.cyextv-zw[data-mod-on~="s"] { margin-block: calc(max(0px, (var(--cyextv-w, 28px) - 28px) / 2)');
  });
  it('shows plain text when modifiers are off', () => {
    expect(draw('KEKW+w', 'off').querySelector(`.${EMOTE_CLASS}`)).toBeNull();
  });
});

describe('completion', () => {
  const isKnown = (n: string) => known.has(n);
  it('offers the codes after Name+, minus the ones already used', () => {
    expect(completions('KEKW+', isKnown).map((c) => c.word)).toHaveLength(10);
    expect(completions('KEKW+s', isKnown).map((c) => c.code)).toEqual(['sm', 's', 'sh']);
    expect(completions('KEKW+w+', isKnown).map((c) => c.code)).not.toContain('w');
    expect(completions('KEKW+w+f+', isKnown)).toHaveLength(8);
    expect(completions('KEKW+w+f+t+', isKnown)).toEqual([]);
    expect(completions('nope+', isKnown)).toEqual([]);
    expect(completions('KEKW', isKnown)).toEqual([]);
  });
  it('shows them with their names in the suggestion list', () => {
    const s = modifierSuggestions('KEKW+fv', find)!;
    expect(s).toEqual([expect.objectContaining({ label: 'KEKW+fv', insert: 'KEKW+fv', note: 'Flip vertically' })]);
    expect(modifierSuggestions('KEKW', find)).toBeNull();
  });
});

describe('channel setting', () => {
  it('reads `modifiers` from the channel read, all when missing', async () => {
    const reply = (v: unknown) => async () => v as never;
    expect(await channelModifiers(reply({ modifiers: 'still' }), 'twitch', '123')).toBe('still');
    expect(await channelModifiers(reply({ modifiers: 'off' }), 'twitch', '123')).toBe('off');
    expect(await channelModifiers(reply({}), 'twitch', '123')).toBe('all');
    expect(await channelModifiers(reply(null), 'twitch', '123')).toBe('all');
  });
});
