// Streamer mode's shared state: whether it is on now, and what it hides. One per content script
// (a module singleton), so it outlives the App restarts a settings change causes, and every
// feature that must stay quiet on stream reads it: link previews, desktop notifications, our
// sounds, and the streamer-mode stylesheet (avatars, mod notes, whispers). Small on purpose: no
// page access here, the streamerMode feature feeds it.
import type { StreamerSettings } from '../../settings';

/** The defaults (as in settings.ts), kept here so this module has no runtime imports. */
const BASE: StreamerSettings = { when: 'auto', shortcut: true, links: true, avatars: true, modNotes: true, whispers: true, sounds: true, notifications: true };

/** What streamer mode can hide or mute, each its own switch. */
export type StreamerPart = 'links' | 'avatars' | 'modNotes' | 'whispers' | 'sounds' | 'notifications';
export type StreamerReason = 'live' | 'always' | 'manual' | null;

type Listener = (on: boolean) => void;

export class StreamerState {
  private settings: StreamerSettings = BASE;
  private live = false;
  /** The keyboard shortcut's choice for this tab, over `when`; null: follow `when`. */
  private manual: boolean | null = null;
  private listeners = new Set<Listener>();

  configure(s: StreamerSettings | undefined) {
    this.settings = s ?? BASE;
    // Without the shortcut there is no way back from a manual choice: follow `when` again.
    if (!this.settings.shortcut) this.manual = null;
    if (this.settings.when !== 'auto') this.live = false;
    this.changed();
  }

  /** The page says you're live on your own channel (or not any more). */
  setLive(live: boolean) {
    if (live === this.live) return;
    this.live = live;
    this.changed();
  }

  /** The keyboard shortcut: flips what is shown now, for this tab, until the page reloads. */
  toggle(): boolean {
    this.manual = !this.active();
    this.changed();
    return this.active();
  }

  /** Why it is on, or null when off. */
  reason(): StreamerReason {
    if (this.manual !== null) return this.manual ? 'manual' : null;
    if (this.settings.when === 'always') return 'always';
    if (this.settings.when === 'auto' && this.live) return 'live';
    return null;
  }

  active(): boolean {
    return this.reason() !== null;
  }

  /** Whether streamer mode is on and hides (or mutes) this part. */
  hides(part: StreamerPart): boolean {
    return this.active() && this.settings[part];
  }

  /** Called with the new state whenever it changes; returns the unsubscribe. */
  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Back to the start (tests). */
  reset() {
    this.settings = BASE;
    this.live = false;
    this.manual = null;
    this.listeners.clear();
  }

  private changed() {
    const on = this.active();
    for (const fn of [...this.listeners]) {
      try {
        fn(on);
      } catch (e) {
        console.warn('[cyex.tv] streamer mode', e);
      }
    }
  }
}

export const streamer = new StreamerState();

/** The words the top bar button's tooltip adds while it is on. */
export function streamerNote(reason: StreamerReason): string {
  if (reason === 'live') return 'Streamer mode on: you’re live';
  if (reason === 'always') return 'Streamer mode on';
  if (reason === 'manual') return 'Streamer mode on (Alt+Shift+S)';
  return '';
}
