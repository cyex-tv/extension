// The chat mode menu by the message box: slow mode, followers-only and so on, ad breaks, clear chat,
// and switching the mod tools off (or back on) in this channel.
import { ext } from '../../ext';
import { COULD_NOT_SAVE, type Settings, merge, trySave } from '../../settings';
import { type ChatMode, MODE_LABEL, formatDuration, supports } from './commands';
import type { Mod } from './mod';
import { ICONS, svg } from './style';

const CLEAR_AGAIN = 'Click again to clear';

/** Reads the stored settings fresh, changes them and saves them (the content script restarts on the change). */
async function saveSynced(change: (s: Settings) => Settings): Promise<boolean> {
  try {
    const area = ext().storage.sync;
    const key = 'settings';
    const stored = merge((await area.get(key))[key]);
    return (await trySave(area, change(stored))).ok;
  } catch {
    return false;
  }
}

export function chatModes(mod: Mod, save = saveSynced) {
  const { ctx, m, panels, run, toast } = mod;
  const { button, div } = panels;
  const { platform } = ctx.site;
  let modesButton: HTMLButtonElement | null = null;

  /** Puts the button by the message box, where it isn't yet. */
  function place() {
    if (!m.modesMenu) return;
    // Beside our emote button, which finds the row's place itself (Kick's isn't the element after the box).
    const slot = ctx.doc.querySelector('button.cyextv-em-btn') ?? ctx.site.inputButtonSlot(ctx.doc);
    if (!slot?.parentNode) return;
    // The emote button owns the last position. Don't move both buttons every second.
    if (slot === modesButton || (modesButton?.isConnected && modesButton.parentNode === slot.parentNode)) return;
    if (!modesButton) {
      const b = ctx.doc.createElement('button');
      b.type = 'button';
      b.className = 'cyextv-modes-btn';
      b.title = 'Chat modes';
      b.setAttribute('aria-label', 'Chat modes');
      b.setAttribute('aria-haspopup', 'dialog');
      b.setAttribute('aria-expanded', 'false');
      b.setAttribute('data-cyextv', '');
      b.append(svg(ctx.doc, ICONS.shield));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (panels.current()?.dataset.kind === 'modes') panels.close();
        else openModes();
      });
      modesButton = b;
    }
    slot.parentNode.insertBefore(modesButton, slot);
  }

  function modeAction(mode: ChatMode, on: boolean, value?: number) {
    run({ kind: 'mode', mode, on, value }, `${MODE_LABEL[mode]} ${on ? (value !== undefined ? (mode === 'slow' ? formatDuration(value) : value === 0 ? 'any follower' : formatDuration(value * 60)) : 'on') : 'off'}`);
  }

  /** Mod tools off (or back on) in this channel, saved with the settings. */
  function setOffHere(off: boolean) {
    const login = mod.channel();
    if (!login) return;
    void save((s) => ({ ...s, modPlus: { ...s.modPlus, offIn: off ? [...new Set([...s.modPlus.offIn, login])] : s.modPlus.offIn.filter((c) => c !== login) } })).then((ok) => {
      toast(!ok ? COULD_NOT_SAVE : off ? `Mod tools off in ${login}` : `Mod tools on in ${login}`);
    });
    panels.close();
  }

  function openModes() {
    if (!modesButton) return;
    const card = div('');
    card.dataset.kind = 'modes';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Chat modes');
    if (mod.offHere()) {
      card.append(div('cyextv-mp-title', 'Mod tools are off here'), div('cyextv-mp-hint', 'Line buttons, the slider and the card’s mod bar stay hidden in this channel.'));
      const row = div('cyextv-mp-row');
      row.append(button('Turn them on here', () => setOffHere(false), 'cyextv-mp-primary'));
      card.append(row);
      modesButton.setAttribute('aria-expanded', 'true');
      const b0 = modesButton;
      panels.open(card, b0, () => b0.setAttribute('aria-expanded', 'false'));
      card.querySelector<HTMLButtonElement>('button')?.focus();
      return;
    }
    const grid = div('cyextv-mp-modes');
    const line = (mode: ChatMode, chips: HTMLButtonElement[]) => {
      if (!supports(platform, mode)) return;
      const row = div('cyextv-mp-row');
      row.append(...chips, button('Off', () => modeAction(mode, false), '', `${MODE_LABEL[mode]} off`));
      grid.append(div('cyextv-mp-label', MODE_LABEL[mode]), row);
    };
    line('slow', m.slowPresets.map((s) => button(formatDuration(s), () => modeAction('slow', true, s), '', `Slow mode, ${formatDuration(s)}`)));
    line(
      'followers',
      m.followerPresets.map((min) => button(min === 0 ? 'Any' : formatDuration(min * 60), () => modeAction('followers', true, min), '', min === 0 ? 'Followers-only, any follower' : `Followers-only, followed ${formatDuration(min * 60)}`)),
    );
    line('subscribers', [button('On', () => modeAction('subscribers', true), '', 'Subscribers-only on')]);
    line('emoteonly', [button('On', () => modeAction('emoteonly', true), '', 'Emote-only on')]);
    line('uniquechat', [button('On', () => modeAction('uniquechat', true), '', 'Unique chat on')]);
    // Ad breaks: the broadcaster only (Twitch's /commercial).
    const plus = ctx.settings.modPlus;
    if (plus.commercial && mod.role() === 'broadcaster' && supports(platform, 'commercial')) {
      const row = div('cyextv-mp-row');
      for (const secs of plus.adPresets)
        row.append(
          button(formatDuration(secs), () => {
            run({ kind: 'commercial', seconds: secs }, `Ad break ${formatDuration(secs)}`);
          }, '', `Run a ${formatDuration(secs)} ad break`),
        );
      grid.append(div('cyextv-mp-label', 'Ad break'), row);
    }
    const clear = button('Clear chat', () => {
      if (!clear.hasAttribute('data-armed')) {
        clear.setAttribute('data-armed', '');
        clear.textContent = CLEAR_AGAIN;
        return;
      }
      run({ kind: 'clear' }, 'Clear chat');
      panels.close();
    });
    clear.dataset.wide = CLEAR_AGAIN;
    const foot = div('cyextv-mp-row');
    foot.append(clear, button('Mod tools off here', () => setOffHere(true), '', 'Hide line buttons, the slider and the card’s mod bar in this channel'));
    card.append(div('cyextv-mp-title', 'Chat modes'), grid, foot, div('cyextv-mp-hint', 'Each one is sent as its chat command.'));
    modesButton.setAttribute('aria-expanded', 'true');
    const b = modesButton;
    panels.open(card, b, () => b.setAttribute('aria-expanded', 'false'));
    card.querySelector<HTMLButtonElement>('button')?.focus();
  }

  return { place, remove: () => modesButton?.remove(), owns: (n: Node) => !!modesButton?.contains(n) };
}
