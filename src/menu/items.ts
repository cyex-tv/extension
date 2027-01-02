// The settings menu's items, drawn from the schema: one function per item kind. Shared by the
// menu in the page's dialog (a shadow root) and the options page, so nothing here reaches for
// `document.querySelector`; what an item needs comes in through `ItemCtx`.
import type { HiddenEmotesStore } from '../features/cleanup/hide-emote';
import { formatDuration } from '../features/moderation/commands';
import { regexProblem } from '../features/highlights/match';
import { COMMAND_BODY_MAX, COMMANDS_MAX, type LocalLists, QUICK_LENGTH, QUICK_MAX, readCommands } from '../features/composer/lists';
import { NICK_MAX, NOTE_MAX, type NotesStore, splitNoteKey } from '../features/people/notes';
import { entryChange } from '../features/stored';
import { type Imported, backupFile, importNotice, readBackup } from '../options/model';
import { type Item, type RuleField, getPath, pageOf, setPath, unmet } from '../options/schema';
import { ext } from '../ext';
import type { PermissionAnswer } from '../permissions';
import { type PermissionKey, LOGS_GRANTED, PERMISSION_KEYS, addedFor, announceAccess, hasFor, needsFor, needsPermission, only, permissionSpec, releaseUnused, requestFor, wantsAccess } from '../permissions';
import { COSMETIC_LABEL, PROVIDER_LABEL, providerHint, channelEntry, move, setCosmetics, setEmotes } from '../popup/model';
import type { ProviderId } from '../providers/types';
import { DEFAULTS, type Settings, merge, parseDuration } from '../settings';
import { orSay } from '../ui/not-saved';
import type { Patch } from '../ui/saver';
import { ICON, el, icon, input as inputEl, segmented, toggle } from '../ui/dom';
import { compatItem } from './compat';
import { syncBlock } from '../options/sync';

export type RuleError = { key: string; index: number; text: string; field: string; typed: unknown };
/** A change held back for a browser permission, shown under its row until the next change. */
export type PermissionNote = { key: string; text: string; inline?: { token: string; finish(granted: boolean): void }; /** Our settings page, where it can be turned on. */ page?: string };

export type ItemCtx = {
  settings(): Settings;
  /** Shows and saves the next settings (only what changed); true when it saved. */
  update(next: Settings): Promise<boolean>;
  /** Like `update`, for changes that are a function of what is stored (reset, undo, import). */
  apply(patch: Patch): Promise<boolean>;
  toast(text: string, undo?: () => void): void;
  notes: NotesStore;
  hidden: HiddenEmotesStore;
  /** Quick replies, custom commands and emote aliases, from the device's storage (absent: not drawn). */
  lists?: LocalLists;
  /** A regex rule the menu turned down, shown under its row until the next change. */
  ruleError: RuleError | null;
  /** Shows a turned-down rule (redraws). */
  refuse(e: RuleError): void;
  /** Opens one of the extension's own pages (`onboarding.html`, a view of the settings page); null: a plain link works here. */
  openPage: ((href: string) => void) | null;
  /**
   * Whether this menu can ask the browser for an optional permission: `request` on the options
   * page (an extension page), `elsewhere` over a site's page (a content script can't).
   */
  permissions: 'request' | 'elsewhere';
  permissionNote: PermissionNote | null;
  /** Over a site: asks the background whether what `next` needs for `key` is granted already. */
  hasPermission?: (key: PermissionKey, next: Settings, ask: boolean) => Promise<PermissionAnswer>;
  /** Over a site: asks the background to give back what the saved settings don't use. */
  releaseUnused?: () => void;
  /** Shows a change held back for a permission (redraws, so the control shows what is stored). */
  notePermission(n: PermissionNote): void;
  /** Other emote extensions on the page the menu is over; absent on the options page. */
  others?: () => import('../features/types').Other[];
  /** Where a download link is put for a moment (the body of our own page). */
  doc: Document;
};

const set = (ctx: ItemCtx, key: string, value: unknown) => ctx.update(setPath(ctx.settings(), key, value));

/** Changes entry `i` of a list setting as it was drawn (`from`), in the list as it is now; null removes it. */
const editEntry = <T>(ctx: ItemCtx, key: string, from: T[], i: number, change: (entry: T) => T | null) =>
  set(ctx, key, entryChange(from, i, change)((getPath(ctx.settings(), key) as T[]) ?? []));

/** Waits for a save on this device (notes, hidden emotes, the lists); says so when it failed. */
const saved = (ctx: ItemCtx, saving: Promise<unknown>) => orSay(saving, (text) => ctx.toast(text));

export const PERMISSION_ELSEWHERE = 'Allow access here to turn this on.';
export const PERMISSION_ON_PAGE = 'Your browser only asks for this on the settings page.';
export const PERMISSION_DENIED = 'Not allowed, so nothing changed.';

/**
 * A switch or choice whose change can need an optional permission (src/permissions.ts). On the
 * options page the browser is asked straight from the click, before any await (it only prompts
 * for a user gesture), and the change is saved only once granted; then whatever nothing uses any
 * more is given back. Over a site the background requests access from the same click.
 */
