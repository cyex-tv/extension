import { ext } from '../ext';
import { USAGE } from '../usage';

// Loaded on cyex.tv for client-side navigation. Only the settings dashboard may ask.
window.addEventListener('message', (event) => {
  const m = event.data;
  if (event.source !== window || event.origin !== 'https://cyex.tv' ||
      !/^\/me\/settings\/dashboard\/?$/.test(location.pathname) || m?.type !== USAGE ||
      !['read', 'start', 'pause', 'clear'].includes(m.action) || !event.ports[0]) return;
  const port = event.ports[0];
  void ext().runtime.sendMessage({ type: USAGE, channel: m.channel, action: m.action })
    .then((book) => port.postMessage(book)).catch(() => port.postMessage(null));
});
