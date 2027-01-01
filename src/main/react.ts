// Reading Twitch's and Kick's React props. The one place that knows their internals, so a site
// change is a fix here. Every read is defensive: a shape that doesn't match gives `null`.
import { kickPinName, twitchPinText } from '../sites/pins';

export type Fiber = { memoizedProps?: unknown; return?: Fiber | null; alternate?: Fiber | null };

export function fiberOf(el: Element): Fiber | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  return key ? ((el as unknown as Record<string, Fiber>)[key] ?? null) : null;
}

/** React's mark on what it has read from the page's HTML but not yet taken over. */
const HYDRATING = 4096;

/** Whether React has taken over the part of the page `el` is in (see src/sites/hydrated.ts). */
export function hydrated(el: Element): boolean {
  const own = fiberOf(el);
  for (let f = own as (Fiber & { flags?: number }) | null; f; f = f.return ?? null) if ((f.flags ?? 0) & HYDRATING) return false;
  return !!own;
}

/** Walks up from `el`'s fiber, at most `depth` steps, returning the first `pick` that isn't null. */
export function climb<T>(el: Element, depth: number, pick: (props: Record<string, unknown>, fiber: Fiber) => T | null): T | null {
  let f = fiberOf(el);
  for (let i = 0; f && i < depth; i++, f = f.return ?? null) {
    const p = f.memoizedProps;
    if (p && typeof p === 'object') {
      const hit = pick(p as Record<string, unknown>, f);
      if (hit !== null) return hit;
    }
  }
  return null;
}

export const idText = (v: unknown): string | null => (typeof v === 'string' && /^\d+$/.test(v) ? v : typeof v === 'number' ? String(v) : null);

/** A Twitch chat line's sender: `props.message.user.userID`. */
export function twitchSender(el: Element): string | null {
  return climb(el, 8, (p) => {
    const m = p.message as { user?: { userID?: unknown } } | undefined;
    return idText(m?.user?.userID);
  });
}

/** The Twitch channel the chat belongs to: `props.channelID` above the message list. */
export function twitchChannelId(el: Element): string | null {
  return climb(el, 40, (p) => idText(p.channelID));
}

/** The values React keeps for a function component: its state, refs, memos and what its effects depend on. */
function* kept(fiber: Fiber): Generator<unknown> {
  let hook = (fiber as { memoizedState?: unknown }).memoizedState;
  for (let i = 0; i < 80 && isProps(hook) && 'next' in hook; i++, hook = hook.next) {
    const v = hook.memoizedState;
    if (Array.isArray(v)) yield v[0];
    if (!isProps(v)) continue;
    yield v;
    yield v.current;
    if (Array.isArray(v.deps)) yield* v.deps.slice(0, 10);
  }
}

/** Words as they were typed, ours and the site's pictures included, without spaces. */
function typed(el: Node): string {
  if (el instanceof HTMLElement && el.dataset.text !== undefined) return el.dataset.text.replace(/\s+/g, '');
  if (el instanceof HTMLImageElement) return el.alt.replace(/\s+/g, '');
  return el.nodeType === 3 ? (el.nodeValue ?? '').replace(/\s+/g, '') : [...el.childNodes].map(typed).join('');
}

/**
 * The sender of Twitch's pinned message. The card's `props.event.eventID` is the message's ID, and
 * the message itself (`{ id, content, sender }`) is only among what that component keeps. React has
 * two versions of a component: when they are of different messages, the words on the card decide.
 */
export function twitchPinSender(pin: Element): string | null {
  const text = twitchPinText(pin);
  if (!text) return null;
  const found = climb(text, 45, (_, fiber) => {
    const senders = new Map<string, unknown>();
    for (const f of [fiber, fiber.alternate]) {
      const event = f && isProps(f.memoizedProps) ? f.memoizedProps.event : null;
      if (!f || !isProps(event) || typeof event.eventID !== 'string') continue;
      for (const m of kept(f)) {
        if (!isProps(m) || m.id !== event.eventID || !isProps(m.sender)) continue;
        const id = idText(m.sender.id);
        if (id) senders.set(id, isProps(m.content) ? m.content.text : null);
      }
    }
    return senders.size ? senders : null;
  });
  if (!found) return null;
  if (found.size === 1) return [...found.keys()][0]!;
  const shown = typed(text);
  const same = [...found].filter(([, words]) => typeof words === 'string' && words.replace(/\s+/g, '') === shown);
  return same.length === 1 ? same[0]![0] : null;
}