function setGuarded(ctx: ItemCtx, key: string, value: unknown): void {
  if (!needsPermission(key)) return void set(ctx, key, value);
  const before = ctx.settings();
  const next = setPath(before, key, value);
  // The default source is a preference, not permission. Names share the same
  // host, so turning logs back on may not add a host to the settings diff.
  const logs = (key === 'history.enabled' && value === true) || (next.chat.usercardMessages &&
    ((key === 'chat.usercardLogs' && (value === 'recent' || value === 'twitch-logs')) || (key === 'chat.usercardNames' && value === true)));
  const sends = (key === 'shareEmoteCounts' || key === 'sevenPresence') && next[key];
  const needs = needsFor(key, next);
  const added = addedFor(key, before, next);
  // A change that only takes away (off, or a source that needs no more) never asks.
  const asks = value !== false && (logs || sends || added.permissions.length + added.origins.length > 0 || (value === true && needs.permissions.length + needs.origins.length > 0));
  const save = async () => {
    // Already on (turned on before, imported or synced): only the access is new.
    if (asks && getPath(before, key) === value) {
      ctx.notePermission({key, text: 'Browser access granted.'});
      ctx.doc.dispatchEvent(new Event(LOGS_GRANTED));
      announceAccess();
      return;
    }
    if (await set(ctx, key, value)) await giveBack(ctx);
  };
  if (!asks) return void save();
  const denied = () => ctx.notePermission({ key, text: PERMISSION_DENIED });
  if (ctx.permissions === 'elsewhere') {
    const check = ctx.hasPermission;
    if (!check) return denied();
    void check(key, only(key, next), true).then((answer) => {
      if (answer === true) return save();
      if (!answer) return denied();
      if (answer === 'page') return ctx.notePermission({ key, text: PERMISSION_ON_PAGE, page: `options.html#${pageOf(key)}` });
      ctx.notePermission({ key, text: PERMISSION_ELSEWHERE, inline: {
        token: answer.token,
        finish: (granted) => {
          if (!granted) return denied();
          void check(key, only(key, setPath(ctx.settings(), key, value)), false)
            .then((ok) => ok === true ? save() : denied(), denied);
        },
      } });
    }, denied);
    return;
  }
  void requestFor(key, only(key, next)).then((granted) => (granted ? save() : denied()));
}

/** Gives back the browser access the saved settings no longer use. The change is saved whether or not that works. */
async function giveBack(ctx: ItemCtx): Promise<void> {
  try {
    if (ctx.permissions === 'elsewhere') ctx.releaseUnused?.();
    else await releaseUnused(ctx.settings());
  } catch {
    /* the browser keeps the access; the next change tries again */
  }
}

/** Saves a patch (a reset, an import, an undo), then gives back the access it left unused. */
export async function applyAndGiveBack(ctx: ItemCtx, patch: Patch): Promise<boolean> {
  if (!(await ctx.apply(patch))) return false;
  await giveBack(ctx);
  return true;
}

/** Whether what a key needs was granted when last asked, so a redraw doesn't blink. */
const lastAnswer = new Map<string, boolean>();
const answerKey = (key: PermissionKey, s: Settings) => `${key} ${JSON.stringify(permissionSpec(key, only(key, s)))}`;

async function hasAccess(ctx: ItemCtx, key: PermissionKey): Promise<boolean> {
  const s = only(key, ctx.settings());
  const answer = ctx.permissions === 'elsewhere' ? ctx.hasPermission?.(key, s, false) : hasFor(key, s);
  const ok = await Promise.resolve(answer).then((r) => r === true, () => false);
  lastAnswer.set(answerKey(key, s), ok);
  return ok;
}

/** Whether something is on that the browser hasn't allowed (settings can come by import or sync). */
async function lacksAccess(ctx: ItemCtx): Promise<boolean> {
  const all = await Promise.all(PERMISSION_KEYS.filter((k) => wantsAccess(k, ctx.settings())).map((k) => hasAccess(ctx, k)));
  return all.includes(false);
}

/** What `key` needs, by name: its hosts, or "notifications". Empty for Firefox's data consent alone. */
function needsText(key: PermissionKey, s: Settings): string {
  const { origins, permissions } = needsFor(key, only(key, s));
  return [...origins.map((o) => new URL(o.replace('*', '')).hostname), ...permissions].join(' and ');
}

/** The rows that always say how their access stands; the others only speak up when it is missing. */
const TELLS_ALWAYS: readonly string[] = ['history.enabled', 'chat.usercardLogs', 'chat.usercardNames'];

