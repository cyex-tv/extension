// Reading Twitch's and Kick's React props. The one place that knows their internals, so a site
// change is a fix here. Every read is defensive: a shape that doesn't match gives `null`.

type Fiber = { memoizedProps?: unknown; return?: Fiber | null };

function fiberOf(el: Element): Fiber | null {
  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  return key ? ((el as unknown as Record<string, Fiber>)[key] ?? null) : null;
}

/** Walks up from `el`'s fiber, at most `depth` steps, returning the first `pick` that isn't null. */
function climb<T>(el: Element, depth: number, pick: (props: Record<string, unknown>) => T | null): T | null {
  let f = fiberOf(el);
  for (let i = 0; f && i < depth; i++, f = f.return ?? null) {
    const p = f.memoizedProps;
    if (p && typeof p === 'object') {
      const hit = pick(p as Record<string, unknown>);
      if (hit !== null) return hit;
    }
  }
  return null;
}

const idText = (v: unknown): string | null => (typeof v === 'string' && /^\d+$/.test(v) ? v : typeof v === 'number' ? String(v) : null);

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

/** A Kick chat entry's sender: `props.message.sender.id` (or `props.sender.id`). */
export function kickSender(el: Element): string | null {
  const button = el.querySelector('button[title]') ?? el;
  return climb(button, 12, (p) => {
    const m = p.message as { sender?: { id?: unknown } } | undefined;
    const s = (p.sender as { id?: unknown } | undefined) ?? m?.sender;
    return idText(s?.id);
  });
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
const isProps = (v: unknown): v is Props => typeof v === 'object' && v !== null && !Array.isArray(v);
const BADGE_NAME = /^[a-z0-9_-]{1,40}$/;

/** A Twitch chat line's `props.message` object, or null. */
function twitchMessage(el: Element): Props | null {
  return climb(el, 8, (p) => (isProps(p.message) && 'user' in p.message ? p.message : null));
}

/** Badge names for the attribute: plain names only, at most 12. */
function badgeList(names: Iterable<string>): string {
  return [...names].map((n) => n.toLowerCase()).filter((n) => BADGE_NAME.test(n)).slice(0, 12).join(',');
}

/**
 * What the mod tools need from a Twitch line: its id (`props.message.id`, a UUID, for `/delete`),
 * the sender's badges (`props.message.badges`, an object keyed by badge name) and the mod-only
 * flags Twitch attaches. Those flags have no documented shape, so they are looked for loosely: a
 * suspicious-user treatment (a key with "lowtrust" or "suspicious" whose value mentions monitoring
 * or restricting), and true booleans whose key says "returning" or "raid". Anything else is ignored.
 */
export function twitchLine(el: Element): { id: string | null; badges: string; flags: string } {
  const m = twitchMessage(el);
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

/** A Kick chat entry's sender badges: `sender.identity.badges[].type`. */
export function kickBadges(el: Element): string {
  const button = el.querySelector('button[title]') ?? el;
  return (
    climb(button, 12, (p) => {
      const m = p.message as { sender?: unknown } | undefined;
      const s = (isProps(p.sender) ? p.sender : null) ?? (isProps(m?.sender) ? m.sender : null);
      const identity = s && isProps(s.identity) ? s.identity : null;
      if (!identity || !Array.isArray(identity.badges)) return null;
      return badgeList(identity.badges.flatMap((b) => (isProps(b) && typeof b.type === 'string' ? [b.type] : [])));
    }) ?? ''
  );
}

/**
 * Two more things a Twitch line can be, for the chat features: a /me message
 * (`props.message.messageType` 1, Twitch's "action"), and a line from another channel of a shared
 * chat session (a source room id on the message that isn't the channel's). The source field has
 * no documented name, so a few are looked for: `sourceRoomID`, `sourceChannelID`, `source.roomID`.
 */
export function twitchKinds(el: Element, channelId: string | null): { action: boolean; shared: boolean } {
  const m = twitchMessage(el);
  if (!m) return { action: false, shared: false };
  const action = m.messageType === 1 || m.type === 'action';
  const source = isProps(m.source) ? m.source : isProps(m.sourceData) ? m.sourceData : null;
  const room = idText(m.sourceRoomID) ?? idText(m.sourceChannelID) ?? (source ? (idText(source.roomID) ?? idText(source.channelID) ?? idText(source.sourceRoomID)) : null);
  return { action, shared: !!room && !!channelId && room !== channelId };
}
