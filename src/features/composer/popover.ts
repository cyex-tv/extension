// A small list over the page (quick replies, emote suggestions), in its own shadow root so the
// site's styles can't reach it. Colours and corners come from the shared
// site properties (ui/site-tokens.ts); hairline border, Inter. Placed once when opened (one layout read), above the anchor
// when there is room, else below.
import type { Theme } from '../../settings';
import { slimScroll } from '../../ui/scrollbar';
import { siteLook } from '../../ui/site-tokens';

export const POPOVER_CSS = `
:host{all:initial;position:fixed;z-index:2147483000}
:host{--surface:var(--cx-surface);--raised:var(--cx-raised);--hover:var(--cx-over);--border:var(--cx-border);--text:var(--cx-text);--dim:var(--cx-dim);--accent:var(--cx-text);--font:Inter,system-ui,sans-serif}
*{box-sizing:border-box}
.pop{display:flex;flex-direction:column;min-width:220px;max-width:min(360px,calc(100vw - 16px));max-height:min(320px,calc(100vh - 16px));background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:var(--cx-r-s);box-shadow:var(--cx-lift);font:13px/1.4 var(--font);overflow:hidden}
.pop:focus{outline:none}
.head{padding:8px 10px 6px;color:var(--dim);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid var(--border)}
.list{overflow-y:auto;padding:4px;margin:0;list-style:none}${slimScroll('.list')}
.row{display:flex;align-items:center}
.item{all:unset;box-sizing:border-box;flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 8px;border-radius:var(--cx-r-c);cursor:pointer;overflow-wrap:anywhere}
.item:hover{background:var(--hover)}
.item[aria-selected='true']{background:var(--cx-pick)}
@media (forced-colors:active){.item[aria-selected='true']{forced-color-adjust:none;background:Highlight;color:HighlightText}}
.item:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;background:var(--hover)}
.item:active,.x:active,.btn:not([disabled]):active{opacity:.6}
/* One width for every picture, as wide as a wide emote: the names line up, before the pictures load too. */
.item .pic{width:48px;height:24px;display:grid;place-items:center;flex:none}
.item .pic img{height:24px;width:auto;max-width:48px;object-fit:contain}
.item .glyph{font-size:18px}
.item .note{margin-left:auto;color:var(--dim);font-size:11px;flex:none}
.x{all:unset;box-sizing:border-box;width:28px;height:28px;display:grid;place-items:center;color:var(--dim);cursor:pointer;border-radius:var(--cx-r-c);flex:none}
.x svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
.x:hover{color:var(--text);background:var(--hover)}
.x:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.empty{padding:10px;color:var(--dim)}
.foot{display:flex;gap:6px;padding:6px;border-top:1px solid var(--border)}
.btn{all:unset;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--border);border-radius:var(--cx-r-c);background:var(--raised);color:var(--text);cursor:pointer;font:600 13px/1 var(--font)}
.btn:not([disabled]):hover{background:var(--hover)}
.btn:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn[disabled]{opacity:.4;cursor:default}
`;

export type Popover = { host: HTMLElement; root: ShadowRoot; panel: HTMLElement; close(): void };

/** Opens an empty popover next to `anchor` (call `place` once it has its content). */
export function openPopover(doc: Document, id: string, theme: Theme, label: string): Popover {
  doc.getElementById(id)?.remove();
  const host = doc.createElement('div');
  host.id = id;
  host.setAttribute('data-cyextv', '');
  siteLook(doc, theme);
  const root = host.attachShadow({ mode: 'closed' });
  const style = doc.createElement('style');
  style.textContent = POPOVER_CSS;
  const panel = doc.createElement('div');
  panel.className = 'pop';
  panel.tabIndex = -1;
  panel.setAttribute('aria-label', label);
  root.append(style, panel);
  (doc.body ?? doc.documentElement).append(host);
  return { host, root, panel, close: () => host.remove() };
}

/** Puts the popover above `anchor` (below when there's no room), inside the window. */
export function place(p: Popover, anchor: Element): void {
  const view = p.host.ownerDocument.defaultView;
  const r = anchor.getBoundingClientRect();
  const w = p.panel.offsetWidth || 260;
  const h = p.panel.offsetHeight || 200;
  const vw = view?.innerWidth ?? 1000;
  const vh = view?.innerHeight ?? 800;
  const above = r.top - h - 6;
  const top = above >= 4 ? above : Math.min(vh - h - 4, r.bottom + 6);
  p.host.style.left = `${Math.max(4, Math.min(r.left, vw - w - 4))}px`;
  // Above, it is held by its lower edge: what is added or removed moves its top, never what is pointed at.
  p.host.style.top = above >= 4 ? 'auto' : `${Math.max(4, top)}px`;
  p.host.style.bottom = above >= 4 ? `${vh - r.top + 6}px` : 'auto';
}
