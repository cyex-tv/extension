// The settings block for favorites sync. The same box on the settings page, in the popup and in
// the menu over a site; only the extension's own pages can connect or disconnect, so the menu over
// a site shows the state and sends people to the settings page. Every state has the same size.
import { send as toBackground } from '../content/storage';
import { askForSync } from '../permissions';
import { WEBSITE } from '../public-links';
import { el } from '../ui/dom';
import type { Problem } from '../background/account';
import { SYNC_MESSAGE, SYNC_PAGE, type SyncAction, type SyncView, isView } from './sync-messages';

/** Where sign-ins are ended on the website. */
export const SESSIONS_PAGE = `${WEBSITE}/me/settings/account`;
/** How often the background is asked; while waiting for approval this also drives its polling. */
const ASK_WAITING_MS = 3000;
const ASK_MS = 5000;
/** Once after opening: by then a read of the account's list has usually arrived. */
const ASK_FIRST_MS = 1000;

const PROBLEM: Record<Problem, string> = {
  denied: 'The sign-in was turned down.',
  timed_out: 'The code ran out before it was approved.',
  offline: 'cyex.tv couldn’t be reached.',
  limited: 'Too many tries. Wait a moment.',
  failed: 'The sign-in didn’t work.',
  storage: 'This browser wouldn’t keep the sign-in.',
};
const SENT = 'Your favorites list is sent to your cyex.tv account.';

const number = (n: number) => n.toLocaleString('de-DE');

