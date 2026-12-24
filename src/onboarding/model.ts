// The welcome page's logic, apart from the page so it can be tested. You skip (nothing changes)
// or pick the roles that fit (viewer and chatter, streamer, moderator); the picks combine into one
// preset, a short step per pick lets you change the few switches that matter most for it, and a
// review lists what will change. Nothing touches the settings until Finish on the review.
import type { TwitchHide } from '../hide';
import { type DeletedStyle, MOD_DEFAULTS, MOD_FLAGS, type Repeats, type Settings, compact, merge } from '../settings';

export const ONBOARDING_KEY = 'onboarding';
/**
 * Bump when the steps change enough to show them again. The page only opens on a fresh install
 * (`shouldShow`), so a bump never reopens it for people who already have the extension.
 */
export const ONBOARDING_VERSION = 2;

export type Role = 'viewer' | 'streamer' | 'mod';
/** The order the role steps come in (and the cards on the roles step). */
export const ROLES: Role[] = ['viewer', 'streamer', 'mod'];
/** Where two picked roles set the same choice, the first here wins. */
export const CHOICE_ORDER: Role[] = ['mod', 'streamer', 'viewer'];

export const ROLE_INFO: Record<Role, { label: string; hint: string }> = {
  viewer: { label: 'Viewer and chatter', hint: 'Mentions, Tab completion, the emote menu and a cleaner Twitch page.' },
  streamer: { label: 'Streamer', hint: 'A calmer chat to read while live, with less on the page to distract you.' },
  mod: { label: 'Moderator', hint: 'Mod buttons and slider, timeouts and the lines only mods are told about.' },
};

/** What "Clean Twitch" hides: upsells, suggestions and the busiest cards, nothing you'd miss. */
export const CLEAN_TWITCH: TwitchHide[] = [
  'topPrime',
  'topBits',
  'topAdFree',
  'sidebarStories',
  'sidebarAlsoWatch',
  'hypeChat',
  'leaderboard',
  'giftBanners',
  'celebrations',
  'firstChatter',
];

/**
 * What distracts while you're live: upsells, suggestions and effects. Polls, predictions and the
 * first-time chatter prompt stay, since a streamer reacts to them.
 */
export const STREAMER_HIDE: TwitchHide[] = ['topPrime', 'topBits', 'topAdFree', 'sidebarStories', 'sidebarAlsoWatch', 'recommended', 'leaderboard', 'giftBanners', 'celebrations'];

export type Value = boolean | string;

/** One control on a role step: a switch or a short choice, over one or a few settings keys. */
export type Knob = {
  id: string;
  label: string;
  hint?: string;
  /** A choice's options as [value, label]; a switch has none. */
  options?: [string, string][];
  /** A warning under the control, shown in the warning colour. */
  warn?: string;
  /** Where `s` has this control now. */
  read(s: Settings): Value;
  /** The settings with this control at `v` (only its own keys change). */
  write(s: Settings, v: Value): Settings;
};

const withChat = (s: Settings, chat: Partial<Settings['chat']>): Settings => ({ ...s, chat: { ...s.chat, ...chat } });
const withMod = (s: Settings, mod: Partial<Settings['mod']>): Settings => ({ ...s, mod: { ...s.mod, ...mod } });
const chatSwitch = (id: keyof Settings['chat'], label: string, hint: string): Knob => ({ id, label, hint, read: (s) => s.chat[id] === true, write: (s, v) => withChat(s, { [id]: v === true }) });
const modSwitch = (id: keyof Settings['mod'], label: string, hint: string, warn?: string): Knob => ({ id: `mod.${id}`, label, hint, warn, read: (s) => s.mod[id] === true, write: (s, v) => withMod(s, { [id]: v === true }) });
/** A switch over a set of hide keys: on hides them all, off shows them all. */
const hideSet = (id: string, label: string, hint: string, keys: TwitchHide[]): Knob => ({
  id,
  label,
  hint,
  read: (s) => keys.every((k) => s.chat.hide[k]),
  write: (s, v) => withChat(s, { hide: { ...s.chat.hide, ...Object.fromEntries(keys.map((k) => [k, v === true])) } }),
});

