// Highlights by badge (cyex deck's Highlights → Badges): lines from someone wearing a badge
// (moderator, vip, subscriber, founder, broadcaster, or any badge by its name) get that rule's
// colour and, if asked, the chime. A line another highlight already took keeps that one. Badge
// names come from `site.badges()` (Twitch's message data or badge pictures; Kick's props).
// Also here: how every highlight looks (a tint, a light tint, or nothing) and how
// strong the tint is.
import type { BadgeRule, HighlightSettings } from '../chat-settings';
import type { Feature, FeatureContext, MessageInfo } from '../types';
import { CHIME_WARMUP_MS, Chime } from './chime';
import { ownNames } from './match';
import { Inbox, heardListed, inboxed, noteListed } from './inbox';
import { MentionNotifier } from '../notify/mentions';
import { type WhenEnv, WhenSense, holds, isSilent } from './when';

export const BADGE_COLOR = '#d9822b';
const STYLE_ID = 'cyextv-badge-hl';
const LOOK_ID = 'cyextv-hl-look';
const LINE_CSS = '[data-cyextv-line] { background: color-mix(in srgb, var(--cyextv-hl) 18%, transparent); }';

/** Rules that cover more than one badge name: `moderator` (or `mod`) also finds lead moderators, `sub` subscribers. */
const SAME: Record<string, string[]> = { moderator: ['moderator', 'lead_moderator'], mod: ['moderator', 'lead_moderator'], sub: ['subscriber'] };

/** The first rule a line's badges match (whose conditions hold, given `env`), or null. */
export function badgeMatch(rules: readonly BadgeRule[], badges: readonly string[], env?: WhenEnv): BadgeRule | null {
  if (!rules.length || !badges.length) return null;
  for (const r of rules) {
    if (r.when && (!env || !holds(r.when, env))) continue;
    const names = SAME[r.badge] ?? [r.badge];
    if (badges.some((b) => names.includes(b))) return r;
  }
  return null;
}

/** The rules that draw highlights another way than the standard tint. */
export function highlightLookCss(h: Pick<HighlightSettings, 'style' | 'opacity'>): string {
  // `html` in front: wins over the highlight features' own rule, whichever loaded first.
  // On Kick the tint is on the line's own block, not the row (highlights.ts).
  const sel = 'html :is([data-cyextv-line]:not(#chatroom-messages [data-index]),#chatroom-messages [data-index][data-cyextv-line] > div > div:first-child)';
  if (h.style === 'none') return `${sel}{background:none!important}`;
  if (h.style === 'minimal') return `${sel}{background:color-mix(in srgb,var(--cyextv-hl) ${h.opacity / 2}%,transparent)!important}`;
  return `${sel}{background:color-mix(in srgb,var(--cyextv-hl) ${h.opacity}%,transparent)!important}`;
}

export function badgeHighlights(): Feature {
  let ctx: FeatureContext | null = null;
  let style: HTMLStyleElement | null = null;
  let chime: Chime | null = null;
  let mine = new Set<string>();
  let never = new Set<string>();
  let startedAt = 0;
  let sense: WhenSense | null = null;
  let inbox: Inbox | null = null;
  let notifier: MentionNotifier | null = null;

  const ruleFor = (login: string | null, badges: readonly string[], first: boolean): BadgeRule | null => {
    if (!ctx || (login && (never.has(login) || mine.has(login)))) return null;
    return badgeMatch(ctx.settings.highlight.badges, badges, sense?.env(ctx.channel()?.login ?? null, first));
  };
  const alert = (rule: BadgeRule, info: MessageInfo, listed: boolean) => {
    if (!ctx) return;
    const channel = ctx.channel();
    const login = info.login?.toLowerCase() ?? null;
    const silent = isSilent(ctx.settings.highlight.muted, channel?.login ?? null);
    // Judged again after a settings change: no second alert (as in highlights.ts).
    const live = info.at > 0 && info.at >= startedAt;
    if (rule.sound && !silent && live && ctx.now() - startedAt >= CHIME_WARMUP_MS) chime?.play();
    if (rule.show && inbox && info.at > 0 && login && channel && !listed) {
      inbox.add({ platform: channel.platform, channel: channel.login, login, text: info.text, at: info.sent ?? info.at });
    }
    if (rule.notify && !silent && notifier && login && channel && live) notifier.highlight(channel, info, false);
  };

  return {
    id: 'badgeHighlights',
    enabled: (s) => s.highlight.badges.length > 0,
    start(c) {
      ctx = c;
      startedAt = c.now();
      mine = ownNames(c.site.self(c.doc), c.settings.chat.myNames);
      never = new Set(c.settings.chat.neverHighlight);
      sense = new WhenSense(c.doc, c.site, c.now);
      inbox = c.settings.chat.mentionsInbox && c.local && c.settings.highlight.badges.some((r) => r.show) ? new Inbox(c.local) : null;
      notifier = c.settings.notify.mentions && c.send && c.settings.highlight.badges.some((r) => r.notify) ? new MentionNotifier(c.doc, c.settings.notify, c.send, c.now) : null;
      style = c.doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = LINE_CSS;
      (c.doc.head ?? c.doc.documentElement).append(style);
      if (c.settings.highlight.badges.some((r) => r.sound)) chime = new Chime(c.doc, c.now, c.settings.chat.sound, c.settings.chat.volume);
    },
    message(message, info) {
      if (!ctx || message.hasAttribute('data-cyextv-hl')) return;
      const rule = ruleFor(info.login?.toLowerCase() ?? null, ctx.site.badges(message), ctx.site.isFirst(message));
      if (!rule) return;
      const el = message as HTMLElement;
      el.dataset.cyextvHl = 'badge';
      el.dataset.cyextvLine = '';
      el.style.setProperty('--cyextv-hl', rule.color || BADGE_COLOR);
      if (info.told) return;
      alert(rule, info, inboxed.has(message));
      if (rule.show && inbox && info.at > 0 && info.login && ctx.channel()) inboxed.add(message);
    },
    heard(info) {
      const rule = info.taken ? null : ruleFor(info.login, info.badges, false);
      if (!rule) return;
      alert(rule, info, heardListed.has(info.id));
      if (rule.show && inbox && info.at > 0 && ctx?.channel()) noteListed(info.id);
    },
    stop() {
      ctx?.doc.querySelectorAll<HTMLElement>('[data-cyextv-hl="badge"]').forEach((m) => {
        delete m.dataset.cyextvHl;
        delete m.dataset.cyextvLine;
        m.style.removeProperty('--cyextv-hl');
      });
      style?.remove();
      style = null;
      chime?.close();
      chime = null;
      inbox?.close();
      inbox = null;
      notifier = null;
      sense = null;
      ctx = null;
    },
  };
}

/** The highlight look (style and tint strength), when it isn't the standard one. */
export function highlightLook(): Feature {
  let style: HTMLStyleElement | null = null;
  return {
    id: 'highlightLook',
    enabled: (s) => s.highlight.style !== 'standard' || s.highlight.opacity !== 18,
    start(c) {
      style = c.doc.createElement('style');
      style.id = LOOK_ID;
      style.textContent = highlightLookCss(c.settings.highlight);
      (c.doc.head ?? c.doc.documentElement).append(style);
    },
    stop() {
      style?.remove();
      style = null;
    },
  };
}
