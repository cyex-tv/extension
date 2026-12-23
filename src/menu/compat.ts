// Compatibility: which other emote extensions are on the page (the page script looks for 7TV,
// BetterTTV and FrankerFaceZ), what we leave to each of them, and the "Run alongside" switch.
// The list of features is kept here rather than read from the features themselves, so the menu
// script doesn't carry every feature's code; a test checks it against them.
import type { Other } from '../features/types';
import { type Settings, merge } from '../settings';
import { RUN_ALONGSIDE, RUN_ALONGSIDE_HINT } from '../popup/model';
import { el, toggle } from '../ui/dom';
import type { ItemCtx } from './items';

export const OTHER_LABEL: Record<Other, string> = { '7tv': '7TV', bttv: 'BetterTTV', ffz: 'FrankerFaceZ' };
export const OTHERS: readonly Other[] = ['7tv', 'bttv', 'ffz'];

/** Our features that step aside for another extension that does the same (feature id, label, which ones). */
export const LEFT_TO: readonly { id: string; label: string; by: readonly Other[] }[] = [
  { id: 'deleted', label: 'Deleted messages', by: ['7tv', 'bttv', 'ffz'] },
  { id: 'readableColors', label: 'Readable name colors', by: ['ffz', 'bttv'] },
  { id: 'autoClaim', label: 'Claim bonus points', by: ['7tv', 'bttv', 'ffz'] },
  { id: 'tabComplete', label: 'Tab completion', by: ['7tv', 'bttv', 'ffz'] },
  { id: 'emoteMenu', label: 'Emote menu', by: ['7tv', 'bttv', 'ffz'] },
  { id: 'emoteSuggest', label: 'Emote suggestions while typing', by: ['7tv'] },
  { id: 'skipMature', label: 'Skip the mature-content warning', by: ['7tv'] },
  { id: 'playerStats', label: 'Video stats', by: ['7tv'] },
  { id: 'videoClick', label: 'Clicking the video', by: ['7tv'] },
  { id: 'sidePreview', label: 'Side bar stream preview', by: ['7tv'] },
  { id: 'sideExpand', label: 'Side bar opens on hover', by: ['7tv'] },
];

/** The other extensions named in `data-cyextv-others` (the page can write it: known names only). */
export function parseOthers(raw: string | undefined | null): Other[] {
  return [...new Set((raw ?? '').split(',').filter((o): o is Other => (OTHERS as readonly string[]).includes(o)))];
}

/** What we leave to one other extension, given the settings: its emotes, its badges and paints, and features. */
export function leftTo(other: Other, s: Settings): string[] {
  if (s.overrideOthers) return [];
  const out: string[] = [];
  if (s.emotes[other]) out.push(`${OTHER_LABEL[other]} emotes`);
  if (s.cosmetics[other]) out.push(`${OTHER_LABEL[other]} badges${other === '7tv' ? ' and paints' : ''}`);
  for (const f of LEFT_TO) if (f.by.includes(other)) out.push(f.label);
  return out;
}

/** One line for Home: what was found, in a few words. */
export function compatSummary(found: readonly Other[] | null, s: Settings): string {
  if (found === null) return 'To check a page, open this menu on Twitch or Kick.';
  if (!found.length) return 'No other emote extension on this page. Everything is drawn by cyex.tv.';
  const names = found.map((o) => OTHER_LABEL[o]).join(', ');
  return s.overrideOthers ? `${names} found. Run alongside is on: cyex.tv draws everything too.` : `${names} found. What they do already is left to them.`;
}

/** The Compatibility panel: per extension, found or not and what is left to it; then Run alongside. */
export function compatItem(ctx: ItemCtx): HTMLElement {
  const s = ctx.settings();
  const found = ctx.others ? ctx.others() : null;
  const panel = el('div', { className: 'panel' });
  panel.append(el('p', { className: 'hint pad' }, compatSummary(found, s)));
  if (found) {
    const list = el('ul', { className: 'changes' });
    for (const o of OTHERS) {
      const here = found.includes(o);
      const left = here ? leftTo(o, s) : [];
      const text = !here ? `${OTHER_LABEL[o]}: not on this page.` : left.length ? `${OTHER_LABEL[o]}: left to it: ${left.join(', ')}.` : `${OTHER_LABEL[o]}: on this page; cyex.tv draws everything anyway.`;
      list.append(el('li', {}, text));
    }
    panel.append(list);
  }
  panel.append(
    toggle(
      RUN_ALONGSIDE,
      s.overrideOthers,
      (on) => void ctx.update(merge({ ...ctx.settings(), overrideOthers: on })),
      RUN_ALONGSIDE_HINT,
    ),
  );
  return panel;
}
