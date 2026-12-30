// The mod bar on the site's user card (timeouts, ban, warn, roles, delete last message), and what
// the open card changes around it: that person's lines are marked, and the site's own mod buttons
// go from the card of someone who can't be acted on.
import { inPart } from '../../sites/index';
import { arrangeCard, cardBody } from '../people/card-layout';
import { watchCard } from '../people/card-watch';
import { type ModAction, describeWhom, formatDuration, supports, validLogin } from './commands';
import type { Mod } from './mod';
import type { SeenLog } from './nuke';

const BAR = 'data-cyextv-modbar';
const CARDED = 'data-cyextv-carded';
/** Twitch's own badge pictures. cyex deck keeps its own under the same path, so the host counts too. */
const TWITCH_BADGE = 'img[src^="https://static-cdn.jtvnw.net/badges/v1/"]';
/** Ours on the card: badges of any list, and the badges of old lines. */
const NOT_THE_CARDS = '[data-cyextv],.cyextv-cf-badges,[data-cyextv-usercard],[role="tabpanel"]';

/** `toastId`: our own note, which is no card. */
export function cardBar(mod: Mod, seen: SeenLog, toastId: string) {
  const { ctx, m, panels, run, toast, protectedLogin } = mod;
  const { button, div } = panels;
  const { platform } = ctx.site;
  let frame = 0;
  /** Whose card is open. */
  let shown: string | null = null;
  /** The same, while their lines are marked. */
  let cardLogin: string | null = null;
  /** Points "Delete last message" at that person's newest message, in its tooltip and for its click. */
  let aimDelete = () => {};

  function setCarded(login: string | null) {
    const want = m.cardHighlight && mod.active() ? login : null;
    if (want === cardLogin) return;
    cardLogin = want;
    ctx.doc.querySelectorAll(`[${CARDED}]`).forEach((n) => n.removeAttribute(CARDED));
    if (!want) return;
    const list = ctx.site.chatList(ctx.doc);
    if (list) for (const msg of ctx.site.messages(list)) if (ctx.site.login(msg) === want) msg.setAttribute(CARDED, '');
  }

  /** The open card and whose it is, as its own name link says; null without one. */
  const whose = () => {
    const found = ctx.site.userCard(ctx.doc);
    return found?.guessed ? null : found;
  };

  function buildBar(login: string): HTMLElement {
    const d = ctx.doc;
    const bar = d.createElement('div');
    bar.setAttribute(BAR, login);
    bar.setAttribute('data-cyextv', '');
    const head = div('cyextv-mb-row');
    head.append(div('cyextv-mb-label', 'Moderation'), div('cyextv-mb-who', login));
    /** The site can show someone else in the same card: nothing happens to anyone but the person named here. */
    const act = (action: ModAction) => {
      if (whose()?.login === login) return void run(action);
      toast(`Not sent: ${describeWhom(action)}. The card shows someone else now.`);
      schedule();
    };
    const reason = d.createElement('input');
    reason.type = 'text';
    reason.maxLength = 200;
    reason.placeholder = supports(platform, 'warn') ? 'Reason (to warn)' : 'Reason (optional)';
    reason.setAttribute('aria-label', 'Reason');
    reason.addEventListener('keydown', (e) => e.stopPropagation());
    const why = () => reason.value.trim() || undefined;

    const presets = div('cyextv-mb-row');
    for (const s of m.timeouts) presets.append(button(formatDuration(s), () => act({ kind: 'timeout', login, seconds: s, reason: why() }), '', `Time out ${formatDuration(s)}`));
    presets.append(
      button('Ban', () => act({ kind: 'ban', login, reason: why() }), 'cyextv-mb-danger', `Ban ${login}`),
      button('Unban', () => act({ kind: 'unban', login }), '', `Unban ${login} (also ends a timeout)`),
    );

    const row = div('cyextv-mb-row');
    row.append(reason);
    if (supports(platform, 'warn'))
      row.append(
        button('Warn', () => {
          const r = why();
          if (!r) {
            reason.focus();
            return toast('A warning needs a reason.');
          }
          act({ kind: 'warn', login, reason: r });
        }, '', `Warn ${login}`),
      );
    bar.append(head, presets, row);
    // Mod and VIP: the broadcaster and lead mods (Twitch refuses what their role can't do).
    const r = mod.role();
    if (ctx.settings.modPlus.roleButtons && (r === 'broadcaster' || r === 'lead') && supports(platform, 'mod')) {
      const roles = div('cyextv-mb-row');
      roles.append(
        button('Mod', () => act({ kind: 'mod', login }), '', `Make ${login} a mod`),
        button('Unmod', () => act({ kind: 'unmod', login }), '', `Take ${login}’s mod away`),
        button('VIP', () => act({ kind: 'vip', login }), '', `Make ${login} a VIP`),
        button('Un-VIP', () => act({ kind: 'unvip', login }), '', `Take ${login}’s VIP away`),
      );
      bar.append(roles);
    }
    if (supports(platform, 'delete')) {
      let last = seen.lastOf(login);
      const del = button('Delete last message', () => {
        if (last?.id) act({ kind: 'delete', id: last.id });
      });
      aimDelete = () => {
        last = seen.lastOf(login);
        del.disabled = del.hidden = !last;
        del.title = last ? `Delete: ${last.text.slice(0, 80)}` : 'No message from them seen here';
        del.setAttribute('aria-label', del.title);
      };
      aimDelete();
      const r2 = div('cyextv-mb-row');
      r2.append(del);
      bar.append(r2);
    }
    return bar;
  }

  function protectCard(card: Element, login: string) {
    const link = card.querySelector('.viewer-card-header__display-name a[href]');
    link?.dispatchEvent(new Event('cyextv-public-card', { bubbles: true }));
    // Kick's come with its lines (`protectedLogin`). A badge of another list can be named "Moderator" by its wearer.
    // Twitch's English labels can end in "badge".
    const protectedUser = protectedLogin(login) || link?.hasAttribute('data-cyextv-protected') ||
      [...card.querySelectorAll(TWITCH_BADGE)].some(img =>
        !inPart(card, img, NOT_THE_CARDS) &&
        /^(?:(?:head |lead )?moderator|broadcaster)(?: badge)?$/i.test((img.getAttribute('alt') || img.getAttribute('title') || '').trim()));
    for (const button of card.querySelectorAll('button,[role="button"]')) {
      if (inPart(card, button, '[data-cyextv-modbar],[role="menu"],[role="tabpanel"]')) continue;
      const label = [button.getAttribute('aria-label'), button.getAttribute('title'), button.getAttribute('data-a-target'), button.getAttribute('data-test-selector'), button.parentElement?.getAttribute('data-a-target')].join(' ');
      if (/(?:^|[ -])(?:ban|timeout|time out|warn|unban)(?:$|[ -])/i.test(label))
        button.classList.toggle('cyextv-protected-action', !!protectedUser);
    }
    return protectedUser;
  }

  function syncCard() {
    frame = 0;
    const on = mod.active();
    const found = on && m.usercardBar ? whose() : null;
    shown = found?.login ?? null;
    const existing = ctx.doc.querySelector<HTMLElement>(`[${BAR}]`);
    if (!found || protectCard(found.card, found.login) || !validLogin(platform, found.login)) {
      existing?.remove();
      setCarded(on && found ? found.login : null);
      return;
    }
    setCarded(found.login);
    if (existing && existing.getAttribute(BAR) === found.login && found.card.contains(existing)) {
      aimDelete();
      return;
    }
    existing?.remove();
    const bar = buildBar(found.login);
    const first = found.card.querySelector('[data-cyextv-usercard-notes], [data-cyextv-usercard]');
    if (first) first.before(bar);
    else cardBody(found.card).append(bar);
    arrangeCard(found.card);
  }

  function schedule() {
    if (frame) return;
    const win = ctx.doc.defaultView;
    if (win) frame = win.requestAnimationFrame(syncCard);
    else syncCard();
  }

  const stopWatch = watchCard(ctx, (records, list) => {
    if (!mod.active()) return;
    for (const r of records) {
      if (list && list.contains(r.target)) continue;
      if (r.target instanceof Element && r.target.closest(`[${BAR}], .cyextv-mp, #${toastId}`)) continue;
      if (r.addedNodes.length || r.removedNodes.length) return schedule();
    }
  });

  return {
    schedule,
    /** A new line: marked when it is from the person whose card is open, and then their last message. */
    line(msg: Element, login: string) {
      if (login !== shown) return;
      if (cardLogin) msg.setAttribute(CARDED, '');
      schedule();
    },
    clear() {
      ctx.doc.querySelectorAll('.cyextv-protected-action').forEach((el) => el.classList.remove('cyextv-protected-action'));
      ctx.doc.querySelectorAll(`[${BAR}]`).forEach((n) => n.remove());
      ctx.doc.querySelectorAll(`[${CARDED}]`).forEach((n) => n.removeAttribute(CARDED));
      cardLogin = shown = null;
    },
    stop() {
      stopWatch();
      if (frame) ctx.doc.defaultView?.cancelAnimationFrame(frame);
      frame = 0;
    },
  };
}