/** Every control any role step shows, by id. A control two roles share is one control, one value. */
export const KNOBS: Record<string, Knob> = Object.fromEntries(
  (
    [
      {
        id: 'mentions',
        label: 'Your name',
        hint: 'Messages that mention you light up, with a short chime if you like.',
        options: [
          ['off', 'Off'],
          ['on', 'Highlight'],
          ['sound', 'Highlight and sound'],
        ],
        read: (s) => (!s.chat.mentions ? 'off' : s.chat.mentionSound ? 'sound' : 'on'),
        write: (s, v) => withChat(s, { mentions: v !== 'off', mentionSound: v === 'sound' }),
      },
      {
        id: 'tabComplete',
        label: 'Tab completion',
        hint: 'Tab finishes emote and chatter names. With a comma, Tab at the start writes “@name, ”.',
        options: [
          ['off', 'Off'],
          ['on', 'On'],
          ['comma', 'On, with a comma'],
        ],
        read: (s) => (!s.chat.tabComplete ? 'off' : s.chat.mentionComma ? 'comma' : 'on'),
        write: (s, v) => withChat(s, { tabComplete: v !== 'off', mentionComma: v === 'comma' }),
      },
      chatSwitch('emoteMenu', 'Emote menu', 'A button by the message box with every emote, favorites and the ones you use most.'),
      chatSwitch('readableColors', 'Readable name colors', 'Dark names are lightened (light names darkened) until they read well.'),
      chatSwitch('timestamps', 'Show timestamps', 'A time like 14:03 before each message.'),
      {
        id: 'repeats',
        label: 'Repeated messages',
        hint: 'One message from several chatters within 20s. Count folds them into the first with a “×3”.',
        options: [
          ['off', 'Off'],
          ['count', 'Count'],
          ['dim', 'Count and dim'],
        ],
        read: (s) => s.chat.repeats,
        write: (s, v) => withChat(s, { repeats: v as Repeats }),
      },
      hideSet('cleanTwitch', 'Clean Twitch', 'Hides the Prime, Bits and Ad-Free buttons, Stories, Viewers also watch, pinned Hype Chats, the leaderboard, gift banners, celebrations and the first-time chatter prompt.', CLEAN_TWITCH),
      chatSwitch('autoClaim', 'Claim bonus points', 'Clicks the bonus chest when it shows.'),
      hideSet('liveClutter', 'Hide what distracts while live', 'The Prime, Bits and Ad-Free buttons, Stories, suggested channels, the leaderboard, gift banners and celebrations. Polls and predictions stay.', STREAMER_HIDE),
      {
        id: 'deleted',
        label: 'Deleted messages',
        hint: 'Removed by a mod, or from someone timed out or banned.',
        options: [
          ['strike', 'Strike'],
          ['faded', 'Faded'],
          ['hidden', 'Hidden'],
          ['site', 'Like the site'],
        ],
        read: (s) => s.chat.deleted,
        write: (s, v) => withChat(s, { deleted: v as DeletedStyle }),
      },
      { id: 'animateOnlyFocused', label: 'Animate only when focused', hint: 'Emotes, badges and paints hold still while this window is in the background.', read: (s) => s.animateOnlyFocused, write: (s, v) => ({ ...s, animateOnlyFocused: v === true }) },
      chatSwitch('firstMessages', 'First messages', 'Someone’s first message in the channel stands out.'),
      modSwitch('enabled', 'Mod tools', 'Only in channels where you are a mod, lead mod or the broadcaster.'),
      modSwitch('slider', 'Mod slider', 'Drag a line’s handle right: further is a longer timeout, all the way bans.'),
      {
        id: 'mod.buttons',
        label: 'Line buttons',
        hint: 'Delete, timeout and ban at the start of each line. The timeout button uses the first length.',
        read: (s) => s.mod.buttons.length > 0,
        // On keeps buttons you already arranged; it only fills them in when there are none.
        write: (s, v) => withMod(s, { buttons: v === true ? (s.mod.buttons.length ? s.mod.buttons : [...MOD_DEFAULTS.buttons]) : [] }),
      },
      modSwitch('keepOnClear', 'Keep messages on clear chat', 'A faded copy of what was on screen stays above the cleared chat.'),
      {
        id: 'mod.flags',
        label: 'Mod-only highlights',
        hint: 'Lines from suspicious users, raiders and returning chatters, where Twitch marks them.',
        // Some on counts as on: they each have a switch of their own in the menu.
        read: (s) => MOD_FLAGS.some((k) => s.mod.flags[k]),
        write: (s, v) => withMod(s, { flags: Object.fromEntries(MOD_FLAGS.map((k) => [k, v === true])) as Settings['mod']['flags'] }),
      },
      modSwitch('nuke', '/nuke command', 'Acts on everyone who said the words you give it. Asks first; /nuke undo takes it back.', 'Powerful: one command can time out or ban a whole chat.'),
    ] satisfies Knob[]
  ).map((k) => [k.id, k]),
);

