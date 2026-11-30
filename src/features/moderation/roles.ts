// Whether the viewer moderates the chat shown, and who must never be acted on.
//
// The viewer is a mod (or lead mod, or the broadcaster) when any of these says so:
// - the page script found Twitch's chat room props (`isCurrentUserModerator`, `currentUserLogin`
//   against `channelLogin`) and wrote `data-cyextv-role` on <html>;
// - the viewer's login (or one of "Your other names") is the channel's: the broadcaster;
// - a line the viewer sent carries a moderator, lead moderator or broadcaster badge (Twitch's
//   props, or the badge pictures; Kick's props).
// Until one of them does, no mod tool shows.

export type Role = 'broadcaster' | 'lead' | 'mod';

const RANK: Record<Role, number> = { mod: 1, lead: 2, broadcaster: 3 };

/** Badges whose wearers are never timed out, banned, warned or nuked from here. */
export const PROTECTED = new Set(['broadcaster', 'moderator', 'lead_moderator', 'staff', 'admin', 'global_mod']);

export function strongest(...roles: (Role | null)[]): Role | null {
  let best: Role | null = null;
  for (const r of roles) if (r && (!best || RANK[r] > RANK[best])) best = r;
  return best;
}

/** The role a line's badges show for its sender. */
export function roleFromBadges(badges: readonly string[]): Role | null {
  if (badges.includes('broadcaster')) return 'broadcaster';
  if (badges.includes('lead_moderator')) return 'lead';
  if (badges.includes('moderator')) return 'mod';
  return null;
}

/** What the page script wrote on <html>; "none" and anything unknown give null. */
export function pageRole(doc: Document): Role | null {
  const r = doc.documentElement.dataset.cyextvRole;
  return r === 'broadcaster' || r === 'mod' ? r : null;
}

export const isProtected = (badges: readonly string[]) => badges.some((b) => PROTECTED.has(b));

/** Tracks the viewer's role in one channel. */
export class RoleWatch {
  private fromLines: Role | null = null;
  private channel: string | null = null;

  constructor(
    private doc: Document,
    /** Logins that are the viewer (their own and "Your other names"). */
    private own: () => ReadonlySet<string>,
  ) {}

  /** Forgets what lines said when the channel changes. */
  setChannel(login: string | null): void {
    if (login === this.channel) return;
    this.channel = login;
    this.fromLines = null;
  }

  /** A line from the viewer: its badges may show their role. Returns true when the role grew. */
  sawOwnLine(badges: readonly string[]): boolean {
    const before = this.fromLines;
    this.fromLines = strongest(this.fromLines, roleFromBadges(badges));
    return this.fromLines !== before;
  }

  role(): Role | null {
    const owner = this.channel && this.own().has(this.channel) ? 'broadcaster' : null;
    return strongest(pageRole(this.doc), owner, this.fromLines);
  }
}