/** Keep the confirmation in the row, including on browsers requiring a second click. */
function withPermissionNote(ctx: ItemCtx, key: string, node: HTMLElement): HTMLElement {
  const n = ctx.permissionNote;
  const s = ctx.settings();
  if (needsPermission(key) && wantsAccess(key, s) && !(n?.key === key && (n.inline || n.page))) {
    const always = TELLS_ALWAYS.includes(key);
    const what = needsText(key, s);
    const status = el('span', {}, 'Checking browser access…');
    const note = el('div', {className:'perm-note', role:'status'}, status);
    const show = (ok: boolean) => {
      note.hidden = ok && !always;
      status.textContent = ok ? `Browser access granted${what && ` for ${what}`}.` :
        n?.key === key && n.text === PERMISSION_DENIED ? PERMISSION_DENIED : `Browser access required${what && ` for ${what}`}.`;
      note.querySelector('button')?.remove();
      if (!ok) note.append(button('Allow access', 'btn', () => setGuarded(ctx, key, getPath(ctx.settings(), key))));
    };
    const last = lastAnswer.get(answerKey(key, s));
    if (last === undefined) note.hidden = !always;
    else show(last);
    void hasAccess(ctx, key).then((ok) => { if (ok !== last) show(ok); });
    return el('div', {className:'perm'}, node, note);
  }
  if (n?.key !== key) return node;
  const note = el('p', { className: 'perm-note', role: 'status' }, el('span', {}, n.text));
  if (n.page && ctx.openPage) {
    const { page } = n;
    note.append(button('Open settings page', 'btn', () => ctx.openPage?.(page)));
  }
  if (n.inline) {
    const { token, finish } = n.inline;
    const frame = ctx.doc.createElement('iframe');
    frame.title = 'Allow access';
    frame.src = ext().runtime.getURL('permission.html');
    frame.onload = () => {
      if (!frame.contentWindow || !frame.isConnected) return;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = (event) => {
        port1.close();
        if (frame.isConnected) finish(event.data === true);
      };
      const cx = frame.closest('.cx');
      const dark = cx?.getAttribute('data-theme') !== 'light';
      const sharp = cx?.getAttribute('data-corners') === 'sharp';
      frame.contentWindow.postMessage({ token, dark, sharp }, ext().runtime.getURL(''), [port2]);
    };
    note.append(frame);
  }
  return el('div', { className: 'perm' }, node, note);
}

/** Adds an entry to a list setting; says why when it can't. */
function addTo(ctx: ItemCtx, key: string, current: unknown[], entry: unknown, typed: string) {
  // The field may have been drawn before another tab added to the list.
  current = (getPath(ctx.settings(), key) as unknown[]) ?? current;
  const kept = (list: unknown[]) => getPath(merge(setPath(ctx.settings(), key, list)), key) as unknown[];
  if (kept([...current, entry]).length > current.length) return void set(ctx, key, [...current, entry]);
  const have = new Set(current.map((x) => JSON.stringify(x)));
  if (kept([entry, ...current]).some((x) => !have.has(JSON.stringify(x)))) return void ctx.toast('The list is full. Remove one first.');
  const alone = kept([entry]);
  ctx.toast(alone.length === 1 && have.has(JSON.stringify(alone[0])) ? `“${typed}” is already in the list.` : `Not added: “${typed}” doesn’t fit this list.`);
}

// --- Small parts -------------------------------------------------------------------------------

export function field(label: string, hint: string | undefined, control?: Node): HTMLElement {
  const text = el('span', { className: 'text' }, el('span', { className: 'name' }, label));
  if (hint) text.append(el('span', { className: 'hint' }, hint));
  return el('div', { className: 'row static' }, text, ...(control ? [control] : []));
}

function textInput(value: string, placeholder: string, onsave: (v: string) => void, label: string): HTMLInputElement {
  const input = inputEl({ type: 'text', value, placeholder, className: 'input' });
  // What was drawn, to tell typing that isn't saved yet from the field as drawn.
  input.dataset.base = value;
  input.setAttribute('aria-label', label);
  input.addEventListener('change', () => onsave(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
  return input;
}

function removeButton(label: string, onclick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className: 'icon', title: label, ariaLabel: label }, icon(ICON.x));
  b.addEventListener('click', onclick);
  return b;
}

export function button(text: string, className: string, onclick: () => void): HTMLButtonElement {
  const b = el('button', { type: 'button', className }, text);
  b.addEventListener('click', onclick);
  return b;
}

// --- Items -------------------------------------------------------------------------------------

function namesItem(ctx: ItemCtx, item: Extract<Item, { kind: 'names' }>): HTMLElement {
  const list = (getPath(ctx.settings(), item.key) as string[]) ?? [];
  const wrap = el('div', { className: 'block' });
  const head = el('div', { className: 'text' }, el('span', { className: 'name' }, item.label));
  if (item.hint) head.append(el('span', { className: 'hint' }, item.hint));
  wrap.append(head);
  const chips = el('div', { className: 'chips' });
  for (const [i, n] of list.entries()) {
    const shown = item.durations ? lengthText(Number(n), item.durations) : n;
    chips.append(el('span', { className: 'chip' }, shown, removeButton(`Remove ${shown}`, () => {
      // The features need one length to offer: an empty list would quietly become the defaults.
      if (item.durations && list.length === 1) return ctx.toast('Keep at least one length.');
      void editEntry(ctx, item.key, list, i, () => null);
    })));
  }
  const add = textInput(
    '',
    item.placeholder,
    (v) => {
      const typed = v.trim();
      let value: unknown = item.raw ? typed.toLowerCase() : v;
      if (!typed) return;
      if (item.channels) {
        value = channelEntry(typed);
        if (!value) return ctx.toast('Type a channel name, twitch:name, kick:name or its address.');
      }
      const packed = typed.replace(/\s+/g, '');
      if (item.durations === 's') value = parseDuration(packed) ?? value;
      if (item.durations === 'min') value = packed.toLowerCase();
      addTo(ctx, item.key, list, value, typed);
    },
    `Add to ${item.label}`,
  );
  wrap.append(chips, add);
  return wrap;
}

