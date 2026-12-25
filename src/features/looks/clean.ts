// Clean text: invisible characters out of messages (zero-width spaces, word joiners, the U+E0000
// tag 7TV and others add to get past "duplicate message"), and stacks of combining marks cut down
// ("zalgo"). Runs before everything else, so emotes with an invisible tail still match. Letters
// that need joiners keep them: ZWNJ (Persian, Indic scripts), direction marks, and ZWJ inside
// emoji sequences (families, flags) all stay.
import { textNodes } from '../../chat/render';
import { restoreWords, rewrite } from '../../chat/text';
import { Handover } from '../handover';
import type { Feature, FeatureContext } from '../types';

// Zero-width space, word joiner and invisible operators, BOM, soft hyphen, combining grapheme
// joiner, Mongolian vowel separator, the language tag / cancel tag on their own, and the direction
// embeddings, overrides and isolates (U+202A-202E, U+2066-2069): U+202E alone can turn a whole
// line around. The plain direction marks (U+200E, U+200F) stay.
const INVISIBLE = /[​⁠-⁤﻿­͏᠎‪-‮⁦-⁩]|\u{E0000}|\u{E0001}/gu;
/** The direction embeddings, overrides and isolates alone (for names, nicknames and notes). */
export const BIDI_CONTROLS = /[‪-‮⁦-⁩]/g;
/** A ZWJ that doesn't join two emoji. */
const LONE_ZWJ = /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}️])‍|‍(?!\p{Extended_Pictographic})/gu;
/** Combining marks past the third on one letter. */
const ZALGO = /(\p{Mn}{3})\p{Mn}+/gu;

export function cleanText(text: string, o: { invisible: boolean; zalgo: boolean }): string {
  let out = text;
  if (o.invisible) out = out.replace(INVISIBLE, '').replace(LONE_ZWJ, '');
  if (o.zalgo) out = out.replace(ZALGO, '$1');
  return out;
}

/**
 * Words this feature and the ignores changed. An app that starts right after takes them and puts
 * each line's own words back as it judges it, so nothing flashes; with none, all go back at once.
 */
export const changedWords = new Handover<true>();
export function leaveWords({ doc, site }: FeatureContext): void {
  changedWords.leave(true, () => doc.querySelectorAll(site.messageSelector).forEach(restoreWords));
}

export function cleanMessages(): Feature {
  let ctx: FeatureContext | null = null;
  return {
    id: 'cleanText',
    enabled: (s) => s.chat.cleanInvisible || s.chat.cleanZalgo,
    start(c) {
      ctx = c;
    },
    prepare(message, info) {
      if (!ctx) return;
      const body = ctx.site.body(message);
      if (!body) return;
      const o = { invisible: ctx.settings.chat.cleanInvisible, zalgo: ctx.settings.chat.cleanZalgo };
      let changed = false;
      // The name too: no direction override, and drawn as an island so it can't reorder the line.
      const name = ctx.site.nameElement(message);
      if (name && o.invisible) {
        name.style.setProperty('unicode-bidi', 'isolate');
        for (const node of textNodes(name, '')) {
          const before = node.nodeValue ?? '';
          const after = before.replace(BIDI_CONTROLS, '');
          if (after !== before) rewrite(node, after);
        }
      }
      for (const node of textNodes(body, ctx.site.skip)) {
        const before = node.nodeValue ?? '';
        const after = cleanText(before, o);
        if (after !== before) {
          rewrite(node, after);
          changed = true;
        }
      }
      if (changed) info.text = cleanText(info.text, o);
      return changed || undefined;
    },
    words(text) {
      return ctx ? cleanText(text, { invisible: ctx.settings.chat.cleanInvisible, zalgo: ctx.settings.chat.cleanZalgo }) : text;
    },
    stop() {
      if (ctx) leaveWords(ctx);
      ctx = null;
    },
  };
}
