import { slimScroll } from '../../ui/scrollbar';
import { arrangeCard, cardBody, cardTabClick, nativeTabs } from './card-layout';
import { sentAt } from '../looks/timestamps';
import { kickLineBadges } from './kick-card';
// Usercard messages: the latest messages of whoever's card is open, added to the site's own card.
// The messages seen in this tab (kept in memory for this session only, per channel) show at
// once. On Twitch the selected source can supply older pages and optional earlier names.
import { watchCard } from './card-watch';
import type { Find } from '../../chat/tokenize';
import { LOGS_GRANTED } from '../../permissions';
import { loginFromPath } from '../../sites/index';
import { Handover } from '../handover';
import { LOGS_EVENT } from '../names/clicks';
import type { Feature, FeatureContext, HeardInfo, MessageInfo } from '../types';
import {
  type CardLine,
  type CardPart,
  type LineSource,
  type NameChange,
  type SourceId,
  type LineBadge,
  type LineIdentity,
  FROM_TEXT,
  day,
  emptyText,
  firstPage,
  lineRow,
  nativeParts,
  loadNames,
  logsSource,
  recentSource,
  pageAsk,
  sourceOrder,
  stamp,
  twitchSource,
} from './card-logs';

/** `parts` only when the line had the site's own emotes (Kick's), drawn as pictures in the card. */
export type Entry = LineIdentity & { time: number; text: string; id?: string; parts?: CardPart[]; row?: number; deleted?: boolean };

const MINUTE = 60_000;
/**
 * Whether `a` was sent after `b`. Kick prints whole minutes: within one, a line drawn `again` goes by
 * its row number. A new line doesn't (Kick renumbers its rows when it drops old ones): it goes last.
 */
function after(a: Entry, b: Entry, again: boolean): boolean {
  const apart = Math.floor(a.time / MINUTE) - Math.floor(b.time / MINUTE);
  if (apart) return apart > 0;
  if (a.row === undefined || b.row === undefined) return a.time > b.time;
  return again && a.row > b.row;
}

export const PER_USER = 100;
export const MAX_USERS = 2000;
export const SHOWN = PER_USER;

export function messageCount(n: number, more: boolean) {
  if (n > 999) return '999+';
  return more && n >= 100 ? Math.floor(n / 100) * 100 + '+' : String(n);
}

/** One object per badge: thousands of kept messages share a few dozen of them. */
const badgesKnown = new Map<string, LineBadge>();
function sameBadge(src: string, label: string): LineBadge {
  const key = `${src} ${label}`;
  let badge = badgesKnown.get(key);
  if (!badge) {
    if (badgesKnown.size >= 500) badgesKnown.clear();
    badgesKnown.set(key, (badge = { src, label }));
  }
  return badge;
}

/** Latest messages per login; the least recently active logins are dropped past the cap. */
export class MessageLog {
  // A Map keeps insertion order, so re-inserting on each message makes the first key the stalest.
  private total = 0;
  private users = new Map<string, Entry[]>();
  private ids = new Map<string, string>();

  constructor(
    private perUser = PER_USER,
    private maxUsers = MAX_USERS,
  ) {}

  /** Kept in the order sent: Kick draws older lines later, on scrolling up. `again`: maybe a line already here. */
  add(login: string, text: string, time: number, identity?: LineIdentity & { id?: string; parts?: CardPart[]; row?: number; deleted?: boolean }, again = false): void {
    const list = this.users.get(login) ?? [];
    const entry: Entry = { time, text, ...identity };
    if (again && list.some((e) => e.text === text && Math.floor(e.time / MINUTE) === Math.floor(time / MINUTE))) return;
    this.users.delete(login);
    this.total -= list.length;
    let i = list.length;
    while (i > 0 && after(list[i - 1]!, entry, again)) i--;
    list.splice(i, 0, entry);
    if (list.length > this.perUser) list.splice(0, list.length - this.perUser);
    this.users.set(login, list);
    this.total += list.length;
    while (this.users.size && (this.users.size > this.maxUsers || this.total > 10000)) {
      const oldest = this.users.keys().next().value as string;
      this.total -= this.users.get(oldest)!.length;
      this.users.delete(oldest);
    }
  }