/** `where` tells one row's controls from the next row's, for screen readers. */
function ruleControl(f: RuleField, rule: Record<string, unknown>, onchange: (v: unknown) => void, where?: string): HTMLElement {
  const current = getPath(rule, f.key);
  const name = where ? `${f.label}, ${where}` : f.label;
  if (f.kind === 'choice') {
    const select = document.createElement('select');
    select.className = 'input select';
    for (const [value, label] of f.options ?? []) {
      const o = document.createElement('option');
      o.value = value;
      o.textContent = label;
      select.append(o);
    }
    select.value = typeof current === 'string' ? current : '';
    select.setAttribute('aria-label', name);
    if (f.hint) select.title = f.hint;
    select.addEventListener('change', () => onchange(select.value));
    return el('label', { className: 'check' }, f.label, select);
  }
  if (f.kind === 'list') {
    const t = textInput(Array.isArray(current) ? current.join(', ') : '', f.placeholder ?? '', (v) => onchange(v.split(/[\s,]+/).filter(Boolean)), name);
    if (f.hint) t.title = f.hint;
    return t;
  }
  if (f.kind === 'bool') {
    const input = inputEl({ type: 'checkbox', className: 'box', checked: current === true });
    input.setAttribute('aria-label', name);
    input.addEventListener('change', () => onchange(input.checked));
    const l = el('label', { className: 'check' }, input, f.label);
    if (f.hint) l.title = f.hint;
    return l;
  }
  if (f.kind === 'color') {
    const value = typeof current === 'string' ? current : '';
    // An unset swatch shows the default color, faded; it isn't stored.
    const input = inputEl({ type: 'color', value: value || (f.fallback ?? '#ff6b6b'), className: value ? 'swatch' : 'swatch unset' });
    input.setAttribute('aria-label', name);
    input.title = f.hint ?? f.label;
    input.addEventListener('change', () => onchange(input.value));
    const parts: Node[] = [input];
    if (value) parts.push(removeButton(where ? `Default color, ${where}` : 'Default color', () => onchange('')));
    return el('span', { className: 'colour' }, ...parts);
  }
  const t = textInput(String(current ?? ''), f.placeholder ?? '', (v) => onchange(v), name);
  if (f.hint) t.title = f.hint;
  return t;
}

/** Rule rows whose conditions are folded open (kept across redraws, which follow every change). */
const openGroups = new Set<string>();

/** How many of a group's fields are set, for its summary. */
const setCount = (fields: RuleField[], rule: Record<string, unknown>) =>
  fields.filter((f) => {
    const v = getPath(rule, f.key);
    return v === true || (typeof v === 'string' && v !== '') || (Array.isArray(v) && v.length > 0);
  }).length;

/** A fixed object's fields in one row (`flags`): each change saves that field. */
function flagsItem(ctx: ItemCtx, item: Extract<Item, { kind: 'flags' }>): HTMLElement {
  const obj = (getPath(ctx.settings(), item.key) as Record<string, unknown>) ?? {};
  const row = el('span', { className: 'flags' });
  for (const f of item.fields) row.append(ruleControl(f, obj, (v) => void set(ctx, `${item.key}.${f.key}`, v), item.label));
  return field(item.label, item.hint, row);
}

function rulesItem(ctx: ItemCtx, item: Extract<Item, { kind: 'rules' }>): HTMLElement {
  const rules = (getPath(ctx.settings(), item.key) as Record<string, unknown>[]) ?? [];
  const wrap = el('div', { className: 'rules' });
  rules.forEach((rule, i) => {
    const row = el('div', { className: 'rule' });
    const groups = new Map<string, HTMLElement>();
    for (const f of item.fields) {
      // What was typed and turned down stays there to be corrected.
      const no = ctx.ruleError;
      const drawn = no?.key === item.key && no.index === i && no.field === f.key && typeof no.typed === 'string' ? setPath(rule, f.key, no.typed) : rule;
      const control = ruleControl(f, drawn, (v) => {
        const changed = setPath(rule, f.key, v);
        // A regex that can freeze chat is turned down here (and ignored if it's stored anyway).
        const pattern = typeof changed.pattern === 'string' ? changed.pattern : typeof changed.name === 'string' ? changed.name : null;
        const problem = changed.regex === true && pattern !== null ? regexProblem(pattern) : null;
        if (problem) return ctx.refuse({ key: item.key, index: i, text: problem, field: f.key, typed: v });
        void editEntry(ctx, item.key, rules, i, (r) => setPath(r, f.key, v));
      }, `${item.label} rule ${i + 1}`);
      if (!f.group) {
        row.append(control);
        continue;
      }
      // Conditions fold into a "details" of their own, so the row stays short.
      let box = groups.get(f.group);
      if (!box) {
        const id = `${item.key}:${i}:${f.group}`;
        const inGroup = item.fields.filter((x) => x.group === f.group);
        const n = setCount(inGroup, rule);
        const details = el('details', { className: 'rule-group' }, el('summary', {}, n ? `${f.group} (${n})` : f.group));
        details.open = openGroups.has(id);
        details.addEventListener('toggle', () => (details.open ? openGroups.add(id) : openGroups.delete(id)));
        box = el('div', { className: 'rule-group-body' });
        details.append(box);
        groups.set(f.group, box);
        row.append(details);
      }
      box.append(control);
    }
    const what = String(rule[item.fields[0]!.key] ?? '');
    row.append(removeButton(`Remove ${item.label} rule ${i + 1}${what ? `: ${what}` : ''}`, () => editEntry(ctx, item.key, rules, i, () => null)));
    wrap.append(row);
    const stored = rule.regex === true && typeof rule.pattern === 'string' ? regexProblem(rule.pattern) : null;
    const shown = ctx.ruleError?.key === item.key && ctx.ruleError.index === i ? ctx.ruleError.text : stored ? `Not used: ${stored}` : null;
    if (shown) wrap.append(el('p', { className: 'field-error', role: 'alert' }, shown));
  });
  // A new rule needs its pattern first: the field adds it once something is typed.
  const first = item.fields[0]!;
  const add = el('div', { className: 'rule new' });
  add.append(textInput('', `Add: ${first.placeholder ?? first.label}`, (v) => v.trim() && addTo(ctx, item.key, rules, { ...item.blank, [first.key]: v.trim() }, v.trim()), `Add ${item.label}`));
  wrap.append(add);
  return wrap;
}

