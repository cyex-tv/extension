// The settings menu over a Twitch or Kick page: a dialog in the middle of the window, in its own
// shadow root so the site's styles can't reach it. Built as its own script (menu.js) that the
// content script loads the first time the cyex.tv button is pressed, so the content script's
// start stays as it was. Escape, a click on the backdrop and × close it; focus stays inside
// while it is open and goes back to the button after.
import { ext } from '../ext';
import { channelKey } from '../popup/model';
import type { Theme } from '../settings';
import popupCss from '../popup/popup.css?raw';
import { resolveTheme } from '../ui/theme';
import { HAS_PERMISSION_MESSAGE, RELEASE_UNUSED_MESSAGE } from '../permissions';
import { OPEN_PAGE_MESSAGE } from './button';
import menuCss from './menu.css?raw';
import { Menu } from './view';
import { parseOthers } from './compat';

export const MENU_ID = 'cyextv-menu';

/**
 * The page styles, moved into the shadow root: the tokens sit on the `.cx` wrapper (`:host` could
 * be overridden by the site's own rules for the host element), and rem sizes become pixels, since
 * a rem there is the site's root size, not the browser's 16px.
 */
export function shadowCss(...sheets: string[]): string {
  const host = ':host { all: initial; position: fixed; inset: 0; z-index: 2147483000; }';
  const body = sheets
    .join('\n')
    .replace(/:root\[data-theme='light'\]/g, ".cx[data-theme='light']")
    .replace(/:root/g, '.cx')
    .replace(/(\d*\.?\d+)rem\b/g, (_, n: string) => `${Math.round(Number(n) * 16 * 100) / 100}px`);
  return `${host}\n${body}`;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([hidden]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export type OpenOptions = {
  usercard?: boolean | string;
  /** The button that opened it; focus goes back there on close. */
  opener?: HTMLElement | null;
  doc?: Document;
};

type Open = { host: HTMLElement; root: ShadowRoot; cx: HTMLElement; dialog: HTMLElement; menu: Menu; opener: HTMLElement | null };

let current: Open | null = null;
let built: Promise<Open> | null = null;
let theme: Theme = 'system';

function applyTheme(o: Pick<Open, 'cx'>, doc: Document) {
  const light = doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false;
  o.cx.dataset.theme = resolveTheme(theme, light);
}

/** Every focusable part of the dialog that is drawn (a collapsed rail's labels aren't). */
function focusables(root: ParentNode): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => !e.closest('[hidden]'));
  const drawn = all.filter((e) => e.getClientRects().length > 0);
  // No layout at all (a test document): every candidate counts.
  return drawn.length ? drawn : all;
}

async function build(doc: Document): Promise<Open> {
  const host = doc.createElement('div');
  host.id = MENU_ID;
  host.setAttribute('data-cyextv', '');
  const root = host.attachShadow({ mode: 'open' });
  const cx = doc.createElement('div');
  cx.className = 'cx';
  const backdrop = doc.createElement('div');
  backdrop.className = 'backdrop';
  const dialog = doc.createElement('div');
  dialog.className = 'dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'menu-title');
  dialog.tabIndex = -1;
  const style = doc.createElement('style');
  style.textContent = shadowCss(popupCss, menuCss);

  const menu = new Menu({
    doc,
    root,
    mode: 'dialog',
    storage: ext().storage,
    version: ext().runtime.getManifest().version,
    channel: () => channelKey(doc.location?.href),
    others: () => parseOthers(doc.documentElement.dataset.cyextvOthers),
    openPage: (page) => void ext().runtime.sendMessage({ type: OPEN_PAGE_MESSAGE, page }).catch(() => {}),
    hasPermission: (key, next, ask) =>
      ext()
        .runtime.sendMessage({ type: HAS_PERMISSION_MESSAGE, key, settings: next, ask })
        .then((r) => {
          const token = (r as { token?: unknown } | null)?.token;
          return typeof token === 'string' ? { token } : r === true;
        }, () => false),
    releaseUnused: () => void ext().runtime.sendMessage({ type: RELEASE_UNUSED_MESSAGE }).catch(() => {}),
    close: () => closeMenu(),
    onTheme: (t, corners) => {
      cx.dataset.corners = corners;
      theme = t;
      applyTheme({ cx }, doc);
    },
  });
  dialog.append(menu.element);
  backdrop.append(dialog);
  cx.append(backdrop, menu.toastElement);
  root.append(style, cx);

  // A click that starts and ends on the backdrop closes; a drag out of a text field doesn't.
  let downOnBackdrop = false;
  backdrop.addEventListener('pointerdown', (e) => (downOnBackdrop = e.target === backdrop));
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop && downOnBackdrop) closeMenu();
    downOnBackdrop = false;
  });
  // The wheel over the backdrop would scroll the page behind.
  backdrop.addEventListener('wheel', (e) => e.target === backdrop && e.preventDefault(), { passive: false });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) {
      e.preventDefault();
      closeMenu();
      return;
    }
    if (e.key !== 'Tab') return;
    const list = focusables(root);
    if (!list.length) return;
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const at = root.activeElement;
    if (e.shiftKey && (at === first || at === dialog || !at)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  });
  // Keys typed in the menu are the menu's: the site's own shortcuts never see them.
  for (const type of ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'] as const) host.addEventListener(type, (e) => e.stopPropagation());
  // Focus wandering out (a click on the page behind can't happen, but a script's focus can) comes back.
  doc.addEventListener('focusin', (e) => {
    if (current && e.target !== host) dialog.focus();
  });

  doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', () => applyTheme({ cx }, doc));
  ext().storage.onChanged.addListener((changes, area) => menu.storageChanged(changes, area));
  await menu.start();
  return { host, root, cx, dialog, menu, opener: null };
}

export function isOpen(): boolean {
  return current !== null;
}

/** Opens the menu (or brings focus back to it when it is open already). */
export async function openMenu(o: OpenOptions = {}): Promise<void> {
  const doc = o.doc ?? document;
  const setting = typeof o.usercard === 'string' ? o.usercard : 'card.ivr';
  if (current && o.usercard) return current.menu.focusUsercard(setting);
  if (current) return void current.menu.focusFirst();
  built ??= build(doc);
  let open: Open;
  try {
    open = await built;
  } catch (e) {
    built = null;
    throw e;
  }
  if (current) return;
  current = { ...open, opener: o.opener ?? (doc.activeElement as HTMLElement | null) };
  applyTheme(open, doc);
  (doc.body ?? doc.documentElement).append(open.host);
  // Opened again: the same view, redrawn with what is stored now (the channel may have changed).
  open.menu.render();
  if (o.usercard) open.menu.focusUsercard(setting);
  else open.menu.focusFirst();
}

export function closeMenu(): void {
  const o = current;
  if (!o) return;
  current = null;
  o.host.remove();
  const back = o.opener;
  if (back?.isConnected) back.focus();
}

/** For the tests: forget the built dialog. */
export function resetMenuForTests(): void {
  current?.host.remove();
  current = null;
  built = null;
}