/** Each role's step: its controls in order, and the value each starts at. */
export const PRESETS: Record<Role, [id: string, value: Value][]> = {
  viewer: [
    ['mentions', 'sound'],
    ['tabComplete', 'on'],
    ['emoteMenu', true],
    ['readableColors', true],
    ['timestamps', true],
    ['repeats', 'off'],
    ['cleanTwitch', true],
    ['autoClaim', true],
  ],
  streamer: [
    ['readableColors', true],
    ['repeats', 'off'],
    ['liveClutter', true],
    ['deleted', 'faded'],
    ['animateOnlyFocused', true],
    ['firstMessages', true],
  ],
  mod: [
    ['mod.enabled', true],
    ['mod.slider', true],
    ['mod.buttons', true],
    ['mod.keepOnClear', true],
    ['deleted', 'strike'],
    ['firstMessages', true],
    ['mod.flags', true],
    ['mod.nuke', false],
  ],
  // Phase 4 (recent history, link previews, desktop notifications, translation) adds its keys
  // here once they exist in src/settings.ts: history and notifications on for viewers, mention
  // notifications off for streamers (the alert would show on stream), logs in the card for mods.
};

/** The controls of the picked roles, each once, in step order. */
export function knobsFor(roles: readonly Role[]): string[] {
  return [...new Set(ROLES.filter((r) => roles.includes(r)).flatMap((r) => PRESETS[r].map(([id]) => id)))];
}

/**
 * The picked roles' presets as one: a switch is on when any role turns it on; a choice comes
 * from the first role in `CHOICE_ORDER` (moderator, then streamer, then viewer) that sets it.
 */
export function combine(roles: readonly Role[]): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const id of knobsFor(roles)) {
    const sets = CHOICE_ORDER.filter((r) => roles.includes(r)).flatMap((r) => PRESETS[r].filter(([k]) => k === id).map(([, v]) => v));
    out[id] = typeof sets[0] === 'boolean' ? sets.some((v) => v === true) : sets[0]!;
  }
  return out;
}

export type Step = 'welcome' | 'roles' | Role | 'review' | 'done';

export type State = {
  step: Step;
  roles: Role[];
  /** The value of every control the picked roles show. */
  values: Record<string, Value>;
  /** Controls the user changed by hand: a change of roles keeps them. */
  touched: string[];
  /** Controls taken off the review: they change nothing. */
  dropped: string[];
  /** Skipped: nothing is saved. */
  skipped: boolean;
  /** Run again: the settings it opened with. Every control starts there, and only what you change is saved. */
  saved?: Settings;
};

export function initial(saved?: Settings): State {
  return { step: 'welcome', roles: [], values: {}, touched: [], dropped: [], skipped: false, ...(saved ? { saved } : {}) };
}

/** Every step in order, for the picked roles. */
export function steps(state: Pick<State, 'roles'>): Step[] {
  return ['welcome', 'roles', ...ROLES.filter((r) => state.roles.includes(r)), 'review', 'done'];
}

export const isRole = (s: Step): s is Role => (ROLES as string[]).includes(s);

/** Picks or unpicks a role. The values follow the new presets; the ones changed by hand stay. */
export function toggleRole(state: State, role: Role): State {
  const roles = ROLES.filter((r) => (r === role ? !state.roles.includes(r) : state.roles.includes(r)));
  const values = combine(roles);
  if (state.saved) for (const id of Object.keys(values)) values[id] = KNOBS[id]!.read(state.saved);
  for (const id of state.touched) if (id in values && id in state.values) values[id] = state.values[id]!;
  const live = (id: string) => id in values;
  return { ...state, roles, values, touched: state.touched.filter(live), dropped: state.dropped.filter(live) };
}

/** Continue is only there with at least one role picked. */
export const canContinue = (state: State): boolean => state.step !== 'roles' || state.roles.length > 0;

export function next(state: State): State {
  if (!canContinue(state)) return state;
  const all = steps(state);
  const i = all.indexOf(state.step);
  return { ...state, step: all[Math.min(i + 1, all.length - 1)]! };
}

export function back(state: State): State {
  const all = steps(state);
  const i = all.indexOf(state.step);
  return { ...state, step: all[Math.max(i - 1, 0)]! };
}