/** The provider switches with their order (also on Home). */
export function providers(ctx: ItemCtx, withOrder = true): HTMLElement {
  const panel = el('div', { className: 'panel' });
  const s = ctx.settings();
  s.order.forEach((id: ProviderId, i) => {
    const row = toggle(PROVIDER_LABEL[id], s.emotes[id], (on) => ctx.update(setEmotes(ctx.settings(), id, on)), providerHint(id));
    row.querySelector('input')?.setAttribute('aria-label', `${PROVIDER_LABEL[id]} emotes`);
    if (withOrder) {
      const up = el('button', { type: 'button', className: 'icon', title: 'Wins earlier', ariaLabel: `Move ${PROVIDER_LABEL[id]} up`, disabled: i === 0 }, icon(ICON.up));
      const down = el('button', { type: 'button', className: 'icon', title: 'Wins later', ariaLabel: `Move ${PROVIDER_LABEL[id]} down`, disabled: i === s.order.length - 1 }, icon(ICON.down));
      up.addEventListener('click', (e) => (e.preventDefault(), ctx.update(move(ctx.settings(), id, -1))));
      down.addEventListener('click', (e) => (e.preventDefault(), ctx.update(move(ctx.settings(), id, 1))));
      row.insertBefore(el('span', { className: 'order' }, up, down), row.lastChild);
    }
    panel.append(row);
  });
  return panel;
}

function cosmetics(ctx: ItemCtx): HTMLElement {
  const panel = el('div', { className: 'panel' });
  const s = ctx.settings();
  for (const id of Object.keys(COSMETIC_LABEL) as (keyof Settings['cosmetics'])[]) {
    panel.append(toggle(COSMETIC_LABEL[id], s.cosmetics[id], (on) => ctx.update(setCosmetics(ctx.settings(), id, on)), id === '7tv' || id === 'cyextv' ? 'Badges and name paints' : 'Badges'));
  }
  return panel;
}

const PLATFORM_NAME = { twitch: 'Twitch', kick: 'Kick' } as const;

function notesItem(ctx: ItemCtx): HTMLElement {
  const { notes } = ctx;
  const all = Object.entries(notes.all()).sort(([a], [b]) => a.localeCompare(b));
  if (!all.length) return el('p', { className: 'hint block' }, 'None yet. Open someone’s usercard in chat to add a nickname or a note.');
  const wrap = el('div', { className: 'rules' });
  for (const [key, entry] of all) {
    const who = splitNoteKey(key);
    if (!who) continue;
    const { platform, login } = who;
    const name = `${login} on ${PLATFORM_NAME[platform]}`;
    // Saved onto the entry as it is now, so a note added in chat meanwhile isn't undone by the other field.
    const now = () => notes.get(platform, login) ?? { nick: '', note: '' };
    const row = el('div', { className: 'rule' });
    const nick = textInput(entry.nick, 'Nickname', (v) => void saved(ctx, notes.set(platform, login, { ...now(), nick: v })), `Nickname for ${name}`);
    nick.maxLength = NICK_MAX;
    const note = textInput(entry.note, 'Note', (v) => void saved(ctx, notes.set(platform, login, { ...now(), note: v })), `Note for ${name}`);
    note.maxLength = NOTE_MAX;
    const color = ruleControl({ key: 'color', label: `Name color for ${name}`, kind: 'color', hint: 'Clear it to use theirs.' }, { color: entry.color ?? '' }, (v) => void saved(ctx, notes.set(platform, login, { ...now(), color: String(v) })));
    row.append(
      el('span', { className: 'login' }, login, el('span', { className: 'hint' }, PLATFORM_NAME[platform])),
      nick,
      note,
      color,
      removeButton(`Remove ${name}`, () => void saved(ctx, notes.set(platform, login, { nick: '', note: '', color: '' }))),
    );
    wrap.append(row);
  }
  return wrap;
}

function hiddenEmotesItem(ctx: ItemCtx): HTMLElement {
  const { hidden } = ctx;
  const all = hidden.list();
  if (!all.length) return el('p', { className: 'hint block' }, 'None yet. Right-click an emote in chat to hide it.');
  const panel = el('div', { className: 'panel' });
  for (const e of all) {
    const text = el('span', { className: 'text' }, el('span', { className: 'name clip', title: e.name }, e.name), el('span', { className: 'hint' }, PROVIDER_LABEL[e.provider]));
    const kids: Node[] = [];
    if (e.url) {
      const img = el('img', { className: 'emote-thumb', src: e.url, alt: '' });
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      kids.push(img);
    }
    const unhide = button('Show', 'link', () => {
      void saved(ctx, hidden.remove(e)).then((ok) => ok && ctx.toast(`${e.name} is shown again.`, () => void saved(ctx, hidden.add(e))));
    });
    unhide.setAttribute('aria-label', `Show ${e.name}`);
    panel.append(el('div', { className: 'row static' }, ...kids, text, unhide));
  }
  if (all.length > 1) {
    panel.append(
      button('Show all', 'wide', () => {
        const before = hidden.list();
        void saved(ctx, hidden.set([])).then((ok) => ok && ctx.toast('All emotes are back.', () => void saved(ctx, hidden.set(before))));
      }),
    );
  }
  return panel;
}

