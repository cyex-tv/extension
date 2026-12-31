// The buttons at the start of each chat line (delete, time out, ban, warn, unban) and pin at its end.
import type { ModButton } from '../../settings';
import { formatDuration, supports, validLogin } from './commands';
import type { Mod } from './mod';
import { pinFromMenu } from './pin';
import { ICONS, MODDED, svg } from './style';

export const MOD = 'data-cyextv-mod';
export const HEAD = 'data-cyextv-modhead';
const ACT = 'data-cyextv-mod-act';

const BUTTON_LABEL: Record<ModButton, string> = { delete: 'Delete message', timeout: 'Time out', ban: 'Ban', warn: 'Warn', unban: 'Unban', pin: 'Pin message' };

/** `pinLine` pins a line through the site's own menu. */
export function lineButtons(mod: Mod, pinLine?: (doc: Document, msg: Element) => Promise<boolean>) {
  const { ctx, m, panels, run, toast, protectedLogin } = mod;
  const { button, div } = panels;
  const { platform } = ctx.site;
  let pinTemplate: HTMLButtonElement | null = null;
  const template = buildTemplate();

  function buildTemplate(): HTMLElement | null {
    const d = ctx.doc;
    const buttons = m.buttons.filter((b) => supports(platform, b));
    if (!buttons.length && !m.slider) return null;
    const wrap = d.createElement('span');
    wrap.className = 'cyextv-mod';
    wrap.setAttribute(MOD, '');
    if (m.slider) {
      const grip = d.createElement('span');
      grip.className = 'cyextv-mod-grip';
      grip.tabIndex = 0;
      grip.setAttribute('role', 'slider');
      grip.setAttribute('aria-label', 'Mod slider: drag right to time out, all the way to ban');
      grip.setAttribute('aria-valuetext', 'Nothing');
      grip.title = 'Drag right: longer timeout, all the way bans. Esc cancels.';
      grip.append(svg(d, ICONS.grip));
      wrap.append(grip);
    }
    for (const b of buttons) {
      const btn = d.createElement('button');
      btn.type = 'button';
      btn.className = 'cyextv-mod-btn';
      btn.setAttribute(ACT, b);
      const label = b === 'timeout' ? `Time out ${formatDuration(m.timeouts[0] ?? 600)}` : BUTTON_LABEL[b];
      btn.setAttribute('aria-label', label);
      // The tooltip goes on the button's face, not the button: Kick's adapter finds the sender's
      // name as the line's first `button[title]`.
      const face = d.createElement('span');
      face.className = 'cyextv-mod-face';
      face.title = label;
      face.append(svg(d, ICONS[b]));
      btn.append(face);
      if (b === 'pin') {
        btn.setAttribute('data-cyextv-pin', '');
        btn.setAttribute('data-cyextv', '');
        pinTemplate = btn;
      } else wrap.append(btn);
    }
    return wrap.childElementCount ? wrap : null;
  }

  function decorate(msg: Element) {
    if (!mod.active() || (!template && !pinTemplate) || msg.querySelector(`[${MOD}], [data-cyextv-pin]`)) return;
    const login = ctx.site.login(msg);
    if (!login || !validLogin(platform, login)) return;
    // Pin is a message action. Even a moderator's own line can be pinned.
    if (pinTemplate && ctx.site.body(msg) && !ctx.site.replay?.(msg)) {
      msg.append(pinTemplate.cloneNode(true));
      msg.setAttribute('data-cyextv-pinnable', ''); // For the styles: cheaper than `:has()` on every row.
    }
    if (!template || protectedLogin(login, ctx.site.badges(msg))) return;
    const slot = ctx.site.timeSlot(msg);
    if (!slot) return;
    // Ahead of our own timestamp, when there is one.
    const before = slot.previousElementSibling?.classList.contains('cyextv-time') ? slot.previousElementSibling : slot;
    before.before(template.cloneNode(true));
    msg.setAttribute(MODDED, '');
    if (platform === 'kick' && before.parentElement !== msg) before.parentElement?.setAttribute(HEAD, '');
  }

  function lineAct(msg: Element, act: ModButton, anchor: HTMLElement) {
    const login = ctx.site.login(msg);
    if (!login) return;
    switch (act) {
      case 'delete': {
        const id = ctx.site.messageId(msg);
        if (!id) return toast('This message can’t be deleted from here yet. Try again in a moment.');
        run({ kind: 'delete', id });
        return;
      }
      case 'timeout':
        if (protectedLogin(login, ctx.site.badges(msg))) return;
        run({ kind: 'timeout', login, seconds: m.timeouts[0] ?? 600 });
        return;
      case 'ban':
        if (protectedLogin(login, ctx.site.badges(msg))) return;
        run({ kind: 'ban', login });
        return;
      case 'unban':
        run({ kind: 'unban', login });
        return;
      case 'warn':
        warnPrompt(login, anchor);
        return;
      case 'pin': {
        const direct = ctx.site.lineButton?.(msg, 'pin');
        if (direct && !pinLine) {
          direct.click();
          return;
        }
        const pin = pinLine ?? ((doc: Document, m: Element) => pinFromMenu(doc, m, undefined, platform !== 'twitch'));
        void pin(ctx.doc, msg).then((ok) => toast(ok ? `Pinned: ${login}’s message` : `${platform === 'kick' ? 'Kick' : 'Twitch'}’s pin isn’t reachable on this line. Use its own menu.`));
        return;
      }
    }
  }

  function warnPrompt(login: string, anchor: Element | null) {
    if (!supports(platform, 'warn')) return toast('Warnings aren’t possible here.');
    const card = div('');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', `Warn ${login}`);
    const title = div('cyextv-mp-title', `Warn ${login}`);
    const input = ctx.doc.createElement('input');
    input.type = 'text';
    input.maxLength = 200;
    input.placeholder = 'Reason';
    input.setAttribute('aria-label', 'Reason');
    const send = () => {
      const reason = input.value.trim();
      if (!reason) return void input.focus();
      run({ kind: 'warn', login, reason });
      panels.close();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        send();
      }
    });
    const row = div('cyextv-mp-row');
    row.append(button('Warn', send, 'cyextv-mp-primary'), button('Cancel', () => panels.close(true)));
    card.append(title, input, div('cyextv-mp-hint', 'They must accept it to chat again.'), row);
    panels.open(card, anchor);
    input.focus();
  }

  /** Runs the button that was clicked, if it was one. */
  function click(e: MouseEvent, t: Element | null) {
    const btn = t?.closest<HTMLElement>(`[${ACT}]`);
    const msg = btn?.closest(ctx.site.messageSelector);
    if (!btn || !msg) return;
    e.preventDefault();
    e.stopPropagation();
    lineAct(msg, btn.getAttribute(ACT) as ModButton, btn);
  }

  return { decorate, click };
}
