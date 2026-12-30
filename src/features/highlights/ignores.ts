// Ignores: hide messages from people you muted or that match a "hide" word, and swap the words
// of the other rules for a placeholder. The node is hidden with CSS, never removed (the page's
// React owns it). Swapped words come back when the rule goes (`leaveWords`).
import { textNodes } from '../../chat/render';
import { rewrite } from '../../chat/text';
import { leaveWords } from '../looks/clean';
import type { Feature, FeatureContext } from '../types';
import { type IgnoreRules, compileIgnores } from './match';
import { WhenSense } from './when';

const STYLE_ID = 'cyextv-ignores';
const HIDDEN = 'data-cyextv-hidden';
const CSS = `[${HIDDEN}] { display: none !important; }`;

export function ignores(): Feature {
  let ctx: FeatureContext | null = null;
  let rules: IgnoreRules | null = null;
  let sense: WhenSense | null = null;

  return {
    id: 'ignores',
    enabled: (s) => s.chat.ignores.length > 0 || s.chat.hiddenPeople.length > 0 || s.chat.hiddenIn.length > 0,
    start(c) {
      ctx = c;
      rules = compileIgnores(c.settings.chat, c.site.self(c.doc), { lookalikes: c.settings.highlight.lookalikes });
      sense = new WhenSense(c.doc, c.site, c.now);
      const style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      c.doc.head.append(style);
    },
    prepare(message, info) {
      if (!ctx || !rules || !sense) return;
      const env = sense.env(ctx.channel()?.login ?? null, ctx.site.isFirst(message));
      if (rules.hides(info, env)) {
        message.setAttribute(HIDDEN, 'ignore');
        return false;
      }
      // The site wrote other words into a line hidden for its old ones.
      if (message.getAttribute(HIDDEN) === 'ignore') message.removeAttribute(HIDDEN);
      if (!rules.swaps || rules.isOwn(info.login)) return;
      const body = ctx.site.body(message);
      if (!body) return;
      let changed = false;
      for (const node of textNodes(body, ctx.site.skip)) {
        const text = node.nodeValue ?? '';
        const swapped = rules.swap(text, env, info.time);
        if (swapped !== text) {
          rewrite(node, swapped);
          changed = true;
        }
      }
      return changed ? true : undefined;
    },
    heard(info) {
      if (ctx && rules && sense && rules.hides(info, sense.env(ctx.channel()?.login ?? null, false))) return false;
    },
    words(text, info) {
      if (!ctx || !rules?.swaps || !sense || rules.isOwn(info.login)) return text;
      return rules.swap(text, sense.env(ctx.channel()?.login ?? null, false), info.time);
    },
    stop() {
      if (ctx) leaveWords(ctx);
      ctx?.doc.getElementById(STYLE_ID)?.remove();
      ctx?.doc.querySelectorAll(`[${HIDDEN}="ignore"]`).forEach((m) => m.removeAttribute(HIDDEN));
      rules = null;
      sense = null;
      ctx = null;
    },
  };
}