/** 24-hour time for today, else the date too. */
export function syncTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.getFullYear()}/${two(d.getMonth() + 1)}/${two(d.getDate())} ${time}`;
}

/** What was last heard, so a redraw of the menu shows it at once. */
let known: SyncView | null = null;
/** The last disconnect didn't reach cyex.tv. */
let leftOver = false;

export function resetSyncForTests(): void {
  known = null;
  leftOver = false;
}

export type SyncBlockEnv = {
  /** True on the extension's own pages. */
  own: boolean;
  openSettings(page: string): void;
};

type Button = { act: string; text: string; primary?: boolean; run: () => void };
type Box = { title: string; code?: string; lines: string[]; buttons: Button[]; link?: boolean };

export function syncBlock(env: SyncBlockEnv): HTMLElement {
  const node = el('div', { className: 'sync' });
  node.setAttribute('role', 'group');
  node.setAttribute('aria-label', 'Favorites sync');
  let drawn = '';
  /** Only the newest request's answer is shown. */
  let asked = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refused = false;

  async function request(action: SyncAction, choice?: 'theirs' | 'add'): Promise<void> {
    const mine = ++asked;
    clearTimeout(timer);
    const answer = await toBackground({ type: SYNC_MESSAGE, action, choice }).catch(() => null);
    if (mine !== asked) return;
    if (isView(answer)) {
      if (answer.signedOut !== undefined) leftOver = !answer.signedOut;
      if (answer.phase !== 'off') leftOver = false;
      known = answer;
      paint();
    }
    // A menu that was closed or drawn anew has its own block.
    if (node.isConnected) timer = setTimeout(() => void (node.isConnected && request('status')), action === 'refresh' ? ASK_FIRST_MS : known?.phase === 'connecting' ? ASK_WAITING_MS : ASK_MS);
  }

  function act(action: SyncAction, choice?: 'theirs' | 'add') {
    for (const b of node.querySelectorAll('button')) b.disabled = true;
    drawn = '';
    void request(action, choice);
  }

  function connect() {
    // First, with no await before it: the browser only asks straight from the click.
    void askForSync().then((ok) => {
      refused = !ok;
      if (ok) act('connect');
      else paint();
    });
  }

  function box(v: SyncView): Box {
    const settings = (text: string): Button => ({ act: 'settings', text, run: () => env.openSettings(SYNC_PAGE) });
    const disconnect: Button = { act: 'disconnect', text: 'Disconnect', run: () => act('disconnect') };
    const problem = refused ? 'Not allowed, so nothing changed.' : v.problem && PROBLEM[v.problem];
    const own = (buttons: Button[], elsewhere: string) => (env.own ? buttons : [settings(elsewhere)]);

    if (v.phase === 'connecting') {
      return {
        title: 'Approve on cyex.tv',
        code: env.own ? v.code : undefined,
        lines: [!env.own ? 'Waiting for approval.' : v.code ? 'Check that cyex.tv shows the same code.' : 'Getting a code.'],
        buttons: own([
          { act: 'again', text: 'Open again', primary: true, run: () => act('connect') },
          { act: 'cancel', text: 'Cancel', run: () => act('cancel') },
        ], 'Open settings'),
      };
    }
    if (v.phase === 'expired') {
      return {
        title: 'Signed out',
        lines: [...(problem ? [problem] : []), 'Nothing is lost. Changes are kept here and sent to your cyex.tv account once you connect again.'],
        buttons: own([{ act: 'connect', text: 'Connect again', primary: true, run: connect }, disconnect], 'Connect again in settings'),
      };
    }
    if (v.phase === 'other_account') {
      return {
        title: v.otherName ? `Connected as ${v.otherName}` : 'Connected',
        lines: ['This browser has favorites from another account.'],
        buttons: own([
          { act: 'theirs', text: `Use ${v.otherName ?? 'this account'}’s favorites`, primary: true, run: () => act('choose', 'theirs') },
          { act: 'add', text: 'Add the ones on this device', run: () => act('choose', 'add') },
          disconnect,
        ], 'Choose in settings'),
      };
    }
    if (v.phase === 'connected') {
      const meta = [`${number(v.count)} ${v.count === 1 ? 'favorite' : 'favorites'}`, v.lastSync ? `last sync ${syncTime(v.lastSync)}` : 'not synced yet'].join(' · ');
      let line = '';
      const buttons: Button[] = [disconnect];
      if (!v.consent) {
        line = 'Your browser no longer allows sending your favorites.';
        buttons.unshift({ act: 'connect', text: 'Allow', primary: true, run: connect });
      } else if (v.canRestore) {
        line = 'Many favorites were removed on another device.';
        buttons.unshift(
          { act: 'restore', text: 'Restore', primary: true, run: () => act('restore') },
          { act: 'dismiss', text: 'Dismiss', run: () => act('dismiss') },
        );
      } else if (v.full) line = `Your account is full at ${number(v.limit)} favorites. The rest stay here until you remove some.`;
      else if (v.waiting) line = 'Can’t reach cyex.tv. Changes are kept and sent later.';
      else if (v.pending) line = `${number(v.pending)} ${v.pending === 1 ? 'change' : 'changes'} waiting to be sent.`;
      else if (v.localOnly) line = `${number(v.localOnly)} only kept in this browser.`;
      return { title: v.name ? `Connected as ${v.name}` : 'Connected', lines: [meta, ...(line ? [line] : [])], buttons: own(buttons, 'Manage in settings') };
    }
    return {
      title: 'Sync favorites',
      lines: [...(problem ? [problem] : []), leftOver ? 'Disconnected in this browser, but cyex.tv may still list the session.' : `Keep the same favorites in every browser. ${SENT}`],
      buttons: own([{ act: 'connect', text: 'Connect', primary: true, run: connect }], 'Connect in settings'),
      link: leftOver,
    };
  }

  function paint() {
    if (!known) return;
    const b = box(known);
    const now = JSON.stringify(b);
    if (now === drawn) return;
    drawn = now;
    const focused = (node.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null;
    const held = focused && node.contains(focused) ? focused.dataset.act : undefined;
    const actions = el('div', { className: 'sync-actions' }, ...b.buttons.map((button) => {
      const e = el('button', { type: 'button', className: button.primary ? 'btn primary' : 'btn', title: button.text }, el('span', { className: 'clip' }, button.text));
      e.dataset.act = button.act;
      e.addEventListener('click', button.run);
      return e;
    }));
    if (b.link) actions.append(el('a', { className: 'btn', href: SESSIONS_PAGE, target: '_blank', rel: 'noreferrer' }, 'See sessions on cyex.tv'));
    const text = el('div', { className: 'sync-text' }, ...b.lines.map((line) => el('p', {}, line)));
    text.setAttribute('role', 'status');
    node.replaceChildren(
      el('div', { className: 'name clip', title: b.title }, b.title),
      ...(b.code ? [el('div', { className: 'sync-code' }, b.code)] : []),
      text,
      actions,
    );
    if (held !== undefined) (node.querySelector<HTMLElement>(`[data-act="${held}"]`) ?? node.querySelector<HTMLElement>('button'))?.focus();
  }

  paint();
  // A read of the account's list too, when the last one is old.
  void request('refresh');
  return node;
}