  /** Adds to the entry with this ID what is known now; false when there is none. */
  fill(login: string, id: string, more: Partial<Entry>): boolean {
    const entry = this.users.get(login)?.find((e) => e.id === id);
    if (entry) Object.assign(entry, more);
    return !!entry;
  }

  /** Newest first. */
  latest(login: string, n: number): Entry[] {
    return (this.users.get(login) ?? []).slice(-n).reverse();
  }

  /** The sender's platform id, when a message from them said it. */
  idOf(login: string): string | null {
    return this.ids.get(login) ?? null;
  }

  setId(login: string, id: string): void {
    this.ids.delete(login);
    this.ids.set(login, id);
    if (this.ids.size > this.maxUsers) this.ids.delete(this.ids.keys().next().value as string);
  }

  count(login: string): number {
    return this.users.get(login)?.length ?? 0;
  }

  get size(): number {
    return this.users.size;
  }

  clear(): void {
    this.total = 0;
    this.users.clear();
    this.ids.clear();
  }
}

/** `HH:mm`, 24 hour, local time. */
export function clock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const STYLE_ID = 'cyextv-usercardMessages';
const SECTION = 'data-cyextv-usercard';
const EMPTY = 'No messages from them since you opened this chat.';
export const LOOKING = 'Looking for earlier messages…';
/** How long a name click's "Logs" ask waits for the site's card to open. */
export const LOGS_WAIT_MS = 3000;

const BORDER = 'color-mix(in srgb, currentColor 15%, transparent)';
// Pictures say display:inline-block: Kick's Tailwind preflight makes every img a block.
const CSS = `
.cyextv-native-tabs [data-cyextv-usercard] .cyextv-uc-head{display:none}
[data-cyextv-usercard][hidden]{display:none!important}
[${SECTION}]{color:inherit;font-size:13px;padding:10px;border-top:1px solid ${BORDER};text-align:left}
[${SECTION}] .cyextv-uc-head{display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:6px}
[${SECTION}] .cyextv-uc-count{font-weight:400;padding:0 6px;border:1px solid ${BORDER};border-radius:var(--cx-r-c);font-variant-numeric:tabular-nums}
[${SECTION}] .cyextv-uc-list{max-height:clamp(84px,17dvh,158px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:3px}${slimScroll(`[${SECTION}] .cyextv-uc-list`)}
[${SECTION}] .cyextv-uc-list[data-room]{height:clamp(84px,17dvh,158px)}
[${SECTION}] .cyextv-uc-list > .cyextv-uc-more{flex:none;align-self:center}
[${SECTION}] .cyextv-uc-row{flex:none;display:flex;gap:7px;line-height:1.4;padding:2px 0}
[${SECTION}] .cyextv-uc-row + .cyextv-uc-row{border-top:1px solid color-mix(in srgb,currentColor 6%, transparent)}
[${SECTION}] .cyextv-uc-time{flex:none;opacity:.7;font-size:12px;font-variant-numeric:tabular-nums}
[${SECTION}] .cyextv-uc-dated .cyextv-uc-time{min-width:6.4em}
[${SECTION}] .cyextv-uc-body{min-width:0;overflow-wrap:anywhere}
[${SECTION}] .cyextv-uc-name{font-weight:600}
[${SECTION}] .cyextv-uc-badge{display:inline-block;width:auto;height:15px;max-width:24px;object-fit:contain;vertical-align:middle;margin-right:3px}
[${SECTION}] .cyextv-uc-tag{display:inline-block;font-size:11px;line-height:15px;border:1px solid ${BORDER};border-radius:var(--cx-r-c);padding:0 3px;margin-right:3px}
[${SECTION}] .cyextv-uc-row[data-deleted] .cyextv-uc-text{text-decoration:line-through;opacity:.6}
[${SECTION}] .cyextv-uc-text .cyextv-emote img,[${SECTION}] .cyextv-uc-emote{display:inline-block;height:20px;width:auto;vertical-align:middle;margin:-3px 0}
[${SECTION}] .cyextv-uc-empty{opacity:.6}
[${SECTION}] .cyextv-uc-foot{font-size:11px;display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin-top:6px}
[${SECTION}] .cyextv-uc-from{flex:1 1 auto;min-width:0;opacity:.6}
[${SECTION}] .cyextv-uc-btn{font:inherit;font-size:12px;color:inherit;background:transparent;border:1px solid ${BORDER};border-radius:var(--cx-r-c);padding:2px 8px;cursor:pointer}
[${SECTION}] .cyextv-uc-btn:hover{background:color-mix(in srgb, currentColor 12%,transparent)}
[${SECTION}] .cyextv-uc-btn:active{opacity:.6;transition:none}
[${SECTION}] .cyextv-uc-btn:disabled{opacity:.4;background:transparent;cursor:default}
[${SECTION}] .cyextv-uc-btn:focus-visible{outline:2px solid currentColor;outline-offset:2px}
[${SECTION}] .cyextv-uc-link{font-size:inherit;border:0;padding:0;text-decoration:underline}
[${SECTION}] .cyextv-uc-names{margin-top:6px;opacity:.75;overflow-wrap:anywhere}
`;

