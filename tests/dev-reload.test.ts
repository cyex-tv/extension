// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { DEV_BUILD, devContent } from '../src/dev/reload';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('is off without a stamp, so store builds never ask', () => {
  expect(DEV_BUILD).toBe('');
});

it('asks for a newer build only while the page is looked at', () => {
  vi.useFakeTimers();
  const sendMessage = vi.fn(async () => undefined);
  vi.stubGlobal('chrome', { runtime: { id: 'x', getURL: (p: string) => `chrome-extension://x/${p}`, sendMessage } });
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  devContent();
  vi.advanceTimersByTime(2000);
  expect(sendMessage).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  vi.advanceTimersByTime(2000);
  expect(sendMessage).toHaveBeenCalledWith({ type: 'dev-check' });
  hidden.mockRestore();
});
