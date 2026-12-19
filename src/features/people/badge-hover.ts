import { beside } from '../cleanup/rich-tooltips';

const BUTTON = '.viewer-card button:has(img[src*="/badges/v1/"]), .cyextv-native-badges button';
const BADGE = BUTTON + ', .cyextv-cf-badges img';

export function badgeHover(doc: Document) {
  let tip: HTMLElement | null = null;
  let active: Element | null = null;
  const hide = () => {
    tip?.remove();
    tip = active = null;
  };
  const match = (e: Event) => e.target instanceof Element && e.target.closest('.viewer-card,.cyextv-native-badges') && e.target.closest(BADGE);
  const show = (e: Event) => {
    const button = match(e);
    if (!button || active === button) return;
    const img = button instanceof HTMLImageElement ? button : button.querySelector('img');
    if (!img) return;
    hide();
    img.dispatchEvent(new Event('cyextv-badge-info',{bubbles:true}));
    const title = img.dataset.cyextvBadgeName || img.alt || button.getAttribute('aria-label') || img.title;
    const details = img.dataset.cyextvBadgeInfo || button.getAttribute('aria-description') || img.title;
    if (!title && !details) return;
    active = button;
    tip = doc.createElement('div');
    tip.className = 'cyextv-badge-tip';
    tip.setAttribute('role','tooltip');
    const icon = doc.createElement('img');
    icon.src = img.currentSrc || img.src;
    icon.alt = '';
    const label = doc.createElement('strong');
    label.textContent = title || '';
    tip.append(icon,label);
    if (details && details !== title) tip.append(doc.createTextNode(details));
    doc.body.append(tip);
    beside(tip,img,'.viewer-card');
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