/** The sender of Kick's pinned message: `props.sender` around the name, and only when it is the name shown. */
export function kickPinSender(pin: Element): string | null {
  const name = kickPinName(pin);
  const shown = name?.textContent?.trim().toLowerCase();
  if (!name || !shown) return null;
  return climb(name, 8, (_, fiber) => {
    for (const f of [fiber, fiber.alternate]) {
      const sender = f && isProps(f.memoizedProps) ? f.memoizedProps.sender : null;
      if (isProps(sender) && typeof sender.username === 'string' && sender.username.toLowerCase() === shown) return idText(sender.id);
    }
    return null;
  });
}

type KickNotes = { replay: boolean; deleted: boolean };

/**
 * The channel an offline picture belongs to, as `login:id`: the player's `props.content` must be a
 * channel (`live`, not a past video), and the chat beside it must be the same one's, since only
 * the chat's props hold the ID. While the page moves to another channel the two differ: null.
 */
export function twitchOffline(picture: Element, chat: Element): string | null {
  const player = climb(picture, 80, (p) => {
    const c = p.content as { $$typeof?: unknown; type?: unknown; channelLogin?: unknown } | undefined;
    if (!c || typeof c !== 'object' || c.$$typeof || typeof c.type !== 'string') return null;
    return { login: c.type === 'live' && typeof c.channelLogin === 'string' ? c.channelLogin.toLowerCase() : '' };
  });
  if (!player?.login) return null;
  const room = climb(chat, 40, (p) => {
    const id = idText(p.channelID);
    return id && typeof p.channelLogin === 'string' ? { id, login: p.channelLogin.toLowerCase() } : null;
  });
  return room?.login === player.login ? `${room.login}:${room.id}` : null;
}

/** A Kick chat entry's sender: `props.message.sender.id` (or `props.sender.id`). */
function senderIn(p: Props): string | null {
  const m = p.message as { sender?: { id?: unknown } } | undefined;
  const s = (p.sender as { id?: unknown } | undefined) ?? m?.sender;
  return idText(s?.id);
}

/** When it was sent and its ID, as `<ms> <id>` (`props.message.created_at`, `.id`). */
function sentIn(p: Props): string | null {
  const m = p.message as { id?: unknown; created_at?: unknown; sender?: unknown } | undefined;
  const at = m?.sender && typeof m.created_at === 'string' ? Date.parse(m.created_at) : NaN;
  return at > 0 && typeof m!.id === 'string' && /^[\w-]{1,64}$/.test(m!.id) ? `${at} ${m!.id}` : null;
}

/** Its sender's badges: `sender.identity.badges[].type`. */
function badgesIn(p: Props): string | null {
  const m = p.message as { sender?: unknown } | undefined;
  const s = (isProps(p.sender) ? p.sender : null) ?? (isProps(m?.sender) ? m.sender : null);
  const identity = s && isProps(s.identity) ? s.identity : null;
  if (!identity || !Array.isArray(identity.badges)) return null;
  return badgeList(identity.badges.flatMap((b) => (isProps(b) && typeof b.type === 'string' ? [b.type] : [])));
}

/**
 * What Kick's own notes on an entry (`props.message.ui_metadata`) say: a line of a past broadcast's
 * or clip's chat has the video time (`adjusted_timestamp`), a removed one how it went (`deleted`).
 * React keeps two versions of a component and a removal is never taken back, so either one counts.
 */
function notesIn(p: Props, fiber: Fiber): KickNotes | null {
  const messageOf = (props: unknown): Props | null => (isProps(props) && isProps(props.message) && props.message.sender ? props.message : null);
  const now = messageOf(p);
  if (!now) return null;
  // The other version can still be of the message this row showed before.
  const other = messageOf(fiber.alternate?.memoizedProps);
  const notes = (other && other.id === now.id ? [now, other] : [now]).map((m): Props => (isProps(m.ui_metadata) ? m.ui_metadata : {}));
  return { replay: notes.some((n) => typeof n.adjusted_timestamp === 'number'), deleted: notes.some((n) => !!n.deleted) };
}

