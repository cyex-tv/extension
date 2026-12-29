// @vitest-environment jsdom
// Settings saved twice quickly: only the latest start may take over, and a superseded App never starts.
// Chat starts without waiting for the providers (fail open).
import { describe, expect, it, vi } from 'vitest';

const apps: { stopped: boolean; started: boolean; deps: { outdated(url: string): void } }[] = [];
const sent: unknown[] = [];
const loads: (() => void)[] = [];
let onChanged: () => void = () => {};

vi.mock('../src/content/app', () => ({
  App: class {
    updateAppearance() { return false; }
    stopped = false;
    started = false;
    constructor(readonly deps: { outdated(url: string): void }) {
      apps.push(this);
    }
    loadGlobals() {
      return new Promise<void>((r) => loads.push(r));
    }
    badges = 0;
    loadBadges() {
      this.badges++;
      return Promise.resolve();
    }
    known() {
      return null;
    }
    start() {
      this.started = true;
    }
    stop() {
      this.stopped = true;
    }
  },
}));
vi.mock('../src/ext', () => ({
  ext: () => ({
    storage: { sync: {}, local: {}, onChanged: { addListener: (f: () => void) => void (onChanged = f) } },
    runtime: { id: 'x', getManifest: () => ({ version: '0' }), onMessage: { addListener: () => {} }, sendMessage: async (m: unknown) => (sent.push(m), { ok: true, data: null }) },
  }),
}));
const disabledChannels: string[] = [];
vi.mock('../src/settings', () => ({ STORAGE_KEY: 'k', load: async () => ({ disabledChannels }) }));

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('content start', () => {
  it('starts chat before any provider answers, never starts a superseded App, and stops the previous one', async () => {
    await import('../src/content/index');
    await tick();
    const changed = onChanged as unknown as (c: object, a: string) => void;
    // Fail open: the first App runs while its global sets are still loading.
    expect(apps).toHaveLength(1);
    expect(apps[0]!.started).toBe(true);
    expect(loads).toHaveLength(1);
    // An App can tell the background that an answer it keeps is out of date.
    apps[0]!.deps.outdated('https://api.cyex.tv/v1/sets/global');
    await tick();
    expect(sent).toContainEqual({ type: 'fetch', request: { url: 'https://api.cyex.tv/v1/sets/global', stale: true } });
    // Two saves come in: the first is superseded while still reading settings, so it builds nothing.
    onChanged = (onChanged as unknown as (c: object, a: string) => void).bind(null, { k: 1 }, 'sync');
    onChanged();
    onChanged();
    await tick();
    expect(apps).toHaveLength(2);
    expect(apps.map((a) => a.started)).toEqual([true, true]);
    expect(apps[0]!.stopped).toBe(true);
    expect(apps[1]!.stopped).toBe(false);
    // Loads finishing late change nothing about which App runs.
    loads.forEach((r) => r());
    await tick();
    expect(apps[1]!.stopped).toBe(false);
    onChanged();
    await tick();
    expect(apps[1]!.stopped).toBe(true);
    expect(apps[2]!.started).toBe(true);
    // An opt-out applies before the channel API replies and survives SPA navigation.
    history.replaceState({}, '', '/popout/Example/chat');
    disabledChannels.push('twitch:example');
    onChanged();
    await tick();
    expect(apps[2]!.stopped).toBe(true);
    expect(apps).toHaveLength(3);
    history.replaceState({}, '', '/other');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(apps[3]!.started).toBe(true);
    history.replaceState({}, '', '/example');
    document.documentElement.dataset.cyextvChannel = '42';
    await tick();
    expect(apps[3]!.stopped).toBe(true);
    disabledChannels.length = 0;
    onChanged();
    await tick();
    expect(apps[4]!.started).toBe(true);
    // Access granted elsewhere: the running App loads the badges again, with no restart.
    const granted = vi.fn();
    document.addEventListener('cyextv:logs-granted', granted);
    const loaded = (apps[4] as unknown as { badges: number }).badges;
    changed({ accessGranted: { newValue: 1 } }, 'local');
    expect((apps[4] as unknown as { badges: number }).badges).toBe(loaded + 1);
    expect(granted).toHaveBeenCalledTimes(1);
    expect(apps).toHaveLength(5);
  });
});
