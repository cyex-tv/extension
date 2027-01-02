// The settings menu's logic, apart from the menu: search, "reset this group", and the backup file.
import { CLICK_KEYS, NAME_DEFAULTS } from '../features/chat-settings';
import { HIDDEN_EMOTES_KEY, type HiddenEmote, readHidden } from '../features/cleanup/hide-emote';
import { ALIASES_KEY, COMMANDS_KEY, type CustomCommand, type EmoteAlias, QUICK_REPLIES_KEY, readAliases, readCommands, readQuickReplies } from '../features/composer/lists';
import { NOTES_KEY, type Notes, readNotes } from '../features/people/notes';
import { cardButton } from '../features/tools-settings';
import { needsPermission } from '../permissions';
import { DEFAULTS, type Settings, compact, fits, merge } from '../settings';
import { type Category, type Item, type Section, type SubPage, getPath, setPath } from './schema';

/** The settings an item stands for (drawn items name theirs; info-only items have none). */
export function itemKeys(item: Item): string[] {
  switch (item.kind) {
    case 'providers':
      return ['emotes', 'order'];
    case 'cosmetics':
      return ['cosmetics'];
    case 'notes':
    case 'hiddenEmotes':
    case 'localList':
    case 'link':
    case 'shortcuts':
    case 'backup':
    case 'compat':
    case 'sync':
      return [];
    default:
      return [item.key];
  }
}

export const sectionKeys = (s: Section): string[] => s.items.flatMap(itemKeys);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Whether every setting in the section is at its default (nothing to reset). */
export function isDefault(settings: Settings, s: Section): boolean {
  return sectionKeys(s).every((k) => same(getPath(settings, k), getPath(DEFAULTS, k)));
}

/** The settings with this section back at the defaults; everything else untouched. */
export function resetSection(settings: Settings, s: Section): Settings {
  return merge(sectionKeys(s).reduce<Settings>((acc, k) => setPath(acc, k, structuredClone(getPath(DEFAULTS, k))), settings));
}

/** Undo for a section reset: that section's keys as they were in `before`, everything else as in `settings`. */
export function restoreSection(settings: Settings, s: Section, before: Settings): Settings {
  return merge(sectionKeys(s).reduce<Settings>((acc, k) => setPath(acc, k, structuredClone(getPath(before, k))), settings));
}

/** What a search matches: the item's words, its section's, its sub-page's and its category's. */
function words(category: Category, page: SubPage, section: Section, item: Item): string {
  const own = 'label' in item ? `${item.label} ${item.hint ?? ''}` : '';
  const fields = 'fields' in item ? item.fields.map((f) => `${f.label} ${f.hint ?? ''}`).join(' ') : '';
  const choices = item.kind === 'choice' ? item.options.map(([, text]) => text).join(' ') : item.kind === 'link' ? `${item.text} setup` : '';
  const permission = 'key' in item && needsPermission(item.key) ? 'permissions browser access privacy' : '';
  return plain(`${category.title} ${page.title} ${section.title} ${section.hint ?? ''} ${own} ${fields} ${choices} ${permission} ${DRAWN[item.kind] ?? ''} ${ALSO['key' in item ? item.key : item.kind] ?? ''}`);
}

/** Words for the items the menu draws itself. */
const DRAWN: Partial<Record<Item['kind'], string>> = {
  providers: 'cyex.tv 7TV BetterTTV BTTV FrankerFaceZ order emotes',
  cosmetics: 'badges paints cyex deck',
  hiddenEmotes: 'hidden emotes unhide show again',
  compat: 'compatibility 7TV BetterTTV BTTV FrankerFaceZ other extensions run alongside draw anyway',
  backup: 'export import backup file reset everything',
  localList: 'alias rename quick replies custom commands',
  notes: 'nickname note color',
};

