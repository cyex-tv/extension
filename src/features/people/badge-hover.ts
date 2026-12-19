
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
    const label = doc.createElement('strong');
    label.textContent = title || '';
    tip.append(label);
    if (details && details !== title) tip.append(doc.createTextNode(details));
    doc.body.append(tip);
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