const COMMAND_NAMES = 'Use letters, digits, _ and -, up to 25, and each name once.';

/** A new command being saved: drawn again in its fields when that fails. */
let newCommand: { name: string; body: string } | null = null;

/** A list kept on this device (quick replies, custom commands, emote aliases), edited in place. */
function localListItem(ctx: ItemCtx, item: Extract<Item, { kind: 'localList' }>): HTMLElement {
  const lists = ctx.lists;
  if (!lists) return el('p', { className: 'hint block' }, 'Not available here.');
  const wrap = el('div', { className: 'rules' });
  if (item.list === 'quickReplies') {
    const all = lists.quickReplies.list();
    all.forEach((text, i) => {
      const input = textInput(text, 'Phrase', (v) => void saved(ctx, lists.quickReplies.edit(all, i, () => v)), `Quick reply ${i + 1}`);
      input.maxLength = QUICK_LENGTH;
      wrap.append(el('div', { className: 'rule' }, input, removeButton('Remove this reply', () => void saved(ctx, lists.quickReplies.edit(all, i, () => null)))));
    });
    if (all.length < QUICK_MAX) {
      const add = textInput('', 'Add: a phrase', (v) => v.trim() && void saved(ctx, lists.quickReplies.set([...lists.quickReplies.list(), v])), 'Add a quick reply');
      add.maxLength = QUICK_LENGTH;
      wrap.append(el('div', { className: 'rule new' }, add));
    }
    return wrap;
  }
  if (item.list === 'commands') {
    const all = lists.commands.list();
    all.forEach((c, i) => {
      /** One that can't be used would be dropped from the list: the field gets its old words back instead. */
      const save = (field: HTMLInputElement, change: Partial<typeof c>) => {
        const next = all.map((x, at) => (at === i ? { ...x, ...change } : x));
        if (readCommands(next).length === all.length) return void saved(ctx, lists.commands.edit(all, i, (x) => ({ ...x, ...change })));
        field.value = field.dataset.base!;
        ctx.toast(change.body === undefined ? COMMAND_NAMES : 'Add something to send, or use × to remove it.');
      };
      const name = textInput(`/${c.name}`, '/name', (v) => save(name, { name: v }), `Name of /${c.name}`);
      const body = textInput(c.body, 'What it sends', (v) => save(body, { body: v }), `What /${c.name} sends`);
      body.maxLength = COMMAND_BODY_MAX;
      wrap.append(el('div', { className: 'rule' }, name, body, removeButton(`Remove /${c.name}`, () => void saved(ctx, lists.commands.edit(all, i, () => null)))));
    });
    if (all.length < COMMANDS_MAX) {
      const name = textInput('', 'Add: /name', () => {}, 'New command name');
      const body = textInput('', 'What it sends, like: hi {1}, welcome to {channel}', () => {}, 'What the new command sends');
      body.maxLength = COMMAND_BODY_MAX;
      if (newCommand && readCommands([...all, newCommand]).length > all.length) [name.value, body.value] = [newCommand.name, newCommand.body];
      const save = () => {
        const typed = { name: name.value, body: body.value };
        if (!typed.name.trim() || !typed.body.trim()) return;
        const now = lists.commands.list();
        if (readCommands([...now, typed]).length === now.length) return void ctx.toast(COMMAND_NAMES);
        newCommand = typed;
        // Empty again before the list is drawn with it, or the row would be kept as not saved yet.
        name.value = body.value = '';
        void saved(ctx, lists.commands.set([...now, typed])).then(() => {
          if (newCommand === typed) newCommand = null;
        });
      };
      name.addEventListener('change', save);
      body.addEventListener('change', save);
      wrap.append(el('div', { className: 'rule new' }, name, body));
    }
    return wrap;
  }
  const all = lists.aliases.list();
  if (!all.length) return el('p', { className: 'hint block' }, 'None yet. Right-click an emote in chat and pick Rename for me.');
  all.forEach((a, i) => {
    const input = textInput(a.alias, a.name, (v) => void saved(ctx, lists.aliases.edit(all, i, (x) => (v.trim() ? { ...x, alias: v } : null))), `Your name for ${a.name}`);
    wrap.append(el('div', { className: 'rule' }, el('span', { className: 'login' }, a.name, el('span', { className: 'hint' }, PROVIDER_LABEL[a.provider])), input, removeButton(`Remove your name for ${a.name}`, () => void saved(ctx, lists.aliases.edit(all, i, () => null)))));
  });
  return wrap;
}

function shortcutsItem(item: Extract<Item, { kind: 'shortcuts' }>): HTMLElement {
  const dl = el('dl', { className: 'keys' });
  for (const [k, what] of item.keys) dl.append(el('dt', {}, ...k.split(/(\+|, )/).map((p) => (p === '+' || p === ', ' ? p : el('kbd', {}, p)))), el('dd', {}, what));
  return dl;
}

/** The settings page at Backup, which saves the file for the menu over a site too. */
const BACKUP_PAGE = 'options.html#extension/backup';

const BACKED_UP = 'your settings, nicknames, notes, hidden emotes, quick replies, custom commands and names for emotes';

