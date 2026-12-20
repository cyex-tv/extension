import { ext } from '../ext';
import { INLINE_PERMISSION_MESSAGE } from '../permissions';

// This packaged frame can prompt from its own click even when the browser
// doesn't carry activation through a content-script message.
window.addEventListener('message', async (event) => {
  const port = event.ports[0];
  if ((event.source && event.source !== window.parent) || !port || typeof event.data?.token !== 'string') return;
  const button = document.querySelector('button')!;
  document.body.style.color = event.data.dark ? '#eee' : '#222';
  const spec = await ext().runtime.sendMessage({ type: INLINE_PERMISSION_MESSAGE, token: event.data.token }).catch(() => null);
  if (!spec) return port.postMessage(false);
  button.disabled = false;
  button.onclick = async (e) => {
    if (!e.isTrusted) return;
    button.disabled = true;
    try { port.postMessage(await ext().permissions?.request(spec as ExtPermissions) === true); }
    catch { port.postMessage(false); }
  };
}, { once: true });