/** Everyday words for a setting that its own text doesn't use, by its key (or its kind, for drawn items). */
export const ALSO: Record<string, string> = {
  theme: 'dark mode light mode',
  corners: 'roundness',
  twitchCorners: 'roundness',
  animations: 'performance freeze gif',
  animateOnlyFocused: 'performance',
  nameFonts: 'typeface username lettering',
  sevenPresence: 'privacy',
  shareEmoteCounts: 'privacy',
  disabledChannels: 'disable block turn off',
  overrideOthers: 'draw anyway',
  'chat.hiddenPeople': 'block mute ignore user',
  'chat.hiddenIn': 'block mute ignore user',
  'highlight.muted': 'mute',
  'chat.mentionSound': 'mute',
  'chat.volume': 'mute',
  'chat.highlights': 'keyword',
  'chat.ignores': 'keyword block replace censor',
  'chat.repeats': 'spam copypasta',
  'similar.mode': 'spam copypasta near-duplicates',
  'mod.modesMenu': 'r9k',
  'chat.fontSize': 'zoom resize font size',
  'chat.emoteScale': 'zoom resize',
  'chat.lineHeight': 'line spacing',
  'chat.compact': 'line spacing density',
  'chat.readableColors': 'contrast',
  'highlight.opacity': 'opacity',
  'chat.alternate': 'zebra',
  'chat.lastRead': 'unread',
  'chat.scrollback': 'scrollback messages limit performance',
  'chat.pauseOnHover': 'freeze',
  'chat.pauseKey': 'freeze hotkey',
  'chat.shortcuts': 'hotkey keybind',
  'streamer.shortcut': 'hotkey obs',
  'streamer.when': 'obs privacy',
  'chat.tabComplete': 'autocomplete tab complete',
  'chat.tabPreview': 'autocomplete tab carousel preview',
  'composer.colon': 'autocomplete',
  'composer.commandCompletion': 'autocomplete',
  'composer.quickReplies': 'quick reply macro',
  'composer.commands': 'macro',
  'chat.emoteMenu': 'picker',
  'chat.emoteMenuOnly': 'picker',
  'page.whispers': 'fullscreen',
  'page.replay': 'vod',
  localList: 'macro quick reply',
  shortcuts: 'hotkey keybind resize',
  backup: 'sync transfer',
  link: 'onboarding welcome page',
};

/** Lower case, one spelling each for color, side bar and usercard, and either apostrophe. */
const plain = (s: string) => s.toLowerCase().replace(/colour/g, 'color').replace(/side bar/g, 'sidebar').replace(/user card/g, 'usercard').replace(/’/g, "'");

/** Whether a search is after the changelog, which isn't a setting. */
export const wantsChangelog = (query: string) => {
  const terms = plain(query).split(/\s+/).filter(Boolean);
  return terms.length > 0 && terms.every((t) => "changelog version what's new updates".includes(t));
};

export type Hit = { category: Category; page: SubPage; section: Section; items: Item[] };

