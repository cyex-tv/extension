
const BUTTON = '.viewer-card button:has(img[src*="/badges/v1/"]), .cyextv-native-badges button';
/** On <html> while our tooltip shows: Twitch's own, with the same name in it, stays hidden (card-header.ts). */
const OURS = 'data-cyextv-badge-tip';
const BADGE = BUTTON + ', .cyextv-cf-badges img';

// Twitch sometimes returns the channel's localized subscriber title even in English.
export function subscriberTitle(raw: string, months?: string) {
  const local = /^(?:predplatite[ľl]|předplatitel|odběratel|abonnent|subscriber)\s+(?:na |for )?(\d+)\s*(rok(?:y|ov)?|let|years?|mesiac(?:e|ov)?|měsíc(?:e|ů)?|months?)$/iu.exec(raw.trim());
  if (local) {
    const unit = /^(?:rok|let|year)/i.test(local[2]!) ? 'year' : 'month';
    return 'Subscriber for ' + local[1] + ' ' + unit + (local[1] === '1' ? '' : 's');
  }
  if (months && /^\d{1,3}$/.test(months)) {
    const n = Number(months);
    if (!n) return 'Subscriber';
    return 'Subscriber for ' + n + (n === 1 ? ' month' : ' months');
  }
  return null;
}

export function badgeHover(doc: Document) {
  let tip: HTMLElement | null = null;
  let active: Element | null = null;
  const hide = () => {
    tip?.remove();
    doc.documentElement.removeAttribute(OURS);
    tip = active = null;
  };
  // Kick's own badges keep Kick's tooltips; ours on its card (`[data-cyextv-kc]`) get this one.
  const match = (e: Event) => e.target instanceof Element && e.target.closest('.viewer-card,.cyextv-native-badges,[data-cyextv-kc="card"]') && e.target.closest(BADGE);
  const show = (e: Event) => {
    const button = match(e);
    if (!button || active === button) return;
    const img = button instanceof HTMLImageElement ? button : button.querySelector('img');
    if (!img) return;
    hide();
    img.dispatchEvent(new Event('cyextv-badge-info',{bubbles:true}));
    const raw = img.dataset.cyextvBadgeName || img.alt || button.getAttribute('aria-label') || img.title;
    const english = /^en(?:-|$)/i.test(doc.documentElement.lang || 'en');
    const sub = english && (subscriberTitle(raw, img.dataset.cyextvSubMonths) || subscriberTitle(img.alt));
    const title = sub || raw;
    const details = sub ? '' : img.dataset.cyextvBadgeInfo || button.getAttribute('aria-description') || img.title;
    if (!title && !details) return;
    active = button;
    tip = doc.createElement('div');
    tip.className = 'cyextv-badge-tip';
    tip.setAttribute('role','tooltip');
    const label = doc.createElement('strong');
    label.textContent = title || '';
    tip.append(label);
    if (details && details !== title) tip.append(doc.createTextNode(details));
    doc.body.append(tip);
    doc.documentElement.setAttribute(OURS, '');
    const rect = img.getBoundingClientRect();
    const {width,height} = tip.getBoundingClientRect();
    const win = doc.defaultView!;
    const above = rect.top - 7, below = win.innerHeight - rect.bottom - 7;
    const down = below >= height || below >= above;
    tip.style.maxHeight = Math.max(0,(down ? below : above) - 4) + 'px';
    tip.style.left = Math.max(4,Math.min(win.innerWidth - width - 4,rect.left + rect.width / 2 - width / 2)) + 'px';
    tip.style.top = (down ? rect.bottom + 7 : Math.max(4,above - height)) + 'px';
  };
  const out = (e: Event) => {
    if (active && e.target instanceof Node && active.contains(e.target)) hide();
  };
  const block = (e: Event) => {
    if (!match(e)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const events = {mouseover:show,focusin:show,mouseout:out,focusout:out,click:block};
  for (const [type,fn] of Object.entries(events)) doc.addEventListener(type,fn,true);
  doc.addEventListener('scroll',hide,true);
  return () => {
    for (const [type,fn] of Object.entries(events)) doc.removeEventListener(type,fn,true);
    doc.removeEventListener('scroll',hide,true);
    hide();
  };
}
