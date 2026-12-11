// Splits a chat message's text into plain text and emotes. Words are separated by whitespace and
// matched exactly (case matters, punctuation is part of the word, as in every emote extension).
// Links and `code` are never touched. A zero-width emote, or an FFZ modifier, after an emote
// sits on top of it instead of taking its own place, together with the space between them.
import type { Emote } from '../providers/types';
import { type Budget, type ModifierCode, type ModifierMode, allowed, parseModifiers } from './modifiers';

export type Token =
  | { kind: 'text'; text: string }
  | { kind: 'emote'; emote: Emote; text: string; overlays: Emote[]; /** Modifier codes (`Name+w`) shown on the emote. */ mods?: ModifierCode[]; /** Modifier codes of each overlay, by its place in `overlays` (`Name+o`). */ overlayMods?: Record<number, ModifierCode[]>; /** BTTV-style effects typed before it (w, h, v, z). */ effects?: string[] };

/** BTTV's effect words, typed before an emote: wide, flipped across, flipped over, no space before. */
const EFFECT_WORDS = /(^|\s)((?:[whvz]!\s+)+)$/;

/**
 * Takes effect words ("w! h! KEKW") into the emote after them: they leave the text and become
 * the emote's effects, and stay in its typed text (for copying). Only right before an emote.
 */
export function takeEffects(tokens: Token[]): Token[] {
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    const before = tokens[i - 1];
    if (t?.kind !== 'emote' || before?.kind !== 'text') continue;
    const m = EFFECT_WORDS.exec(before.text);
    if (!m) continue;
    const words = m[2]!;
    t.effects = [...new Set(words.trim().split(/\s+/).map((w) => w[0]!))];
    t.text = words + t.text;
    before.text = before.text.slice(0, before.text.length - words.length);
  }
  return tokens.filter((t) => t.kind !== 'text' || t.text);
}

export type Find = (word: string) => Emote | undefined;

const LINK = /^(?:https?:\/\/|www\.)\S+$|^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/?#]\S*)?$/i;

/** Whether `word` reads as a link (the platforms make those clickable; leave them be). */
export function isLink(word: string): boolean {
  return LINK.test(word);
}

function pushText(out: Token[], text: string) {
  if (!text) return;
  const last = out.at(-1);
  if (last?.kind === 'text') last.text += text;
  else out.push({ kind: 'text', text });
}

/** `text` as tokens. `find` says which emote a word is, if any. */
export function tokenize(text: string, find: Find, opts: { effects?: boolean; modifiers?: { mode: ModifierMode; budget: Budget } } = {}): Token[] {
  const out: Token[] = [];
  // Split into code spans and the rest; code spans stay text.
  const parts = text.split(/(`[^`\n]+`)/);
  for (const part of parts) {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 1) {
      pushText(out, part);
      continue;
    }
    for (const piece of part.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece) || isLink(piece)) {
        pushText(out, piece);
        continue;
      }
      let emote = find(piece);
      let mods: ModifierCode[] = [];
      let over = false;
      if (!emote && opts.modifiers && opts.modifiers.mode !== 'off' && piece.includes('+')) {
        const parsed = parseModifiers(piece);
        const base = parsed && find(parsed.base);
        // Past the message's cap they stay plain text, like any word that isn't a modifier.
        if (parsed && base && opts.modifiers.budget.left > 0) {
          opts.modifiers.budget.left--;
          emote = base;
          const kept = allowed(parsed.codes, opts.modifiers.mode);
          over = kept.includes('o');
          mods = kept.filter((c) => c !== 'o');
        }
      }
      if (!emote) {
        pushText(out, piece);
        continue;
      }
      if (over) {
        // On top of the emote before it; with nothing before it, an emote of its own.
        const last = out.at(-1);
        const before = out.at(-2);
        const target = last?.kind === 'emote' ? last : last?.kind === 'text' && /^\s+$/.test(last.text) && before?.kind === 'emote' ? before : null;
        if (target) {
          if (target !== last) out.pop();
          target.overlayMods = { ...target.overlayMods, [target.overlays.length]: mods };
          target.overlays.push(emote);
          target.text += (target !== last ? (last as { text: string }).text : '') + piece;
          continue;
        }
        mods = [];
      }
      if (emote.zeroWidth) {
        // On top of the emote before it, when only whitespace separates them.
        const last = out.at(-1);
        const before = out.at(-2);
        const target = last?.kind === 'emote' ? last : last?.kind === 'text' && /^\s+$/.test(last.text) && before?.kind === 'emote' ? before : null;
        if (target) {
          if (target !== last) out.pop();
          target.overlays.push(emote);
          target.text += (target !== last ? (last as { text: string }).text : '') + piece;
          continue;
        }
      }
      out.push({ kind: 'emote', emote, text: piece, overlays: [], ...(mods.length ? { mods } : {}) });
    }
  }
  return opts.effects ? takeEffects(out) : out;
}