/** All that is read of a Kick chat entry, in one walk up its props: Kick makes every row anew for each message once its list is full. */
export function kickLine(el: Element, name = el.querySelector('button[title]')): { sender: string | null; sent: string | null; badges: string; notes: KickNotes } {
  let sender: string | null = null;
  let sent: string | null = null;
  let badges: string | null = null;
  let notes: KickNotes | null = null;
  climb(name ?? el, 12, (p, fiber) => {
    sender ??= senderIn(p);
    sent ??= sentIn(p);
    badges ??= badgesIn(p);
    notes ??= notesIn(p, fiber);
    return sender !== null && sent !== null && badges !== null && notes ? true : null;
  });
  return { sender, sent, badges: badges ?? '', notes: notes ?? { replay: false, deleted: false } };
}

/** The name each tagged Kick row was tagged for. */
const kickTagged = new WeakMap<Element, string>();

/**
 * Tags a Kick chat row with its sender and badges, and whether it is a replay's or was deleted. A row tagged for another name (reused for
 * another message) is tagged again. False while React's props don't name the sender yet.
 */
export function tagKickLine(el: Element): boolean {
  const button = el.querySelector('button[title]');
  const name = button?.getAttribute('title') ?? '';
  const { sender, sent, badges, notes: { replay, deleted } } = kickLine(el, button);
  if (el.hasAttribute('data-cyextv-replay') !== replay) el.toggleAttribute('data-cyextv-replay', replay);
  if (el.hasAttribute('data-cyextv-removed') !== deleted) el.toggleAttribute('data-cyextv-removed', deleted);
  if (el.hasAttribute('data-cyextv-uid')) {
    const was = kickTagged.get(el);
    if (was === undefined || was === name) return true;
    el.removeAttribute('data-cyextv-uid');
    el.removeAttribute('data-cyextv-badges');
    el.removeAttribute('data-cyextv-sent');
  }
  if (badges) el.setAttribute('data-cyextv-badges', badges);
  if (!sender) return false;
  kickTagged.set(el, name);
  if (sent) el.setAttribute('data-cyextv-sent', sent);
  el.setAttribute('data-cyextv-uid', sender);
  return true;
}

/**
 * Asks Kick once who is signed in (same origin, 401 when signed out) and writes the name and ID on
 * `<html>` for the content script, which can't tell otherwise.
 */
export async function kickSelf(html: HTMLElement, get: typeof fetch = fetch): Promise<void> {
  try {
    const res = await get('/api/v1/user', { credentials: 'include', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return;
    const { id, username } = (await res.json()) as { id?: unknown; username?: unknown };
    // The ID first: the name is what the content script watches for.
    const own = idText(id);
    if (own && /^\d{1,20}$/.test(own)) html.dataset.cyextvSelfId = own;
    if (typeof username === 'string' && /^[a-z0-9_]{1,25}$/i.test(username)) html.dataset.cyextvSelf = username.toLowerCase();
  } catch {
    // Offline or a changed answer: the name stays unknown.
  }
}

/** What we add to a line: no reason to read it again. */
const OURS = ['cyextv-emote', 'cyextv-badges', 'cyextv-time', 'cyextv-word'];

/**
 * Watches Kick's chat lists only, not the whole page. Kick swaps the list when you change channel,
 * so it is looked up by id every `every` ms. `seen` gets what was added, and the row around any
 * change inside one. Returns the way to stop.
 */
export function watchKickChat(doc: Document, seen: (nodes: Element[]) => void, every = 500): () => void {
  let lists: Element[] = [];
  const observer = new MutationObserver((records) => {
    const nodes = new Set<Element>();
    for (const r of records) {
      const row = (r.target as Element).closest?.('[data-index]');
      if (r.type === 'attributes') {
        if (row) nodes.add(row);
        continue;
      }
      for (const n of r.addedNodes) {
        if (!(n instanceof Element) || n.hasAttribute('data-cyextv') || OURS.some((c) => n.classList.contains(c))) continue;
        nodes.add(n);
        if (row) nodes.add(row);
      }
    }
    if (nodes.size) seen([...nodes]);
  });
  const attach = () => {
    const now = [...doc.querySelectorAll('#chatroom-messages')];
    if (now.length === lists.length && now.every((l, i) => l === lists[i])) return;
    observer.disconnect();
    lists = now;
    for (const list of lists) observer.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['title'] });
    // What was drawn before we watched.
    if (lists.length) seen(lists);
  };
  attach();
  const timer = setInterval(attach, every);
  return () => {
    clearInterval(timer);
    observer.disconnect();
  };
}

