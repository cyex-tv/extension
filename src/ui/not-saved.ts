// What we say when notes, lists or names kept on this device couldn't be written (src/features/stored.ts
// takes the change back then). The same words on the sites and in the settings menu.
import { siteToast } from './site-toast';

export const NOT_SAVED = 'Couldn’t save that on this device.';
const TOAST_ID = 'cyextv-not-saved';

/** Waits for a save; says so when it failed (answered false, or threw). Resolves to whether it was saved. */
export async function orSay(saving: Promise<unknown>, say: (text: string) => void): Promise<boolean> {
  const ok = await saving.then((v) => v !== false, () => false);
  if (!ok) say(NOT_SAVED);
  return ok;
}

/** The same over Twitch and Kick. */
export const orToast = (doc: Document, saving: Promise<unknown>): Promise<boolean> => orSay(saving, (text) => siteToast(doc, TOAST_ID, text, { ms: 5000, role: 'alert' }));