/** Sections with the items that match every word of the query, in menu order. */
export function search(categories: Category[], query: string): Hit[] {
  const terms = plain(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out: Hit[] = [];
  for (const category of categories) {
    for (const page of category.pages) {
      for (const section of page.sections) {
        const items = section.items.filter((i) => terms.every((t) => words(category, page, section, i).includes(t)));
        if (items.length) out.push({ category, page, section, items });
      }
    }
  }
  return out;
}

/** Search hits grouped by category, in menu order (the menu shows one block per category). */
export function groupHits(hits: Hit[]): { category: Category; hits: Hit[] }[] {
  const out: { category: Category; hits: Hit[] }[] = [];
  for (const h of hits) {
    const last = out[out.length - 1];
    if (last?.category === h.category) last.hits.push(h);
    else out.push({ category: h.category, hits: [h] });
  }
  return out;
}

// The backup file: the settings (only what differs from the defaults) and, from this device, the
// nicknames and notes, the hidden emotes, quick replies, custom commands and names for emotes.
// Nothing else from the browser goes in it.
export const BACKUP_APP = 'cyex.tv extension';
/**
 * 3: the three lists of this device. 2: notes are keyed `platform:login` (version 1 files, keys by
 * login alone, are all Twitch). Older files still read; what they don't carry is left alone.
 */
export const BACKUP_VERSION = 3;
/** Above the biggest file this can write (500 long notes). */
const BACKUP_MAX_BYTES = 2 * 1024 * 1024;

export type BackupLists = { quickReplies: string[]; commands: CustomCommand[]; aliases: EmoteAlias[] };

export function backupFile(settings: Settings, notes: Notes, now: Date, hidden: readonly HiddenEmote[] = [], lists?: BackupLists): { name: string; text: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const name = `cyextv-settings-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
  const own = lists && { [QUICK_REPLIES_KEY]: readQuickReplies(lists.quickReplies), [COMMANDS_KEY]: readCommands(lists.commands), [ALIASES_KEY]: readAliases(lists.aliases) };
  const body = { app: BACKUP_APP, version: BACKUP_VERSION, settings: compact(settings), [NOTES_KEY]: readNotes(notes), [HIDDEN_EMOTES_KEY]: readHidden([...hidden]), ...own };
  return { name, text: `${JSON.stringify(body, null, 2)}\n` };
}

export type Imported =
  | {
      ok: true;
      settings: Settings;
      notes: Notes | null;
      /** Null when the file has no list (older files); the current one is then left alone. */
      hidden: HiddenEmote[] | null;
      /** Each null when the file doesn't carry it. */
      lists: { [K in keyof BackupLists]: BackupLists[K] | null };
      /** Regex rules the file carried; they arrive switched off (as plain text) until you switch them on. */
      regexOff: number;
      /** How much in the file sends a command, and arrives so that it can't by surprise (see `switchSendsOff`). */
      sendsOff: SendsOff;
    }
  | { ok: false; error: string };

/** The settings with every regex rule's "Regex" switch off, and how many there were. */
export function switchRegexOff(settings: Settings): { settings: Settings; count: number } {
  let count = 0;
  const off = <T extends { regex?: boolean }>(rules: T[]): T[] =>
    rules.map((r) => {
      if (!r.regex) return r;
      count++;
      return { ...r, regex: false };
    });
  const chat = { ...settings.chat, highlights: off(settings.chat.highlights), ignores: off(settings.chat.ignores), people: off(settings.chat.people) };
  return { settings: { ...settings, chat }, count };
}

export const regexNotice = (n: number) => `${n} regex ${n === 1 ? 'rule was' : 'rules were'} imported switched off. Switch them on under Highlights or Filters once you’ve checked them.`;

export type SendsOff = { commands: number; clicks: number; buttons: number };

/**
 * The settings with nothing that sends a command by surprise, as a file can be someone else's, and how
 * many of each kind there were. Custom commands (they come beside the settings) have a switch, a click
 * on a name goes back to its default, and usercard buttons, which can't be switched off, are named
 * after what they send: a label can say anything.
 */
export function switchSendsOff(settings: Settings, commands: readonly CustomCommand[]): { settings: Settings; off: SendsOff } {
  const { names, card, composer } = settings;
  const sends = CLICK_KEYS.filter((k) => names.click[k] === 'timeout' || names.click[k] === 'ban');
  const click = { ...names.click, ...Object.fromEntries(sends.map((k) => [k, NAME_DEFAULTS.click[k]])) };
  const buttons = card.buttons.flatMap(({ command }) => cardButton({ command }) ?? []);
  return {
    settings: { ...settings, names: { ...names, click }, card: { ...card, buttons }, composer: { ...composer, commands: composer.commands && !commands.length } },
    off: { commands: commands.length, clicks: sends.length, buttons: buttons.length },
  };
}

/** What an import switched off or renamed, and where to turn to; '' when nothing was. */
export function importNotice({ regexOff, sendsOff: { commands, clicks, buttons } }: Pick<Extract<Imported, { ok: true }>, 'regexOff' | 'sendsOff'>): string {
  const says: string[] = [];
  if (regexOff) says.push(regexNotice(regexOff));
  if (commands) says.push(`${commands} custom ${commands === 1 ? 'command was' : 'commands were'} imported switched off. Switch “Custom commands” on under Writing once you’ve checked them.`);
  if (clicks) says.push(`${clicks} ${clicks === 1 ? 'click on a name that times out or bans was' : 'clicks on a name that time out or ban were'} imported switched off. Pick them again under Users if you want them.`);
  if (buttons) says.push(`${buttons} usercard ${buttons === 1 ? 'button was named after the command it sends' : 'buttons were named after the commands they send'}. Rename them under Users once you’ve checked them.`);
  return says.join(' ');
}

/** Reads a backup file. Unknown or broken values fall back to the defaults, like stored settings do. */
export function readBackup(text: string): Imported {
  if (text.length > BACKUP_MAX_BYTES) return { ok: false, error: 'That file is too big to be a settings file.' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file isn’t valid JSON.' };
  }
  const o = typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  if (!o || o.app !== BACKUP_APP || typeof o.settings !== 'object' || o.settings === null || Array.isArray(o.settings)) return { ok: false, error: 'That isn’t a cyex.tv settings file.' };
  if (typeof o.version !== 'number') return { ok: false, error: 'That isn’t a cyex.tv settings file.' };
  if (o.version > BACKUP_VERSION) return { ok: false, error: 'That file is from a newer version of the extension. Update it first.' };
  const commands = COMMANDS_KEY in o ? readCommands(o[COMMANDS_KEY]) : null;
  const { settings: plain, count } = switchRegexOff(merge(o.settings));
  const { settings: quiet, off } = switchSendsOff(plain, commands ?? []);
  // As it reads back from storage: a people rule without its regex is a plain name.
  const settings = merge(quiet);
  const size = fits(settings);
  if (!size.ok) return { ok: false, error: `That file’s settings are ${size.message.replace(/^Too big to sync/, 'too big to sync')}` };
  const lists = {
    quickReplies: QUICK_REPLIES_KEY in o ? readQuickReplies(o[QUICK_REPLIES_KEY]) : null,
    commands,
    aliases: ALIASES_KEY in o ? readAliases(o[ALIASES_KEY]) : null,
  };
  return { ok: true, settings, notes: NOTES_KEY in o ? readNotes(o[NOTES_KEY]) : null, hidden: HIDDEN_EMOTES_KEY in o ? readHidden(o[HIDDEN_EMOTES_KEY]) : null, lists, regexOff: count, sendsOff: off };
}