/** Whether a Twitch chat line is the sender's first message in the channel: `props.message.isFirstMsg`. */
export function twitchFirst(el: Element): boolean {
  return (
    climb(el, 8, (p) => {
      const m = p.message as { isFirstMsg?: unknown } | undefined;
      return m && typeof m.isFirstMsg === 'boolean' ? m.isFirstMsg : null;
    }) === true
  );
}

type Props = Record<string, unknown>;
export const isProps = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Read only public fields Twitch already supplied to this viewer card. */
export function publicCard(link: HTMLAnchorElement) {
  const login = link.pathname.split('/')[1]?.toLowerCase();
  if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return;
  const protectedTarget = climb(link, 48, p => {
    for (const u of [p.user, p.targetUser, isProps(p.data) && p.data.targetUser]) {
      if (!isProps(u) || typeof u.login !== 'string' || u.login.toLowerCase() !== login) continue;
      if (u.isModerator || u.isLeadModerator || u.isBroadcaster) return true;
      if (Array.isArray(u.displayBadges) && u.displayBadges.some(b => isProps(b) &&
          ['broadcaster', 'moderator', 'lead_moderator'].includes(String(b.setID)))) return true;
    }
    return null;
  });
  link.toggleAttribute('data-cyextv-protected', !!protectedTarget);
  const data = climb(link, 22, p => {
    for (const user of [p.user,p.targetUser,p.viewer,isProps(p.data) && p.data.user]) {
      if (!isProps(user) || typeof user.login !== 'string' || user.login.toLowerCase() !== login) continue;
      const roles = isProps(user.roles) ? user.roles : {};
      const stream = isProps(user.stream) ? user.stream : null;
      const last = stream || (isProps(user.lastBroadcast) ? user.lastBroadcast : {});
      const startedAt = last.startedAt ?? last.createdAt;
      const followers = isProps(user.followers) ? user.followers.totalCount : user.followers;
      if (!user.createdAt && typeof followers !== 'number' && !startedAt && !roles.isPartner && !roles.isAffiliate) continue;
      return {login,id:idText(user.id),createdAt:typeof user.createdAt === 'string' ? user.createdAt.slice(0,40) : null,
        followers:typeof followers === 'number' ? followers : null,
        roles:{isPartner:roles.isPartner === true,isAffiliate:roles.isAffiliate === true,isStaff:roles.isStaff === true},
        lastBroadcast:{startedAt:typeof startedAt === 'string' ? startedAt.slice(0,40) : null,
          title:typeof last.title === 'string' ? last.title.slice(0,200) : null},stream:stream ? {} : null};
    }
    return null;
  });
  if (data) link.dataset.cyextvPublic = JSON.stringify(data);
}

/** Only copy display text from the badge under the pointer. */
export function badgeInfo(img: HTMLImageElement) {
  delete img.dataset.cyextvBadgeName;
  delete img.dataset.cyextvBadgeInfo;
  delete img.dataset.cyextvSubMonths;
  const badge = climb(img, 16, p => {
    for (const v of [p.badge, p.badgeData, p.badgeVersion, p]) {
      if (!isProps(v)) continue;
      const set = v.setID ?? v.setId ?? v.set_id ?? v.badgeSetID;
      const months = String(v.version ?? v.versionID ?? '');
      if (set === 'subscriber' && /^\d{1,4}$/.test(months)) {
        img.dataset.cyextvSubMonths = months;
      }
      const name = v.title ?? v.displayName ?? v.name;
      if (typeof name !== 'string') continue;
      if (typeof v.description === 'string' && v.description) return {name, description:v.description};
      // A chat line's badge has a title only.
      if (v.__typename === 'Badge') return {name, description:''};
    }
    return null;
  });
  if (badge) {
    img.dataset.cyextvBadgeName = badge.name.slice(0,120);
    img.dataset.cyextvBadgeInfo = badge.description.slice(0,700);
  }
}

const BADGE_NAME = /^[a-z0-9_-]{1,40}$/;

/** A Twitch chat line's `props.message` object, or null. */
export function twitchMessage(el: Element): Props | null {
  return climb(el, 8, (p) => (isProps(p.message) && 'user' in p.message ? p.message : null));
}

/** Badge names for the attribute: plain names only, at most 12. */
export function badgeList(names: Iterable<string>): string {
  return [...names].map((n) => n.toLowerCase()).filter((n) => BADGE_NAME.test(n)).slice(0, 12).join(',');
}

