import { ext } from '../ext';
import { STORAGE_KEY } from '../settings-key';
import { twitchLayoutCss } from '../sites/twitch-appearance';

// The main app handles channel opt-outs on www. Other Twitch documents
// need only appearance preferences, with no channel lookup or page inspection.
if (window !== window.top || location.hostname !== 'www.twitch.tv') {
  const storage = ext().storage;
  const style = document.createElement('style');
  function apply(value: unknown) {
    const s = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const css = twitchLayoutCss({
      corners: s.corners === 'sharp' ? 'sharp' : 'rounded',
      twitchAccent: s.twitchAccent === true,
      twitchColor: typeof s.twitchColor === 'string' ? s.twitchColor : '',
    });
    if (css) {
      if (style.textContent !== css) style.textContent = css;
      if (!style.isConnected) (document.head ?? document.documentElement).append(style);
    } else {
      style.remove();
    }
  }
  let changed = false;
  storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !(STORAGE_KEY in changes)) return;
    changed = true;
    apply(changes[STORAGE_KEY]?.newValue);
  });
  void storage.sync.get(STORAGE_KEY).then(data => {
    if (!changed) apply(data[STORAGE_KEY]);
  }).catch(() => { /* Unavailable storage leaves native corners intact. */ });
}
