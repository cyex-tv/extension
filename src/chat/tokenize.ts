// Splits a chat message's text into plain text and emotes. Words are separated by whitespace and
// matched exactly (case matters, punctuation is part of the word, as in every emote extension).
// Links and `code` are never touched. A zero-width emote, or an FFZ modifier, after an emote
// sits on top of it instead of taking its own place, together with the space between them.
import type { Emote } from '../providers/types';
import { type Budget, type ModifierCode, type ModifierMode, allowed, parseModifiers } from './modifiers';

export type Token =
  | { kind: 'text'; text: string }
  | { kind: 'emote'; emote: Emote; text: string; overlays: Emote[]; /** Modifier codes (`Name+w`) shown on the emote. */ mods?: ModifierCode[]; /** Modifier codes of each overlay, by its place in `overlays` (`Name+o`). */ overlayMods?: Record<number, ModifierCode[]>; /** BTTV-style effects typed before it (w, h, v, z). */ effects?: string[] }
  /** An emoji with zero-width emotes on top: `glyph` is the emoji as typed, `text` all of it. */
  | { kind: 'emoji'; glyph: string; text: string; overlays: Emote[]; overlayMods?: Record<number, ModifierCode[]> };

/** A word made of emoji only (with their joiners, skin tones and variation selectors). */
const EMOJI_WORD = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f|\u20e3|[\u{E0020}-\u{E007F}])+$/u;
const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

/** Whether `word` is one or more emoji and nothing else. */
export function isEmojiWord(word: string): boolean {
  return EMOJI_WORD.test(word) && PICTOGRAPH.test(word);
}

/** BTTV's effect words, typed before an emote: wide, flipped across, flipped over, no space before. */
const EFFECT_WORDS = /(^|\s)((?:[whvz]!\s+)+)$/;

/**
 * Takes effect words ("w! h! KEKW") into the emote after them: they leave the text and become
 * the emote's effects, and stay in its typed text (for copying). Only right before an emote.
 * "No space before" (z!) counts only right after another emote, and takes the space between the
 * two along. `beside`: an emote stands right before the first of these tokens.
 */
export function takeEffects(tokens: Token[], beside = false): Token[] {
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    const before = tokens[i - 1];
    if (t?.kind !== 'emote' || before?.kind !== 'text') continue;
    const m = EFFECT_WORDS.exec(before.text);
    if (!m) continue;
    const words = m[2]!;
    const rest = before.text.slice(0, before.text.length - words.length);
    const effects = new Set(words.trim().split(/\s+/).map((w) => w[0]!));
    // Text never follows text here: with nothing but space left of it, an emote comes before.
    const joined = effects.has('z') && !rest.trim() && (i > 1 || beside);
    if (!joined) effects.delete('z');
    if (effects.size) t.effects = [...effects];
    t.text = (joined ? rest : '') + words + t.text;
    before.text = joined ? '' : rest;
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
export function tokenize(text: string, find: Find, opts: { effects?: boolean; /** See `takeEffects`. */ beside?: boolean; modifiers?: { mode: ModifierMode; budget: Budget } } = {}): Token[] {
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
      if (over || emote.zeroWidth) {
        // On top of the emote (or emoji) before it, when only whitespace separates them.
        const last = out.at(-1);
        const before = out.at(-2);
        const stacks = (t: Token | undefined) => t?.kind === 'emote' || t?.kind === 'emoji';
        const target = stacks(last) ? last : last?.kind === 'text' && /^\s+$/.test(last.text) && stacks(before) ? before : null;
        if (target) {
          if (target !== last) out.pop();
          if (over || mods.length) target.overlayMods = { ...target.overlayMods, [target.overlays.length]: mods };
          target.overlays.push(emote);
          target.text += (target !== last ? (last as { text: string }).text : '') + piece;
          continue;
        }
        // An emoji typed just before it: the emoji becomes the base.
        const m = last?.kind === 'text' ? /(^|\s)(\S+)(\s*)$/u.exec(last.text) : null;
        if (last?.kind === 'text' && m && isEmojiWord(m[2]!)) {
          last.text = last.text.slice(0, last.text.length - m[2]!.length - m[3]!.length);
          if (!last.text) out.pop();
          out.push({ kind: 'emoji', glyph: m[2]!, text: m[2]! + m[3]! + piece, overlays: [emote], ...(over || mods.length ? { overlayMods: { 0: mods } } : {}) });
          continue;
        }
      }
      if (over) mods = [];
      out.push({ kind: 'emote', emote, text: piece, overlays: [], ...(mods.length ? { mods } : {}) });
    }
  }
  return opts.effects ? takeEffects(out, opts.beside) : out;
}
