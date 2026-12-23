// The custom accent on Twitch and Kick, kept visible and readable: moved toward white on a dark page
// and black on a light one only as far as it takes. Most colours stay as they were picked.
import { type RGB, contrast, parseColor, readable } from '../features/looks/readable';

const HEX = /^#[0-9a-f]{6}$/i;
const WHITE: RGB = [255, 255, 255];
/** How far a filled button must stand out from the page. Its label is readable by itself, so no 3:1. */
const FILL_MIN = 2;

const hexOf = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

export type Accent = {
  /** The accent as a surface. */
  fill: string;
  /** Text on it: black or white, whichever reads better. */
  ink: string;
  /** The accent as a surface the site itself puts white text on. */
  under: string;
  /** The accent as text on the page. */
  text: string;
};

/** The accent for a page this colour, or null when `picked` isn't a colour. */
export function accentOn(picked: string, page: RGB): Accent | null {
  const c = HEX.test(picked) ? parseColor(picked) : null;
  if (!c) return null;
  const same = (out: RGB) => (out.join() === c.join() ? picked : hexOf(out));
  const fill = readable(c, page, FILL_MIN);
  return {
    fill: same(fill),
    ink: contrast(WHITE, fill) >= contrast([0, 0, 0], fill) ? '#fff' : '#000',
    under: same(readable(fill, WHITE)),
    text: same(readable(c, page)),
  };
}