/** What the card shows besides the messages seen in this tab. */
export type CardView = {
  /** Lines from a source are on their way or here: the list has its full height from the start. */
  room?: boolean;
  /** Still asking the first source. */
  loading: boolean;
  /** Lines from a source (newest first), once one had some. */
  lines: CardLine[] | null;
  from: SourceId | null;
  /** More, older lines to load. */
  more: boolean;
  /** Loading the next page. */
  busy: boolean;
  /** A quiet line instead of the source (nothing found, an error), with a way to settings. */
  note: { text: string; settings: boolean } | null;
  names: NameChange[] | null;
};

function readBadgeArt(doc: Document): Record<string, string> {
  const list = doc.querySelector<HTMLElement>('[data-test-selector="chat-scrollable-area__message-container"]');
  if (!list) return {};
  list.dispatchEvent(new Event('cyextv-badge-catalogue', { bubbles: true }));
  const raw = list.dataset.cyextvArt;
  delete list.dataset.cyextvArt;
  if (raw && raw.length < 1500000) {
    try { return JSON.parse(raw) ?? {}; } catch { /* Text badges still work. */ }
  }
  return {};
}

export type SectionHooks = {
  localLimit?: number;
  artwork?: () => Record<string, string>;
  find: Find;
  opts: { animations: FeatureContext['settings']['animations']; tooltips: boolean; readable?: boolean };
  now: number;
  loadMore?: () => void;
  openSettings?: () => void;
};

const div = (doc: Document, className: string, text?: string) => {
  const d = doc.createElement('div');
  d.className = className;
  if (text !== undefined) d.textContent = text;
  return d;
};

function btn(doc: Document, className: string, text: string, onclick: () => void): HTMLButtonElement {
  const b = doc.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = text;
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onclick();
  });
  return b;
}

/** Builds the section for a login. Text goes in with textContent only. */
export function buildSection(doc: Document, login: string, log: MessageLog, view?: CardView, hooks?: SectionHooks): HTMLElement {
  const el = doc.createElement('div');
  el.setAttribute(SECTION, login);
  fillSection(el, login, log, view, hooks);
  return el;
}