/**
 * What the mod tools need from a Twitch line: its id (`props.message.id`, a UUID, for `/delete`),
 * the sender's badges (`props.message.badges`, an object keyed by badge name) and the mod-only
 * flags Twitch attaches. Those flags have no documented shape, so they are looked for loosely: a
 * suspicious-user treatment (a key with "lowtrust" or "suspicious" whose value mentions monitoring
 * or restricting), and true booleans whose key says "returning" or "raid". Anything else is ignored.
 */
export function twitchLine(el: Element, m = twitchMessage(el)): { id: string | null; badges: string; flags: string } {
  if (!m) return { id: null, badges: '', flags: '' };
  const id = typeof m.id === 'string' && /^[0-9a-f-]{36}$/i.test(m.id) ? m.id : null;
  const badges = isProps(m.badges) ? badgeList(Object.keys(m.badges)) : '';
  const flags = new Set<string>();
  for (const [key, value] of Object.entries(m)) {
    const k = key.toLowerCase();
    if (k.includes('lowtrust') || k.includes('suspicious')) {
      const words = isProps(value) ? Object.values(value).filter((v) => typeof v === 'string').join(' ') : typeof value === 'string' ? value : '';
      if (/monitor/i.test(words)) flags.add('monitored');
      if (/restrict/i.test(words)) flags.add('restricted');
    } else if (value === true && k.includes('returning')) flags.add('returning');
    else if (value === true && k.includes('raid')) flags.add('raider');
  }
  return { id, badges, flags: [...flags].join(',') };
}

/**
 * The viewer's standing in the Twitch chat shown, from the chat room's props above the message
 * list: `isCurrentUserModerator` (true for mods and lead mods), and the broadcaster when
 * `currentUserLogin` is the channel's login. Null while no such props are found.
 */
export function twitchViewerRole(el: Element): 'broadcaster' | 'mod' | 'none' | null {
  return climb(el, 40, (p) => {
    if (typeof p.isCurrentUserModerator !== 'boolean') return null;
    const me = typeof p.currentUserLogin === 'string' ? p.currentUserLogin.toLowerCase() : null;
    const channel = typeof p.channelLogin === 'string' ? p.channelLogin.toLowerCase() : null;
    if (me && channel && me === channel) return 'broadcaster';
    return p.isCurrentUserModerator ? 'mod' : 'none';
  });
}

export function twitchViewerId(el: Element): string | null {
  return climb(el, 40, p => {
    const current = isProps(p.currentUser) ? p.currentUser : null;
    const id = idText(p.currentUserID ?? p.currentUserId ?? current?.id);
    return id && /^\d{1,20}$/.test(id) ? id : null;
  });
}

/**
 * Two more things a Twitch line can be, for the chat features: a /me message
 * (`props.message.messageType` 1, Twitch's "action"), and a line from another channel of a shared
 * chat session (a source room id on the message that isn't the channel's). The source field has
 * no documented name, so a few are looked for: `sourceRoomID`, `sourceChannelID`, `source.roomID`.
 */
export function twitchKinds(el: Element, channelId: string | null, m = twitchMessage(el)): { action: boolean; shared: boolean } {
  if (!m) return { action: false, shared: false };
  const action = m.messageType === 1 || m.type === 'action';
  const source = isProps(m.source) ? m.source : isProps(m.sourceData) ? m.sourceData : null;
  const room = idText(m.sourceRoomID) ?? idText(m.sourceChannelID) ?? (source ? (idText(source.roomID) ?? idText(source.channelID) ?? idText(source.sourceRoomID)) : null);
  return { action, shared: !!room && !!channelId && room !== channelId };
}

const REPLAY_ID = /^\d{1,20}$/;
const replayId = (v: unknown): string | null => (typeof v === 'string' && REPLAY_ID.test(v) ? v : typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? String(v) : null);
/** A commenter as Twitch keeps it: an ID string, or an object with `id`. */
const commenterId = (v: unknown): string | null => replayId(v) ?? (isProps(v) ? replayId(v.id) : null);

/**
 * A chat replay line's author (past broadcasts and clips). Twitch's line component (two fibers
 * above `.vod-message`, checked on twitch.tv in November 2026) has `messageContext.author.id` and
 * `messageContext.comment.commenter` (the ID as a string). Older shapes are kept as fallbacks:
 * `comment.commenter.id`, the same under `message`, and `commenter.id`. Digits only.
 */