/** Changing a control by hand also puts it back on the review if it was taken off. */
export function setValue(state: State, id: string, value: Value): State {
  if (!(id in state.values)) return state;
  return {
    ...state,
    values: { ...state.values, [id]: value },
    touched: state.touched.includes(id) ? state.touched : [...state.touched, id],
    dropped: state.dropped.filter((d) => d !== id),
  };
}

/** Takes a line off the review: that control changes nothing. */
export function drop(state: State, id: string): State {
  return state.dropped.includes(id) ? state : { ...state, dropped: [...state.dropped, id] };
}

export function undrop(state: State, id: string): State {
  return { ...state, dropped: state.dropped.filter((d) => d !== id) };
}

/** "Skip", from any step: straight to the end, nothing saved. */
export function skip(state: State): State {
  return { ...state, step: 'done', skipped: true };
}

/** The progress through the role steps: which one of how many (null off them). */
export function roleProgress(state: State): { at: number; of: number } | null {
  if (!isRole(state.step)) return null;
  const picked = ROLES.filter((r) => state.roles.includes(r));
  return { at: picked.indexOf(state.step) + 1, of: picked.length };
}

/** Whether a control is where it was when setup was opened again: it changes nothing then (part of a set may be on). */
const asSaved = (state: State, id: string) => !!state.saved && state.values[id] === KNOBS[id]!.read(state.saved);

const same = (a: Settings, b: Settings) => JSON.stringify(a) === JSON.stringify(b);

/** A value as the review words it. */
export function valueText(id: string, v: Value): string {
  const k = KNOBS[id]!;
  if (k.options) return k.options.find(([o]) => o === v)?.[1] ?? String(v);
  return v === true ? 'On' : 'Off';
}

export type ReviewLine = { id: string; label: string; value: string };
export type ReviewGroup = { role: Role; lines: ReviewLine[] };

/**
 * What Finish will change, grouped by role: a control is listed once, under the first picked
 * role whose step shows it, and only when it changes the settings it is measured against (the
 * defaults on a fresh install). Lines taken off are left out; a role whose preset changes
 * nothing still gets its group, with no lines.
 */
export function review(current: Settings, state: State): ReviewGroup[] {
  const seen = new Set<string>();
  const groups: ReviewGroup[] = [];
  for (const role of ROLES.filter((r) => state.roles.includes(r))) {
    const lines: ReviewLine[] = [];
    for (const [id] of PRESETS[role]) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (state.dropped.includes(id) || !(id in state.values) || asSaved(state, id)) continue;
      const v = state.values[id]!;
      if (same(merge(KNOBS[id]!.write(current, v)), current)) continue;
      lines.push({ id, label: KNOBS[id]!.label, value: valueText(id, v) });
    }
    groups.push({ role, lines });
  }
  return groups;
}

/**
 * The settings after Finish: every control of the picked roles, less the lines taken off.
 * Skipped: unchanged. Switches that are off are written first, so where two of them share a key
 * (Clean Twitch and the streamer's hide set) on wins.
 */
export function apply(current: Settings, state: State): Settings {
  if (state.skipped) return current;
  const ids = knobsFor(state.roles).filter((id) => !state.dropped.includes(id) && id in state.values && !asSaved(state, id));
  const ordered = [...ids.filter((id) => state.values[id] === false), ...ids.filter((id) => state.values[id] !== false)];
  let s = current;
  for (const id of ordered) s = KNOBS[id]!.write(s, state.values[id]!);
  // A control left alone that was on, and lost a key it shares with one switched off, stays on.
  for (const id of knobsFor(state.roles).filter((i) => !ids.includes(i))) {
    const knob = KNOBS[id]!;
    if (knob.read(current) === true && knob.read(s) === false) s = knob.write(s, true);
  }
  return same(s, current) ? current : merge(s);
}

export type Progress = { done: boolean; version: number; at: number };

export function readProgress(stored: unknown): Progress | null {
  if (typeof stored !== 'object' || stored === null) return null;
  const o = stored as Record<string, unknown>;
  return o.done === true && typeof o.version === 'number' ? { done: true, version: o.version, at: typeof o.at === 'number' ? o.at : 0 } : null;
}

/** Whether setup is run again: it was finished before, or something is already set your way. */
export const isRerun = (stored: unknown, settings: Settings): boolean => readProgress(stored) !== null || Object.keys(compact(settings)).length > 0;

/** Whether a fresh install should open the welcome page (never an update or a browser restart). */
export function shouldShow(reason: string, stored: unknown): boolean {
  if (reason !== 'install') return false;
  const p = readProgress(stored);
  return !p || p.version < ONBOARDING_VERSION;
}
