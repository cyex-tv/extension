// Test builds only (`npm run build -- dev`): the extension reloads itself when a newer build lands in
// its folder, and the open Twitch and Kick tabs reload with it. An unpacked extension's files are read
// from disk, so the stamp in build.txt changes the moment a build is done. Store and beta builds have
// no stamp, and none of this ends up in them.
import { ext } from '../ext';

declare const __DEV_BUILD__: string | undefined;

export const DEV_BUILD = typeof __DEV_BUILD__ === 'string' ? __DEV_BUILD__ : '';
const MESSAGE = 'dev-check';
const EVERY_MS = 2000;

/** In the background: compares its own stamp with the one on disk when a page asks. */
export function devBackground() {
  ext().runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== ext().runtime.id || (message as { type?: string })?.type !== MESSAGE) return false;
    void fetch(ext().runtime.getURL('build.txt'), { cache: 'no-store' })
      .then((r) => r.text())
      .then((stamp) => {
        if (stamp && stamp !== DEV_BUILD) (ext().runtime as unknown as { reload(): void }).reload();
      })
      .catch(() => {}); // Mid-build: asked again in a moment.
    return false;
  });
}

/** In a page: asks while it is looked at, and reloads once its extension is gone. */
export function devContent() {
  // Loadable by the page only while the extension runs: says when the new one is up.
  const probe = ext().runtime.getURL('menu.js');
  const timer = setInterval(() => {
    if (document.hidden) return;
    let alive = false;
    try {
      alive = !!ext().runtime?.id;
    } catch {
      /* The old extension's API is gone. */
    }
    if (alive) return void Promise.resolve(ext().runtime.sendMessage({ type: MESSAGE })).catch(() => {});
    void fetch(probe, { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) return;
        clearInterval(timer);
        location.reload();
      })
      .catch(() => {}); // Still starting: tried again in a moment.
  }, EVERY_MS);
}