function backupItem(ctx: ItemCtx): HTMLElement {
  const { notes, hidden, doc } = ctx;
  const exportButton = button('Export', 'btn', () => {
    const lists = ctx.lists && { quickReplies: ctx.lists.quickReplies.list(), commands: ctx.lists.commands.list(), aliases: ctx.lists.aliases.list() };
    const file = backupFile(ctx.settings(), notes.all(), new Date(), hidden.list(), lists);
    const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
    const a = el('a', { href: url, download: file.name });
    (doc.body ?? doc.documentElement).append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    ctx.toast(`Saved ${file.name}.`);
  });
  const picker = inputEl({ type: 'file' });
  picker.accept = 'application/json,.json';
  picker.hidden = true;
  // The file is read when picked; replacing everything takes a second click (like Reset below).
  let pending: Extract<Imported, { ok: true }> | null = null;
  let importArmed: ReturnType<typeof setTimeout> | null = null;
  const disarm = () => {
    if (importArmed) clearTimeout(importArmed);
    importArmed = null;
    pending = null;
    importButton.textContent = 'Import';
  };
  async function applyImport(result: Extract<Imported, { ok: true }>) {
    const before = ctx.settings();
    const beforeNotes = notes.all();
    const beforeHidden = hidden.list();
    const lists = ctx.lists;
    const listsBefore = lists && { quickReplies: lists.quickReplies.list(), commands: lists.commands.list(), aliases: lists.aliases.list() };
    const setLists = async (next: Extract<Imported, { ok: true }>['lists']) => {
      if (!lists) return true;
      const saved = [
        !next.quickReplies || (await lists.quickReplies.setAll(next.quickReplies)),
        !next.commands || (await lists.commands.setAll(next.commands)),
        !next.aliases || (await lists.aliases.setAll(next.aliases)),
      ];
      return saved.every(Boolean);
    };
    // Settings first: when they don't save, nothing else is touched (no half import).
    if (!(await ctx.apply(() => merge(result.settings)))) return;
    const allSaved = [!result.notes || (await notes.setAll(result.notes)), !result.hidden || (await hidden.setAll(result.hidden)), await setLists(result.lists)].every(Boolean);
    const undo = () => {
      void saved(ctx, notes.setAll(beforeNotes));
      void saved(ctx, hidden.setAll(beforeHidden));
      if (listsBefore) void saved(ctx, setLists(listsBefore));
      void applyAndGiveBack(ctx, () => before);
    };
    const done = allSaved ? 'Imported.' : 'Settings imported, but some notes or lists couldn’t be saved.';
    const said = `${done} ${importNotice(result)}`.trim();
    ctx.toast(said, undo);
    await giveBack(ctx);
    if (await lacksAccess(ctx)) ctx.toast(`${said} Some of it needs browser access: search for “browser access” to allow it.`, undo);
  }
  picker.addEventListener('change', async () => {
    const f = picker.files?.[0];
    if (!f) return;
    // A file that can't be read leaves nothing armed.
    disarm();
    const result = readBackup(await f.text());
    picker.value = '';
    if (!result.ok) return ctx.toast(result.error);
    pending = result;
    importButton.textContent = 'Click again to replace';
    importArmed = setTimeout(disarm, 8000);
    ctx.toast(`This replaces ${BACKED_UP}. Click again to import.`);
  });
  const importButton = button('Import', 'btn', () => {
    if (!pending) return picker.click();
    const go = pending;
    disarm();
    void applyImport(go);
  });
  importButton.dataset.wide = 'Click again to replace';
  // Of this button only: drawn anew it asks again, as its label says.
  let resetArmed: ReturnType<typeof setTimeout> | null = null;
  const reset = button('Reset everything', 'btn danger', () => {
    if (!resetArmed) {
      reset.textContent = 'Click again to reset';
      resetArmed = setTimeout(() => {
        resetArmed = null;
        reset.textContent = 'Reset everything';
      }, 4000);
      return;
    }
    clearTimeout(resetArmed);
    resetArmed = null;
    const before = ctx.settings();
    void applyAndGiveBack(ctx, () => DEFAULTS);
    ctx.toast('Everything is back to default.', () => void applyAndGiveBack(ctx, () => before));
  });
  reset.dataset.wide = 'Click again to reset';
  return el(
    'div',
    { className: 'panel' },
    // The browser tells a page of every download in it, one from our closed menu too, and a file made
    // there is the page's to read: over a site our own page makes it.
    ctx.openPage
      ? field('Export', 'Saved from the settings page, so this site never sees the file.', pageLink(ctx, BACKUP_PAGE, 'Open settings page'))
      : field('Export', 'Downloads a .json file.', exportButton),
    field('Import', `Replaces ${BACKED_UP}.`, el('span', {}, importButton, picker)),
    field('Reset everything', 'Back to the defaults. Nicknames, notes and lists stay.', reset),
  );
}

/** A link to an extension page: a plain link on the extension's own pages, a button in a site's page. */
export function pageLink(ctx: ItemCtx, href: string, text: string, className = 'btn'): HTMLElement {
  if (ctx.openPage) return button(text, className, () => ctx.openPage!(href));
  return el('a', { className, href, target: '_blank', rel: 'noreferrer' }, text);
}

/** A stored length as people read it; followers-only counts in minutes, where 0 is anyone. */
const lengthText = (n: number, unit: 's' | 'min') => (unit === 's' ? formatDuration(n) : n ? formatDuration(n * 60) : 'Any follower');