/** (Re)draws the section's contents: the fetched lines once there are some, else the ones seen here. */
export function fillSection(el: HTMLElement, login: string, log: MessageLog, view?: CardView, hooks?: SectionHooks): void {
  const doc = el.ownerDocument;
  let fetched = view?.lines?.length && hooks ? view.lines : null;
  if (fetched) {
    const ids = new Set(fetched.map(l => l.id));
    const newest = Math.max(...fetched.map(line => line.at));
    const live = log.latest(login, PER_USER).filter(e => e.time > newest && e.id && !ids.has(e.id));
    fetched = [...live.map((e): CardLine => ({id:e.id!,at:e.time,name:e.name ?? login,deleted:false,parts:e.parts ?? [{text:e.text}]})), ...fetched].reverse().sort((a,b) => a.at - b.at);
  }
  const head = div(doc, 'cyextv-uc-head');
  const title = doc.createElement('span');
  title.textContent = 'Messages';
  const count = doc.createElement('span');
  count.className = 'cyextv-uc-count';
  const limit = hooks?.localLimit ?? SHOWN;
  const localMore = !fetched && log.count(login) > limit;
  count.textContent = messageCount(fetched?.length ?? Math.min(log.count(login), limit), localMore || !!view?.more);
  head.append(title, count);
  const list = div(doc, 'cyextv-uc-list');
  if (fetched && hooks) {
    const today = stamp(hooks.now, hooks.now).text;
    if (fetched.some((l) => stamp(l.at, hooks.now).text !== today)) list.classList.add('cyextv-uc-dated');
    // Match exact messages only. The latest badges may not be the ones worn then.
    const snapshots = new Map(log.latest(login, PER_USER).filter(e => e.id).map(e => [e.id, e]));
    for (const l of fetched) {
      const local = snapshots.get(l.id);
      const line = { ...l, name: l.name || local?.name || login };
      if (!line.color && local?.color) line.color = local.color;
      const captured = local?.badges ?? [];
      if (!line.badges || captured.some(b => b.src?.includes('/badges/v1/'))) {
        if (captured.length) line.badges = captured;
      } else if (line.badges.length && hooks.artwork) {
        const art = hooks.artwork();
        line.badges = line.badges.map(b => {
          const id = b.key && art[b.key];
          return typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)
            ? { ...b, src: 'https://static-cdn.jtvnw.net/badges/v1/' + id + '/2' } : b;
        });
      }
      if (captured.length && line.badges !== captured) line.badges = [...(line.badges ?? []), ...captured];
      list.append(lineRow(doc, line, hooks.find, hooks.opts, hooks.now));
    }
  } else {
    const entries = log.latest(login, limit).reverse();
    if (!entries.length) list.append(div(doc, 'cyextv-uc-empty', EMPTY));
    for (const e of entries) {
      if (hooks) {
        list.append(lineRow(doc, { ...e, id: e.id ?? '', name:e.name ?? login, at: e.time, parts: e.parts ?? [{ text: e.text }], deleted: !!e.deleted }, hooks.find, hooks.opts, hooks.now));
        continue;
      }
      const row = div(doc, 'cyextv-uc-row');
      const t = doc.createElement('span');
      t.className = 'cyextv-uc-time';
      t.textContent = clock(e.time);
      const x = doc.createElement('span');
      x.className = 'cyextv-uc-text';
      x.textContent = e.text;
      row.append(t, x);
      list.append(row);
    }
  }
  list.toggleAttribute('data-room', !!view?.room);
  el.replaceChildren(head, list);
  if (localMore && hooks?.loadMore) {
    list.prepend(btn(doc, 'cyextv-uc-btn cyextv-uc-more', 'Load more', hooks.loadMore));
    list.addEventListener('scroll', () => {
      if (list.scrollTop <= 16 && list.scrollHeight > list.clientHeight) hooks.loadMore?.();
    }, { passive: true });
  }
  if (!view) return;
  const foot = div(doc, 'cyextv-uc-foot');
  const status = div(doc, 'cyextv-uc-from');
  status.setAttribute('role', 'status');
  if (view.loading) status.textContent = LOOKING;
  else if (fetched && view.from) status.textContent = view.note ? `${FROM_TEXT[view.from]}. ${view.note.text}` : FROM_TEXT[view.from];
  else if (view.note) status.textContent = view.note.text;
  if (status.textContent) foot.append(status);
  if (view.note?.settings && hooks?.openSettings) foot.append(btn(doc, 'cyextv-uc-btn cyextv-uc-link', 'Open settings', hooks.openSettings));
  if (fetched && view.more && hooks?.loadMore) {
    const more = btn(doc, 'cyextv-uc-btn cyextv-uc-more', view.busy ? 'Loading…' : 'Load more', hooks.loadMore);
    more.disabled = view.busy;
    // Above the oldest line, inside the list: it takes no room of its own on the card.
    list.prepend(more);
    if (!view.busy && !view.note) list.addEventListener('scroll', () => {
      if (list.scrollTop <= 16 && list.scrollHeight > list.clientHeight) hooks.loadMore?.();
    }, { passive: true });
  }
  if (foot.childNodes.length) el.append(foot);
  if (view.names?.length) {
    const names = view.names.map((n) => `${n.login} (${day(n.last)})`).join(', ');
    const line = div(doc, 'cyextv-uc-names', `Earlier names: ${names}`);
    line.title = 'From logs.cyex.app. The date is when they last used the name.';
    el.append(line);
  }
}

