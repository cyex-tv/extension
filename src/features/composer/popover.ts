// A small list over the page (quick replies, emote suggestions), in its own shadow root so the
// site's styles can't reach it. Colours are cyex app tokens for the extension's theme; 3px
// corners, hairline border, IBM Plex. Placed once when opened (one layout read), above the anchor
// when there is room, else below.
import type { Theme } from '../../settings';
import { resolveTheme } from '../../ui/theme';

export const POPOVER_CSS = `
:host{all:initial;position:fixed;z-index:2147483000}
:host{--surface:#1e1f23;--raised:#26272c;--hover:#2d2e34;--border:#34353c;--text:#e8e8ea;--dim:#9fa1a9;--accent:#145aff;--accent-text:#7ea4ff;--font:'IBM Plex Sans','Segoe UI Variable Text','Segoe UI',system-ui,sans-serif}
:host([data-theme='light']){--surface:#fff;--raised:#f6f6f7;--hover:#eeeef0;--border:#c4c6cc;--text:#1b1c20;--dim:#6b6d76;--accent:#145aff;--accent-text:#046a82}
*{box-sizing:border-box}
.pop{display:flex;flex-direction:column;min-width:220px;max-width:min(360px,calc(100vw - 16px));max-height:min(320px,calc(100vh - 16px));background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:3px;box-shadow:0 8px 24px rgba(0,0,0,.35);font:13px/1.4 var(--font);overflow:hidden}
.head{padding:8px 10px 6px;color:var(--dim);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;border-bottom:1px solid var(--border)}
.list{overflow-y:auto;padding:4px 0;margin:0;list-style:none}
.row{display:flex;align-items:center}
.item{all:unset;box-sizing:border-box;flex:1;min-width:0;display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 10px;cursor:pointer;overflow-wrap:anywhere}
.item:hover,.item[aria-selected='true']{background:var(--hover)}
.item:focus-visible{outline:none;background:var(--hover);box-shadow:inset 2px 0 var(--accent)}
.item img{height:24px;width:auto;max-width:48px;object-fit:contain;flex:none}
.item .glyph{width:24px;text-align:center;font-size:18px;flex:none}
.item .note{margin-left:auto;color:var(--dim);font-size:11px;flex:none}
.x{all:unset;box-sizing:border-box;width:28px;height:28px;display:grid;place-items:center;color:var(--dim);cursor:pointer;border-radius:3px;flex:none}
.x:hover{color:var(--text);background:var(--hover)}
.x:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.empty{padding:10px;color:var(--dim)}
.foot{display:flex;gap:6px;padding:6px;border-top:1px solid var(--border)}
.btn{all:unset;box-sizing:border-box;height:28px;padding:0 10px;border:1px solid var(--border);border-radius:3px;background:var(--raised);color:var(--text);cursor:pointer;font:inherit}
.btn:hover{background:var(--hover)}
.btn:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.btn[disabled]{opacity:.5;cursor:default}
`;

export type Popover = { host: HTMLElement; root: ShadowRoot; panel: HTMLElement; close(): void };

/** Opens an empty popover next to `anchor` (call `place` once it has its content). */
export function openPopover(doc: Document, id: string, theme: Theme, label: string): Popover {
  doc.getElementById(id)?.remove();
  const host = doc.createElement('div');
  host.id = id;
  host.setAttribute('data-cyextv', '');
  host.dataset.theme = resolveTheme(theme, doc.defaultView?.matchMedia?.('(prefers-color-scheme: light)').matches ?? false);
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = POPOVER_CSS;
  const panel = doc.createElement('div');
  panel.className = 'pop';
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
  p.host.style.top = `${Math.max(4, top)}px`;
}