/** What an emptied number field stands for: 0 where that is a choice ("Like the site"), else the default. */
const cleared = (item: Extract<Item, { kind: 'number' }>): number => (item.zero ? 0 : Number(getPath(DEFAULTS, item.key)));

/** What a number field takes, said under its hint. */
function rangeText(item: Extract<Item, { kind: 'number' }>): string {
  // Where empty stands for 0, the range starts at 1.
  const min = item.zero && item.min === 0 ? 1 : item.min;
  if (item.unit === 's') return `${formatDuration(min)} to ${formatDuration(item.max)}.`;
  const n = (x: number) => x.toLocaleString('de-DE');
  return `${n(min)} to ${n(item.max)}${item.unit === '%' ? '' : ' '}${item.unit}.`;
}

/** Past this many options, or this many letters in them, a choice is a list to pick from: a row of buttons would be wider than the page. */
const MANY_OPTIONS = 4;
const MANY_LETTERS = 44;

/** One of a few: a segmented control, or a select when the options wouldn't fit in the row. */
function choiceControl(label: string, options: [string, string][], value: string, onpick: (v: string) => void): HTMLElement {
  if (options.length <= MANY_OPTIONS && options.reduce((n, [, text]) => n + text.length, 0) <= MANY_LETTERS) return segmented(label, options, value, onpick);
  const select = document.createElement('select');
  select.className = 'input select';
  for (const [v, text] of options) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = text;
    select.append(o);
  }
  select.value = value;
  select.setAttribute('aria-label', label);
  select.addEventListener('change', () => onpick(select.value));
  return select;
}

/** An item, greyed out while the setting it depends on is off (its hint names that setting). */
export function itemNode(ctx: ItemCtx, item: Item): HTMLElement {
  const node = drawItem(ctx, item);
  if (!unmet(ctx.settings(), item)) return node;
  (node.matches('.row') ? node : node.querySelector('.row'))?.classList.add('off');
  for (const c of node.querySelectorAll<HTMLButtonElement | HTMLInputElement | HTMLSelectElement>('button, input, select')) c.disabled = true;
  return node;
}

function drawItem(ctx: ItemCtx, item: Item): HTMLElement {
  const s = ctx.settings();
  switch (item.kind) {
    case 'color': {
      const input = inputEl({ type: 'color', value: String(getPath(s, item.key)), className: 'input accent-picker' });
      input.setAttribute('aria-label', item.label);
      input.addEventListener('change', () => set(ctx, item.key, input.value));
      return field(item.label, item.hint, el('span', { className: 'unit' }, input.value, input));
    }
    case 'toggle':
      return withPermissionNote(ctx, item.key, toggle(item.label, getPath(s, item.key) === true, (on) => setGuarded(ctx, item.key, on), item.hint));
    case 'choice':
      return withPermissionNote(ctx, item.key, field(item.label, item.hint, choiceControl(item.label, item.options, String(getPath(s, item.key)), (v) => setGuarded(ctx, item.key, v))));
    case 'number': {
      const value = Number(getPath(s, item.key)) || 0;
      const hint = [item.hint, rangeText(item)].filter(Boolean).join(' ');
      if (item.unit === 's') {
        const shown = value || !item.zero ? formatDuration(value) : '';
        const t = textInput(shown, item.zero ?? '', (v) => {
          const typed = v.replace(/\s+/g, '');
          const zero = item.min === 0 && /^0+[smhdw]?$/i.test(typed);
          const next = !typed ? cleared(item) : zero ? 0 : parseDuration(typed);
          if (next !== null) {
            if (!typed && next) t.value = formatDuration(next);
            return void set(ctx, item.key, next);
          }
          t.value = shown;
          ctx.toast('Type a length like 10s, 5m, 1h or 1d.');
        }, item.label);
        t.className = 'input num';
        return field(item.label, hint, t);
      }
      const input = inputEl({ type: 'number', min: String(item.min), max: String(item.max), value: value || !item.zero ? String(value) : '', placeholder: item.zero ?? '', className: 'input num' });
      input.setAttribute('aria-label', item.label);
      input.addEventListener('change', () => {
        const next = input.value === '' ? cleared(item) : Number(input.value);
        if (input.value === '' && next) input.value = String(next);
        void set(ctx, item.key, next);
      });
      return field(item.label, hint, el('span', { className: 'unit' }, input, item.unit));
    }
    case 'names':
      return namesItem(ctx, item);
    case 'rules':
      return rulesItem(ctx, item);
    case 'flags':
      return flagsItem(ctx, item);
    case 'providers':
      return providers(ctx);
    case 'cosmetics':
      return cosmetics(ctx);
    case 'notes':
      return notesItem(ctx);
    case 'hiddenEmotes':
      return hiddenEmotesItem(ctx);
    case 'shortcuts':
      return shortcutsItem(item);
    case 'localList':
      return localListItem(ctx, item);
    case 'backup':
      return backupItem(ctx);
    case 'sync':
      return el('div', { className: 'sync-fit' }, syncBlock({ own: ctx.permissions === 'request', openSettings: (page) => (ctx.openPage ? ctx.openPage(page) : void window.open(page, '_blank', 'noreferrer')) }));
    case 'compat':
      return compatItem(ctx);
    case 'link':
      return field(item.label, item.hint, pageLink(ctx, item.href, item.text));
  }
}
