// @vitest-environment jsdom
// The favorites sync block in settings, one state at a time.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetSyncForTests, syncBlock, syncTime } from '../src/options/sync';
import type { SyncView } from '../src/options/sync-messages';

const consent = vi.hoisted(() => ({ ask: vi.fn(async () => true) }));
vi.mock('../src/permissions', () => ({ askForSync: consent.ask }));

const BASE: SyncView = { phase: 'off', name: null, otherName: null, pending: 0, full: false, limit: 1000, waiting: false, localOnly: 0, canRestore: false, count: 0, lastSync: 0, consent: true };

let view: SyncView;
const sent: { action: string; choice?: string }[] = [];
const opened: string[] = [];

beforeEach(() => {
  resetSyncForTests();
  sent.length = opened.length = 0;
  consent.ask.mockClear().mockResolvedValue(true);
  vi.stubGlobal('chrome', { runtime: { sendMessage: async (m: { action: string }) => (sent.push(m), view) } });
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function draw(state: Partial<SyncView>, own = true) {
  view = { ...BASE, ...state };
  const node = syncBlock({ own, openSettings: (p) => opened.push(p) });
  document.body.append(node);
  await vi.waitFor(() => expect(node.childElementCount).toBeGreaterThan(0));
  return node;
}
const buttons = (n: HTMLElement) => [...n.querySelectorAll('button')].map((b) => b.textContent);
const press = (n: HTMLElement, text: string) => [...n.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
const actions = () => sent.map((m) => m.action).filter((a) => a !== 'refresh' && a !== 'status');

describe('favorites sync settings', () => {
  it('asks for consent before connecting, and stops when refused', async () => {
    const node = await draw({});
    expect(node.textContent).toContain('Your favorites list is sent to your cyex.tv account.');
    consent.ask.mockResolvedValue(false);
    press(node, 'Connect');
    await vi.waitFor(() => expect(node.textContent).toContain('Not allowed, so nothing changed.'));
    expect(actions()).toEqual([]);
    consent.ask.mockResolvedValue(true);
    press(node, 'Connect');
    await vi.waitFor(() => expect(actions()).toEqual(['connect']));
  });

  it('shows the code while waiting, keeps asking, and opens the page again or cancels', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const node = await draw({ phase: 'connecting', code: 'ABCD-EFGH' });
    expect(node.querySelector('.sync-code')!.textContent).toBe('ABCD-EFGH');
    expect(node.textContent).toContain('Check that cyex.tv shows the same code.');
    const before = sent.length;
    await vi.advanceTimersByTimeAsync(3100);
    expect(sent.length).toBeGreaterThan(before);
    press(node, 'Open again');
    await vi.waitFor(() => expect(node.querySelector('button')!.disabled).toBe(false));
    press(node, 'Cancel');
    await vi.waitFor(() => expect(actions()).toEqual(['connect', 'cancel']));
  });

  it('says why the last sign-in failed, each in its own words', async () => {
    const said = new Set<string>();
    for (const problem of ['denied', 'timed_out', 'offline', 'limited', 'failed', 'storage'] as const) {
      resetSyncForTests();
      const node = await draw({ problem });
      said.add(node.querySelector('p')!.textContent!);
    }
    expect(said.size).toBe(6);
  });

  it('shows who is connected, how many and when', async () => {
    const at = new Date(2027, 0, 2, 14, 5).getTime();
    const node = await draw({ phase: 'connected', name: 'lumen_fox', count: 1234, lastSync: at });
    expect(node.textContent).toContain('Connected as lumen_fox');
    expect(node.textContent).toContain('1.234 favorites · last sync');
    expect(syncTime(at, at)).toBe('14:05');
    expect(syncTime(at, at + 86_400_000)).toBe('2027/01/02 14:05');
    press(node, 'Disconnect');
    await vi.waitFor(() => expect(actions()).toEqual(['disconnect']));
  });

  it('says when the account is full, offline or without consent', async () => {
    const connected = { phase: 'connected' as const, name: 'lumen_fox' };
    expect((await draw({ ...connected, full: true })).textContent).toContain('full at 1.000 favorites');
    resetSyncForTests();
    expect((await draw({ ...connected, waiting: true, pending: 2 })).textContent).toContain('Can’t reach cyex.tv');
    resetSyncForTests();
    expect(buttons(await draw({ ...connected, consent: false }))).toEqual(['Allow', 'Disconnect']);
  });

  it('offers to restore or dismiss after many were removed elsewhere', async () => {
    const node = await draw({ phase: 'connected', name: 'lumen_fox', canRestore: true });
    expect(node.textContent).toContain('Many favorites were removed on another device.');
    press(node, 'Restore');
    await vi.waitFor(() => expect(actions()).toEqual(['restore']));
    await vi.waitFor(() => expect(node.querySelector('button')!.disabled).toBe(false));
    press(node, 'Dismiss');
    await vi.waitFor(() => expect(actions()).toEqual(['restore', 'dismiss']));
  });

  it('asks whose favorites to use for another account', async () => {
    const node = await draw({ phase: 'other_account', name: 'lumen_fox', otherName: 'ember_owl' });
    expect(node.textContent).toContain('This browser has favorites from another account.');
    expect(buttons(node)).toEqual(['Use ember_owl’s favorites', 'Add the ones on this device', 'Disconnect']);
    expect(node.querySelector('button')!.className).toContain('primary');
    press(node, 'Add the ones on this device');
    await vi.waitFor(() => expect(sent).toContainEqual(expect.objectContaining({ action: 'choose', choice: 'add' })));
  });

  it('asks to connect again once signed out elsewhere, and says nothing is lost', async () => {
    const node = await draw({ phase: 'expired' });
    expect(node.textContent).toContain('Nothing is lost.');
    expect(buttons(node)).toEqual(['Connect again', 'Disconnect']);
  });

  it('links to the sessions page when cyex.tv may still list the session', async () => {
    const node = await draw({ signedOut: false });
    expect(node.textContent).toContain('cyex.tv may still list the session');
    expect(node.querySelector('a')!.href).toBe('https://cyex.tv/me/settings/account');
  });

  it('only leads to the settings page from the menu over a site', async () => {
    for (const phase of ['off', 'connecting', 'connected', 'expired', 'other_account'] as const) {
      resetSyncForTests();
      const node = await draw({ phase, code: 'ABCD-EFGH' }, false);
      expect(node.querySelectorAll('button')).toHaveLength(1);
      expect(node.textContent).not.toContain('ABCD-EFGH');
      node.querySelector('button')!.click();
      node.remove();
    }
    expect(opened).toEqual(Array(5).fill('options.html#writing/emote-menu'));
    expect(actions()).toEqual([]);
  });
});