export function twitchReplaySender(el: Element): string | null {
  return climb(el, 10, (p) => {
    // Over a clip the same object is `message`.
    const ctx = isProps(p.messageContext) ? p.messageContext : isProps(p.message) ? p.message : null;
    if (ctx) {
      const id = (isProps(ctx.author) ? replayId(ctx.author.id) : null) ?? (isProps(ctx.comment) ? commenterId(ctx.comment.commenter) : null);
      if (id) return id;
    }
    for (const k of ['comment', 'message']) {
      const c = p[k];
      if (isProps(c) && 'commenter' in c) {
        const id = commenterId(c.commenter);
        if (id) return id;
      }
    }
    return 'commenter' in p ? commenterId(p.commenter) : null;
  });
}

const LOGIN = /^[a-z0-9_]{1,25}$/;
const replayLogin = (v: unknown): string | null => (typeof v === 'string' && LOGIN.test(v.toLowerCase()) ? v.toLowerCase() : null);

/**
 * The channel a chat replay belongs to: the video's or clip's owner (`video.owner`,
 * `clip.broadcaster`), else a component with both `channelID` and `channelLogin`. On twitch.tv
 * (November 2026) that is the chat panel (`Loadable(ChatVideo)`) about 50 fibers above the replay
 * list; the components nearer the list have `channelID` alone and are passed over.
 */
export function twitchReplayChannel(el: Element): { id: string; login: string } | null {
  return climb(el, 100, (p) => {
    const owner = (isProps(p.video) && isProps(p.video.owner) ? p.video.owner : null) ?? (isProps(p.clip) && isProps(p.clip.broadcaster) ? p.clip.broadcaster : null);
    const id = owner ? replayId(owner.id) : (replayId(p.channelID) ?? replayId(p.channelId));
    const login = replayLogin(owner ? owner.login : p.channelLogin);
    return id && login ? { id, login } : null;
  });
}

/** What the stats overlay shows, read from Twitch's player. Numbers only; anything else is left out. */
export type PlayerStats = { latency?: number; buffer?: number; fps?: number; bitrate?: number; dropped?: number; width?: number; height?: number };

type Callable = Record<string, unknown>;
const call = (o: Callable, name: string): unknown => {
  const f = o[name];
  if (typeof f !== 'function') return undefined;
  try {
    return (f as () => unknown).call(o);
  } catch {
    return undefined;
  }
};
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/**
 * Twitch's media player above the video (`props.mediaPlayerInstance`, the object its own
 * "Advanced video stats" reads), asked for its numbers through its own getters. Read only:
 * nothing is set. Null when no player is found.
 */
export function twitchPlayerStats(el: Element): PlayerStats | null {
  const player = climb(el, 30, (p) => (isProps(p.mediaPlayerInstance) ? (p.mediaPlayerInstance as Callable) : null));
  if (!player) return null;
  const core = isProps(player.core) ? (player.core as Callable) : null;
  const ask = (name: string) => num(call(player, name)) ?? (core ? num(call(core, name)) : undefined);
  const quality = call(player, 'getQuality');
  const q = isProps(quality) ? quality : {};
  const out: PlayerStats = {
    latency: ask('getLiveLatency'),
    buffer: ask('getBufferDuration'),
    fps: ask('getVideoFrameRate') ?? num(q.framerate),
    bitrate: ask('getVideoBitRate') ?? num(q.bitrate),
    dropped: ask('getDroppedFrames'),
    width: num(q.width),
    height: num(q.height),
  };
  return Object.values(out).some((v) => v !== undefined) ? out : null;
}

