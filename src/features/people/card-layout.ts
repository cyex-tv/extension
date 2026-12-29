import { inPart } from '../../sites/index';
import { kickParts } from './kick-card';

/** Where our sections go in a site's card: Kick's rounded panel inside `#user-identity`, the part of its phone sheet that scrolls, else the card. */
export function cardBody(card: Element): Element {
  if (card.matches('[data-vaul-drawer]')) return kickParts(card).grid?.parentElement ?? card;
  if (!card.matches('#user-identity')) return card;
  return card.querySelector('[data-cyextv-kc="panel"]') ??
    card.querySelector(':scope > div > div[class*="bg-surface-bg"]') ?? card.firstElementChild ?? card;
}

// Leave Twitch's tabs and their React-owned panels in place. Move only our own sections.
const sections = ['data-cyextv-cardfacts','data-cyextv-modbar','data-cyextv-usercard-notes'];
const native = '.viewer-card__tab,[role="tab"],button,a,[role="button"],[data-a-target*="mod-log"]';

export function nativeTabs(card: Element): HTMLElement[] {
  const known = card.querySelectorAll<HTMLElement>('.viewer-card__tabs-container > .viewer-card__tab,[role="tablist"] [role="tab"]');
  if (known.length >= 3) return [...known];
  const tabs = [...card.querySelectorAll<HTMLElement>(native)].filter(el =>
    !el.closest('[data-cyextv-usercard],[data-cyextv-cardfacts],[data-cyextv-modbar]') &&
    (el.matches('.viewer-card__tab,[role="tab"]') || /(?:messages|mod actions|mod comments)$/i.test(el.textContent?.trim() ?? '')));
  if (tabs.length >= 3) return tabs;
  // Some Twitch builds render text labels inside plain clickable divs.
  const labels = new Map<string, HTMLElement>();
  for (const node of card.querySelectorAll<HTMLElement>('div,span,p')) {
    if (node.childElementCount || inPart(card, node, '[data-cyextv-usercard],[data-cyextv-cardfacts],[role="tabpanel"]')) continue;
    const label = node.textContent?.trim().toLowerCase();
    if (label === 'messages' || label === 'mod actions' || label === 'mod comments') labels.set(label, node);
  }
  if (labels.size !== 3) return [];
  const items = ['messages', 'mod actions', 'mod comments'].map(key => labels.get(key)!);
  return items.map(item => {
    let el = item;
    while (el.parentElement && el.parentElement !== card && !items.some(other => other !== item && el.parentElement!.contains(other))) el = el.parentElement;
    return el;
  });
}

export function arrangeCard(card: Element) {
  const tabs = nativeTabs(card);
  const first = tabs[0];
  const logs = card.querySelector<HTMLElement>('[data-cyextv-usercard]');
  if (!first) {
    if (logs) logs.hidden = false;
    card.classList.remove('cyextv-native-tabs');
    card.removeAttribute('data-cyextv-native-open');
    return;
  }
  card.classList.add('cyextv-native-tabs');
  let anchor = first;
  while (anchor.parentElement && anchor.parentElement !== card &&
    !anchor.parentElement.querySelector('.viewer-card-header__banner,[data-a-target="usercard-whisper-button"]')) {
    anchor = anchor.parentElement;
  }
  // Keep fields together, without moving focused inputs on each render.
  for (const attr of [...sections].reverse()) {
    const el = card.querySelector<HTMLElement>('[' + attr + ']');
    if (!el || el.contains(anchor)) continue;
    if (anchor.previousElementSibling !== el) anchor.before(el);
    anchor = el;
  }
  if (logs) {
    const selected = tabs.find(t => t.matches('[aria-selected="true"],[aria-pressed="true"],[data-state="active"],.active') ||
      t.closest('[aria-selected="true"],.tw-tab--active'));
    const open = card.querySelector('[role="tabpanel"]:not([hidden]),.viewer-card-mod-logs__content');
    const hide = !!(selected || open || card.hasAttribute('data-cyextv-native-open'));
    if (logs.hidden && !hide) {
      logs.hidden = false;
      const list = logs.querySelector('.cyextv-uc-list');
      if (list) list.scrollTop = list.scrollHeight;
    } else if (hide) logs.hidden = true;
  }
}

/** Only a real Twitch tab click switches to the site's own history panel. */
export function cardTabClick(event: Event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const card = target.closest('.viewer-card,[data-a-target="viewer-card"]');
  if (!card) return;
  const index = nativeTabs(card).findIndex(t => t.contains(target));
  if (index < 0) return;
  if (card.getAttribute('data-cyextv-native-open') === String(index)) card.removeAttribute('data-cyextv-native-open');
  else card.setAttribute('data-cyextv-native-open', String(index));
  arrangeCard(card);
}
