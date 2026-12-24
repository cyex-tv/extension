// What the parts of the mod tools share while they run in a chat (index.ts makes it).
import type { ModSettings } from '../../settings';
import type { FeatureContext } from '../types';
import type { ModAction } from './commands';
import type { Panels } from './panels';
import type { Role } from './roles';

export type Mod = {
  ctx: FeatureContext;
  m: ModSettings;
  panels: Panels;
  /** You moderate this chat and the tools are on here. */
  active(): boolean;
  role(): Role | null;
  channel(): string | null;
  /** Mod tools switched off for this channel (deck's mod mode, per chat); the mode menu still offers them back. */
  offHere(): boolean;
  /** Never acted on: the viewer, the broadcaster, and anyone wearing a mod (or staff) badge. */
  protectedLogin(login: string, badges?: readonly string[]): boolean;
  /** Sends one action now (through the queue); once it went, says so, with an undo for timeouts and bans (or in the words of `sent`). */
  run(action: ModAction, sent?: string): boolean;
  /** Queues actions as one group; `done` for each that belongs to this chat still. False when none has a command here. */
  send(actions: ModAction[], group: string, done: (a: ModAction, ok: boolean) => void): boolean;
  toast(text: string, undo?: { label: string; run: () => void }): void;
};