/** The open card's lookups: one person in one channel, with the settings they were made under. */
type Lookup = {
  key: string;
  login: string;
  view: CardView;
  source: LineSource | null;
  next: string | null;
};

/** What a settings change hands on: the lines seen here, which rows they came from, and their channel. */
type Seen = { log: MessageLog; logged: WeakMap<Element, string>; channelKey: string | null; channelId: string | null };
const handover = new Handover<Seen>();

export function usercardMessages(): Feature {
  let ctx: FeatureContext | null = null;
  let log = new MessageLog(1000);
  /** The words each row was logged with: after a settings change the rows on screen come by again. */
  let logged: Seen['logged'] = new WeakMap();
  let localLimit = SHOWN;
  /** The channel the log's lines are from: its login, and its id once looked up. */
  let channelKey: string | null = null;
  let channelId: string | null = null;
  let unwatch: (() => void) | null = null;
  let frame = 0;
  let style: HTMLStyleElement | null = null;
  // The section in the open card and what it was drawn with (to redraw when that changes).
  let shown: { el: HTMLElement; login: string; sig: string } | null = null;
  let lookup: Lookup | null = null;
  let artwork: Record<string, string> | null = null;
  // A name click's "Logs" ask: whose logs to bring into view once their card shows, until when.
  let wanted: { login: string; until: number } | null = null;
  let onLogs: ((e: Event) => void) | null = null;

  // The page's path names the channel at once; Kick's id lookup comes later, and in a quiet chat
  // no line may arrive to notice a switch. Lines seen before the lookup are this channel's: kept.
  // The id counts once known for this login (a switch can show the new path with the old id).
  // A card drawing (`movesOnly`) acts only on a switch: a first id is the next line's to note.
  function follow(c: FeatureContext, movesOnly = false): void {
    const ch = c.channel();
    const login = loginFromPath(c.doc.location?.pathname ?? '') ?? ch?.login.toLowerCase() ?? null;
    const id = ch && login !== null && ch.login.toLowerCase() === login ? ch.id : null;
    const moved = (login !== null && channelKey !== null && login !== channelKey) || (id !== null && channelId !== null && id !== channelId);
    if (movesOnly && !moved) return;
    if (moved) log.clear();
    if (moved || (id !== null && id !== channelId)) {
      lookup = null;
      // A card still open shows the channel we are in now.
      if (shown) schedule();
      shown = null;
    }
    if (login !== null && login !== channelKey) channelId = null;
    if (login !== null) channelKey = login;
    if (id !== null) channelId = id;
  }

  /** The last lookup had no permission: the next card says so at once, and keeps no room for lines that won't come. */
  let refused: CardView['note'] = null;

  const retryLogs = () => {
    refused = null;
    if (!lookup?.view.note?.settings || !ctx) return;
    lookup = null;
    schedule();
  };

  const wantsLookup = (c: FeatureContext) => c.site.platform === 'twitch' && (c.settings.chat.usercardLogs !== 'off' || c.settings.chat.usercardNames);

  function hooks(c: FeatureContext, l: Lookup | null): SectionHooks {
    const id = l ? log.idOf(l.login) : null;
    return {
      artwork: () => artwork ??= readBadgeArt(c.doc),
      find: (w) => c.index.find(w, id ?? undefined),
      opts: { animations: c.settings.animations, tooltips: c.settings.tooltips, readable: c.settings.chat.readableColors },
      now: c.now(),
      localLimit,
      loadMore: () => {
        if (l?.view.lines?.length) void more();
        else if (shown) {
          localLimit += SHOWN;
          shown.sig = '';
          schedule();
        }
      },
      ...(c.openUsercardSettings ? { openSettings: () => c.openUsercardSettings?.('chat.usercardLogs') } : {}),
    };
  }

  const signature = (login: string, l: Lookup | null) =>
    l?.login === login
      ? `${l.view.lines ? `f${l.view.lines.length}-${log.count(login)}` : `s${log.count(login)}`}:${l.view.loading}:${l.view.busy}:${l.view.more}:${l.view.note?.text ?? ''}:${l.view.names?.length ?? -1}`
      : `s${log.count(login)}`;

  /** Starts the lookups for `login` (once per person, channel and settings). */
  function begin(c: FeatureContext, login: string, card: Element): Lookup | null {
    if (!wantsLookup(c)) return null;
    const ch = c.channel();
    if (!ch) return null;
    const s = c.settings.chat;
    const key = `${ch.id}:${ch.login}:${login}:${s.usercardLogs}:${s.usercardNames}`;
    if (lookup?.key === key) return lookup;
    const twitch = twitchSource(pageAsk(c.doc), ch.id, login, log.idOf(login));
    const idNow = () => twitch.userId() ?? log.idOf(login);
    const fetch = c.fetch;
    const sources: LineSource[] = [];
    const nativeAccess = c.site.self(c.doc) === login || ch.login === c.site.self(c.doc) ||
      !!c.doc.querySelector('html[data-cyextv-role="mod"],html[data-cyextv-role="broadcaster"]') ||
      nativeTabs(card).length > 0;
    if (nativeAccess && s.usercardLogs === 'recent') sources.push(twitch);
    for (const id of sourceOrder(s.usercardLogs)) {
      if (id === 'twitch') sources.push(twitch);
      else if (fetch && id === 'recent') sources.push(recentSource(fetch, ch.login, login, idNow()));
      else if (fetch) sources.push(logsSource(fetch, ch.login, { login, id: idNow }, c.now));
    }
    const l: Lookup = { key, login, source: null, next: null, view: { room: sources.length > 0 && !refused, loading: sources.length > 0 && !refused, lines: null, from: null, more: false, busy: false, note: sources.length ? refused : null, names: null } };
    lookup = l;
    const current = () => lookup === l && ctx === c;
    void (async () => {
      if (nativeAccess && s.usercardLogs === 'twitch-logs') sources.push(twitch);
      if (sources.length) {
        const got = await firstPage(sources);
        if (!current()) return;
        l.view.loading = false;
        if (got.source) {
          l.source = got.source;
          l.next = got.next;
          l.view.lines = got.lines;
          l.view.from = got.source.id;
          l.view.more = got.next !== null;
          l.view.note = null;
        } else l.view.note = emptyText(got.why);
        refused = !got.source && got.why.some((w) => w.result.kind === 'error' && w.result.reason === 'permission') ? l.view.note : null;
        if (refused) l.view.room = false;
        schedule();
      }
      if (!s.usercardNames || !fetch) return;
      // The id from Twitch's answer or a message seen here; else Twitch's own lookup of it.
      let id = idNow();
      if (!id && !sources.includes(twitch)) {
        await twitch.page(null).catch(() => null);
        id = twitch.userId();
      }
      const names = id ? await loadNames(fetch, id, login) : null;
      if (!current()) return;
      l.view.names = names;
      schedule();
    })();
    return l;
  }

  async function more(): Promise<void> {
    const l = lookup;
    const c = ctx;
    if (!l || !c || !l.source || l.next === null || l.view.busy || !l.view.lines) return;
    l.view.busy = true;
    schedule();
    const r = await l.source.page(l.next).catch(() => ({ kind: 'error' as const, reason: 'failed' as const }));
    if (lookup !== l || ctx !== c) return;
    l.view.busy = false;
    if (r.kind === 'lines') {
      const seen = new Set(l.view.lines.map((x) => x.id));
      l.view.lines = [...l.view.lines, ...r.lines.filter((x) => !x.id || !seen.has(x.id))];
      l.next = r.next === l.next || !r.lines.length ? null : r.next;
      l.view.more = l.next !== null;
      l.view.note = null;
    } else if (r.kind === 'none') {
      l.next = null;
      l.view.more = false;
    } else l.view.note = { text: 'Couldn’t load more.', settings: false };
    schedule();
  }

  /** Scrolls the card's logs section into view when a name click asked for this person's logs. */
  function reveal(): void {
    const c = ctx;
    if (!wanted || !c || !shown) return;
    if (c.now() > wanted.until) {
      wanted = null;
      return;
    }
    if (shown.login !== wanted.login) return;
    wanted = null;
    shown.el.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
    const list = shown.el.querySelector<HTMLElement>('.cyextv-uc-list');
    if (list) list.scrollTop = list.scrollHeight;
  }

  function sync(): void {
    sync1();
    const card = shown?.el.closest('.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"]');
    if (card) arrangeCard(card);
    reveal();
  }

  function sync1(): void {
    frame = 0;
    const c = ctx;
    if (!c) return;
    follow(c, true);
    const found = c.site.userCard(c.doc);
    if (!found || shown?.login !== found.login) {
      artwork = null;
      localLimit = SHOWN;
    }
    if (!found) {
      lookup = null;
      shown = null;
      return;
    }
    const l = begin(c, found.login, found.card);
    const view = l?.login === found.login ? l.view : undefined;
    const existing = found.card.querySelector<HTMLElement>(`[${SECTION}]`);
    const sig = signature(found.login, l);
    if (existing && shown?.el === existing && shown.login === found.login) {
      if (shown.sig === sig) return;
      // Same person, new content: redraw in place, keeping the list's scroll and the focus.
      const previous = existing.querySelector('.cyextv-uc-list');
      const top = previous?.scrollTop ?? 0;
      const height = previous?.scrollHeight ?? 0;
      const atEnd = !previous || height - previous.clientHeight - top < 3;
      const last = previous?.lastElementChild?.textContent;
      const active = c.doc.activeElement;
      const focused = !!active && existing.contains(active) && active.classList.contains('cyextv-uc-more');
      fillSection(existing, found.login, log, view, hooks(c, l));
      const list = existing.querySelector<HTMLElement>('.cyextv-uc-list');
      if (list) {
        const prepend = last && last === list.lastElementChild?.textContent;
        list.scrollTop = atEnd ? list.scrollHeight : top + (prepend ? list.scrollHeight - height : 0);
      }
      if (focused) (existing.querySelector<HTMLElement>('.cyextv-uc-more') ?? list)?.focus({ preventScroll: true });
      shown.sig = sig;
      return;
    }
    // Another login in the same card element, or a new card: draw it again.
    existing?.remove();
    const el = buildSection(c.doc, found.login, log, view, hooks(c, l));
    cardBody(found.card).append(el);
    const list = el.querySelector('.cyextv-uc-list');
    if (list) list.scrollTop = list.scrollHeight;
    shown = { el, login: found.login, sig };
  }

  function schedule(): void {
    if (frame || !ctx) return;
    const win = ctx.doc.defaultView;
    if (win) frame = win.requestAnimationFrame(sync);
    else sync();
  }

  /** A message with an ID: one entry, whether it is heard, drawn or deleted first. Only the site's own words count. */
  function put(info: MessageInfo, more: Partial<Entry>): void {
    const what = { ...more, ...(info.deleted ? { deleted: true } : {}) };
    // An emote alone is a message too, also when its name doesn't count as words.
    const parts = more.parts ?? (info.parts?.some((p) => p.emote) ? info.parts : undefined);
    if (!info.login || !info.id || log.fill(info.login, info.id, what) || !(info.text || parts)) return;
    log.add(info.login, info.text, info.sent ?? info.at, { ...what, id: info.id, ...(parts ? { parts } : {}) });
  }
  function heard(info: HeardInfo): void {
    if (!ctx || !info.login) return;
    follow(ctx);
    put(info, { name: info.name, ...(info.color ? { color: info.color } : {}) });
    if (info.sender) log.setId(info.login, info.sender);
    redraw(info.login);
  }
  function redraw(login: string): void {
    if (shown?.login !== login) return;
    shown.sig = '';
    schedule();
  }

  return {
    id: 'usercardMessages',
    enabled: (s) => s.chat.usercardMessages,
    start(c) {
      ctx = c;
      ({ log, logged, channelKey, channelId } = handover.take() ?? { log: new MessageLog(1000), logged: new WeakMap(), channelKey: null, channelId: null });
      lookup = null;
      wanted = null;
      onLogs = (e) => {
        const login = (e as CustomEvent<{ login?: unknown }>).detail?.login;
        if (typeof login !== 'string' || !login) return;
        wanted = { login: login.toLowerCase(), until: c.now() + LOGS_WAIT_MS };
        schedule();
      };
      c.doc.addEventListener('click', cardTabClick, true);
      c.doc.addEventListener(LOGS_EVENT, onLogs);
      c.doc.addEventListener(LOGS_GRANTED, retryLogs);
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      c.doc.head.append(style);
      // Only a node added outside the chat list (and outside our own section) can be a card.
      unwatch = watchCard(c, (records, list) => {
        for (const r of records) {
          if (list && list.contains(r.target)) continue;
          if (shown?.el.contains(r.target)) continue;
          for (const n of r.addedNodes) {
            if (n instanceof Element) return schedule();
          }
        }
      });
      schedule();
    },
    heard,
    unsaid: (info) => {
      if (info.login && log.fill(info.login, info.id, { deleted: true })) redraw(info.login);
    },
    message(_m: Element, info: MessageInfo) {
      if (!ctx || !info.login) return;
      follow(ctx);
      // Capture the badges on this line, never today's profile badges for old messages.
      const badges: NonNullable<LineIdentity['badges']> = ctx.site.platform === 'kick' ? kickLineBadges(_m) : [];
      if (ctx.site.platform !== 'kick') for (const img of _m.querySelectorAll<HTMLImageElement>('img.chat-badge,[data-a-target="chat-badge"] img,.cyextv-badges img')) {
        const src = img.currentSrc || img.src;
        if (src.length <= 2048 && /^https:\/\//.test(src)) badges.push(sameBadge(src, (img.alt || img.title).slice(0, 100)));
        if (badges.length >= 12) break;
      }
      const author = ctx.site.nameElement(_m);
      const color = _m.getAttribute('data-cyextv-chat-color') || (!author?.dataset.cyextvPaint && author?.style.color) || '';
      const name = author?.textContent?.trim().slice(0,60) || info.login;
      const messageId = _m.getAttribute('data-cyextv-msgid') ?? _m.getAttribute('data-cyextv-history-id');
      // Kick's own emotes are pictures in the line, words in the text: keep which were which.
      const body = ctx.site.platform === 'kick' ? ctx.site.body(_m) : null;
      const parts = body && nativeParts(body, ctx.site);
      // Kick prints a time on each line; those it loads with the chat are older than now.
      const row = ctx.site.platform === 'kick' ? _m.getAttribute('data-index') : null;
      // A message known by its ID is there once, however often its line is drawn.
      if (info.id && info.sent) put(info, { name, ...(color ? { color } : {}), ...(badges.length ? { badges } : {}), ...(parts && !info.deleted ? { parts } : {}) });
      else {
        const at = sentAt(ctx.site.siteTime?.(_m)?.textContent ?? '', ctx.now());
        const said = `${messageId ?? ''} ${info.login} ${info.text}`;
        if (logged.get(_m) !== said) log.add(info.login, info.text, at, { name, color, ...(messageId ? {id:messageId} : {}), ...(badges.length ? {badges} : {}), ...(parts ? {parts} : {}), ...(row === null ? {} : {row: Number(row)}) }, !!ctx.site.redrawn?.(_m));
        logged.set(_m, said);
      }
      if (info.sender && /^\d{1,20}$/.test(info.sender)) log.setId(info.login, info.sender);
      // While a card is open: its count, or the person it shows, may have changed.
      if (shown?.login === info.login) {
        shown.sig = ''; // Count stops growing when the oldest local message rolls off.
        schedule();
      }
    },
    stop() {
      ctx?.doc.removeEventListener('click', cardTabClick, true);
      ctx?.doc.querySelectorAll('.cyextv-native-tabs').forEach(card => {
        card.classList.remove('cyextv-native-tabs');
        card.removeAttribute('data-cyextv-native-open');
      });
      ctx?.doc.removeEventListener(LOGS_GRANTED, retryLogs);
      if (onLogs) ctx?.doc.removeEventListener(LOGS_EVENT, onLogs);
      onLogs = null;
      wanted = null;
      unwatch?.();
      unwatch = null;
      if (frame) ctx?.doc.defaultView?.cancelAnimationFrame(frame);
      frame = 0;
      ctx?.doc.querySelectorAll(`[${SECTION}]`).forEach((n) => n.remove());
      style?.remove();
      style = null;
      shown = null;
      lookup = null;
      ctx = null;
      handover.leave({ log, logged, channelKey, channelId });
    },
  };
}
