// When a highlight or ignore rule applies (cyex deck's rule conditions): only in some channels (or
// never in them), only with a role of yours there, only for someone's first message, only while
// the channel is live or offline. Every condition set must hold; a rule without any always
// applies. Categories and bursts (deck has those too) aren't here: the page doesn't say a
// channel's category reliably, and bursts need a per-chatter clock we don't keep.
import { pageRole } from '../moderation/roles';
import type { Site } from '../../sites/index';

export type WhenRole = 'vip' | 'mod' | 'broadcaster';
export type WhenLive = 'live' | 'offline';
export const WHEN_ROLES: readonly WhenRole[] = ['vip', 'mod', 'broadcaster'];
export const WHEN_LIVE: readonly WhenLive[] = ['live', 'offline'];

export type When = {
  /** Channel logins. */
  channels?: string[];
  /** Never in `channels`, instead of only there. */
  notChannels?: boolean;
  /** Your role there, at least this one. */
  role?: WhenRole;
  /** Only for a chatter's first message in the channel. */
  firstOnly?: boolean;
  live?: WhenLive;
};

/** Where a message is judged: the channel, your role there, whether it's live, and the line. */
export type WhenEnv = { channel: string | null; role: WhenRole | null; live: boolean | null; first: boolean };

const MAX_CHANNELS = 50;
/** Kick's channel addresses can have hyphens. */
const LOGIN = /^[a-z0-9_-]{2,40}$/;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A stored `when`, checked; undefined when nothing is set (the rule always applies). */
export function readWhen(v: unknown): When | undefined {
  if (!isObj(v)) return undefined;
  const raw = Array.isArray(v.channels) ? v.channels : typeof v.channels === 'string' ? v.channels.split(/[\s,]+/) : [];
  const channels = [...new Set(raw.flatMap((c) => (typeof c === 'string' ? [c.trim().replace(/^[#@]/, '').toLowerCase()] : [])).filter((c) => LOGIN.test(c)))].slice(0, MAX_CHANNELS);
  const out: When = {};
  if (channels.length) {
    out.channels = channels;
    if (v.notChannels === true) out.notChannels = true;
  }
  if (WHEN_ROLES.includes(v.role as WhenRole)) out.role = v.role as WhenRole;
  if (v.firstOnly === true) out.firstOnly = true;
  if (WHEN_LIVE.includes(v.live as WhenLive)) out.live = v.live as WhenLive;
  return Object.keys(out).length ? out : undefined;
}

const RANK: Record<WhenRole, number> = { vip: 1, mod: 2, broadcaster: 3 };

/** Whether a rule's conditions hold here. Unknown (the page doesn't say) never holds. */
export function holds(w: When | undefined, env: WhenEnv): boolean {
  if (!w) return true;
  if (w.channels?.length) {
    const inList = !!env.channel && w.channels.includes(env.channel);
    if (w.notChannels ? inList : !inList) return false;
  }
  if (w.role && (!env.role || RANK[env.role] < RANK[w.role])) return false;
  if (w.firstOnly && !env.first) return false;
  if (w.live && (env.live === null || env.live !== (w.live === 'live'))) return false;
  return true;
}

/** How long "live or offline" is trusted before the page is read again. */
const LIVE_TTL_MS = 5000;

/**
 * Your role and the channel's live state, read cheaply: the role from the page script's tag
 * (broadcaster, mod) and the badges on your own lines (vip); live from the page, at most every
 * few seconds.
 */
export class WhenSense {
  private ownBadges: string[] = [];
  private liveAt = -Infinity;
  private liveNow: boolean | null = null;

  constructor(
    private doc: Document,
    private site: Site,
    private now: () => number,
  ) {}

  /** Badges on a line of yours. */
  sawOwn(badges: readonly string[]): void {
    this.ownBadges = [...badges];
  }

  role(): WhenRole | null {
    const page = pageRole(this.doc);
    const b = this.ownBadges;
    if (page === 'broadcaster' || b.includes('broadcaster')) return 'broadcaster';
    if (page === 'mod' || page === 'lead' || b.includes('moderator') || b.includes('lead_moderator')) return 'mod';
    return b.includes('vip') ? 'vip' : null;
  }

  live(): boolean | null {
    const t = this.now();
    if (t - this.liveAt > LIVE_TTL_MS) {
      this.liveAt = t;
      this.liveNow = this.site.isLive?.(this.doc) ?? null;
    }
    return this.liveNow;
  }

  env(channel: string | null, first: boolean): WhenEnv {
    return { channel, role: this.role(), live: this.live(), first };
  }
}

/** Silent chats (cyex deck's): no sounds and no notifications there. */
export const isSilent = (muted: readonly string[], channel: string | null) => !!channel && muted.includes(channel);
