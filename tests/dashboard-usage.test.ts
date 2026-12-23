// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://cyex.tv/me/settings/dashboard"}
// The bridge on cyex.tv's settings dashboard, in a tab left open over an update of the extension.
import { afterEach, expect, it, vi } from 'vitest';
import '../src/content/dashboard';
import { USAGE } from '../src/usage';

afterEach(() => vi.unstubAllGlobals());

const ask = () => {
  const port = { postMessage: vi.fn() };
  const event = new MessageEvent('message', { data: { type: USAGE, action: 'read', channel: null }, origin: 'https://cyex.tv', source: window });
  Object.defineProperty(event, 'ports', { value: [port] });
  window.dispatchEvent(event);
  return port;
};

it('passes the answer on', async () => {
  vi.stubGlobal('chrome', { runtime: { sendMessage: async () => ({ days: 1 }) } });
  const port = ask();
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith({ days: 1 }));
});

it('answers null instead of throwing when the extension is gone', async () => {
  vi.stubGlobal('chrome', { runtime: { sendMessage: () => { throw new Error('Extension context invalidated.'); } } });
  const port = ask();
  await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith(null));
});