/** The stats as the attribute's text: `latency:1.23;fps:60`, numbers only. */
export function statsText(s: PlayerStats): string {
  return Object.entries(s)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}:${Math.round((v as number) * 100) / 100}`)
    .join(';');
}

// Built-in highlights (deck parity): replies, channel-point highlights and the kind of a notice
// row. None of these fields is documented, so each is looked for under the names Twitch's own
// chat (and the IRC tags behind it) uses, and anything else is ignored. Needs a live check.
const LOGIN_LIKE = /^[a-z0-9_]{2,25}$/;
const loginOf = (v: unknown): string | null => (typeof v === 'string' && LOGIN_LIKE.test(v.toLowerCase()) ? v.toLowerCase() : null);

/** Who a Twitch line replies to (`message.reply.parentUserLogin`), and whether it was highlighted with channel points. */
export function twitchExtras(el: Element, m = twitchMessage(el)): { reply: string | null; redeemed: boolean } {
  if (!m) return { reply: null, redeemed: false };
  const r = isProps(m.reply) ? m.reply : null;
  const reply = r ? (loginOf(r.parentUserLogin) ?? loginOf(r.parentLogin) ?? loginOf(r.parentDisplayName)) : loginOf(m.replyParentUserLogin);
  const tags = isProps(m.tags) ? m.tags : {};
  const ids = [m.msgId, m.msgID, m.messageMsgId, tags['msg-id']];
  const redeemed = m.isHighlighted === true || m.highlighted === true || ids.includes('highlighted-message');
  return { reply, redeemed };
}

/** IRC notice ids (`msg-id`) and the built-in highlight they belong to. */
const NOTICE_IDS: Record<string, 'sub' | 'announcement' | 'streak' | 'raid'> = {
  raid: 'raid',
  watchstreak: 'streak',
  sub: 'sub',
  resub: 'sub',
  subgift: 'sub',
  submysterygift: 'sub',
  anonsubgift: 'sub',
  anonsubmysterygift: 'sub',
  giftpaidupgrade: 'sub',
  anongiftpaidupgrade: 'sub',
  primepaidupgrade: 'sub',
  announcement: 'announcement',
  viewermilestone: 'streak',
};

/** What a Twitch notice row is, from its props: a `msgId`-like string with a known IRC notice id. */
export function twitchNotice(el: Element): 'sub' | 'announcement' | 'streak' | 'raid' | null {
  return climb(el, 10, (p) => {
    for (const o of [p, p.message, p.notice, p.event]) {
      if (!isProps(o)) continue;
      const tags = isProps(o.tags) ? o.tags : {};
      for (const v of [o.msgId, o.msgID, o.noticeType, o.type, tags['msg-id'], tags.msgId]) {
        if (typeof v !== 'string' || v.length > 48) continue;
        const key = v.toLowerCase().replace(/[-_]/g, '');
        if (Object.hasOwn(NOTICE_IDS, key)) return NOTICE_IDS[key]!;
      }
    }
    return null;
  });
}

/** Use Twitch's own viewer-card controller, with the mentioned login and the line's position. */
export function openMention(target: Element): boolean {
  const login = target.getAttribute('data-cyextv-at');
  const row = target.closest('[data-a-target="chat-line-message"]');
  if (!row || !login || !/^[a-z0-9_]{1,25}$/i.test(login)) return false;
  const pick = (p: Record<string, unknown>) => typeof p.onUsernameClick === 'function' ? p : null;
  let props = climb(row, 32, pick);
  if (!props && row.hasAttribute('data-cyextv-history')) {
    const list = row.ownerDocument.querySelector('[data-test-selector="chat-scrollable-area__message-container"]');
    const live = list?.querySelector('[data-a-target="chat-line-message"]:not([data-cyextv-history])');
    if (list) props = climb(live ?? list, 90, pick);
  }
  if (typeof props?.onUsernameClick !== 'function') return false;
  try {
    props.onUsernameClick(login, 'chat_message', row.getAttribute('data-cyextv-msgid') ?? undefined, target.getBoundingClientRect().bottom);
    return true;
  } catch { return false; }
}

/** Only export public badge identifiers. Channel artwork wins over a global version. */
export function badgeCatalogue(list: Element): Record<string, string> {
  const out: Record<string, string> = {};
  const global = climb(list, 90, p => isProps(p.globalBadgeData) && Array.isArray(p.globalBadgeData.badges) ? p.globalBadgeData.badges : null);
  const channel = climb(list, 90, p => isProps(p.data) && isProps(p.data.user) && Array.isArray(p.data.user.broadcastBadges) ? p.data.user.broadcastBadges : null);
  for (const items of [global, channel]) {
    for (const b of items?.slice(0, 4000) ?? []) {
      if (!isProps(b) || typeof b.setID !== 'string' || !/^[\w-]{1,80}$/.test(b.setID)) continue;
      if (!/^[\w-]{1,80}$/.test(String(b.version ?? ''))) continue;
      const url = b.image2x ?? b.image1x ?? b.imageURL ?? b.image4x;
      const id = typeof url === 'string' && /^https:\/\/static-cdn\.jtvnw\.net\/badges\/v1\/([\da-f-]{36})\//i.exec(url)?.[1];
      if (id) out[b.setID + '/' + b.version] = id;
    }
  }
  return out;
}
