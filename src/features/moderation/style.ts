// Looks for the mod tools, in cyex deck's dark style: 3px corners, hairlines, the accent only for
// state (a slider's fill, a selected preset), red only for a ban. Buttons inside chat lines take
// the site's text colour, so they read on Twitch's and Kick's light and dark themes alike.
import { MOD_FLAGS, type ModSettings } from '../../settings';

export const ACCENT = '#145aff';
export const DANGER = '#e5484d';
const BG = '#1e1f23';
const SURFACE = '#26272c';
const STRONG = '#43454d';
const TEXT = '#e8e8ea';
const MUTED = '#9fa1a9';
const FONT = `"IBM Plex Sans","Segoe UI",system-ui,sans-serif`;
const HAIR = 'color-mix(in srgb,currentColor 18%,transparent)';

/**
 * A Kick chat row. Kick places it itself (`position: absolute` with `translateY`), so it is never
 * given a position of ours; the pin goes in its top right corner, over Kick's own padding.
 */
const KICK_LINE = '#chatroom-messages [data-index]';
/**
 * Kick's own pin button in a row's hover actions (not captured yet: by its whole label or title).
 * Exact labels only, and never the name button (`data-prevent-expand`, its title is the login).
 */
export const KICK_PIN = ':is(button[aria-label="Pin message" i],button[aria-label="Pin" i],button[title="Pin message" i],button[title="Pin" i]):not([data-prevent-expand])';

export function modCss(m: ModSettings): string {
  const flags = MOD_FLAGS.map((f) => {
    const c = m.flagColors[f];
    return `[data-cyextv-modflag="${f}"]{box-shadow:inset 3px 0 0 ${c};background:color-mix(in srgb,${c} 12%,transparent)}[data-cyextv-modflag="${f}"] .cyextv-mod-flag{border-color:${c}}`;
  }).join('');
  return `
.cyextv-mod{display:inline-flex;align-items:center;gap:1px;margin-right:4px;vertical-align:middle;user-select:none}
.cyextv-mod-btn{all:unset;box-sizing:border-box;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;cursor:pointer;color:inherit;opacity:.55}
.cyextv-mod-btn:hover{opacity:1;background:${HAIR}}
.cyextv-mod-btn[data-cyextv-mod-act="ban"]:hover{color:${DANGER}}
@layer cyextv-anchor { :where([data-a-target="chat-line-message"]:has(> [data-cyextv-pin])) { position:relative } }
[data-a-target="chat-line-message"]:has(> [data-cyextv-pin]){padding-inline-end:26px}
[data-a-target="chat-line-message"] > button[data-cyextv-pin]{position:absolute;inset-block-start:0;inset-inline-end:2px;width:24px;height:24px}
@media (hover:hover){
  [data-a-target="chat-line-message"]:not(:hover,:focus-within) > button[data-cyextv-pin]{opacity:0;pointer-events:none}
}
[data-a-target="chat-line-message"]:has(> [data-cyextv-pin]) :is(button[data-a-target="chat-pin-button"],button[data-test-selector="chat-pin-button"],button[aria-label="Pin message" i]):not([data-cyextv]){display:none!important}
${KICK_LINE}:has(> [data-cyextv-pin]) > div:not(.cyextv-context){padding-inline-end:26px}
${KICK_LINE} > button[data-cyextv-pin]{position:absolute;inset-block-start:2px;inset-inline-end:8px;width:24px;height:24px;color:#fff}
@media (hover:hover){
  ${KICK_LINE}:not(:hover,:focus-within) > button[data-cyextv-pin]{opacity:0;pointer-events:none}
}
${KICK_LINE}:has(> [data-cyextv-pin]) :is(${KICK_PIN}):not([data-cyextv]){display:none!important}
.cyextv-mod-btn:active{opacity:.6;transition:none}
.cyextv-mod-face{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%}
.cyextv-mod-btn:focus-visible,.cyextv-mod-grip:focus-visible{outline:2px solid currentColor;outline-offset:-2px;opacity:1}
.cyextv-mod-btn svg,.cyextv-mod-grip svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.cyextv-mod-grip{all:unset;box-sizing:border-box;width:14px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;cursor:ew-resize;color:inherit;opacity:.4;touch-action:none}
.cyextv-mod-grip:hover{opacity:1;background:${HAIR}}
.cyextv-mod-grip svg{stroke-width:3}
[data-cyextv-sliding]{position:relative}
.cyextv-mod-slide{position:absolute;inset:0 auto 0 0;z-index:2;display:flex;align-items:center;justify-content:flex-end;padding:0 8px;box-sizing:border-box;min-width:0;max-width:100%;overflow:hidden;white-space:nowrap;border-radius:0 3px 3px 0;background:color-mix(in srgb,currentColor 22%,transparent);box-shadow:inset -2px 0 0 currentColor;font:600 12px/1 ${FONT};color:inherit;pointer-events:none}
.cyextv-mod-slide[data-pick="ban"]{background:color-mix(in srgb,${DANGER} 35%,transparent);box-shadow:inset -2px 0 0 ${DANGER}}
.cyextv-mod-slide[data-pick="none"]{background:${HAIR};box-shadow:none}
.cyextv-mod-note{margin-left:4px;font-size:.85em;color:color-mix(in srgb,currentColor 55%,transparent)}
.cyextv-mod-flag{display:inline-block;margin-right:4px;padding:0 4px;border:1px solid ${HAIR};border-radius:3px;font-size:.75em;line-height:1.5;vertical-align:middle;color:inherit}
[data-cyextv-carded]{background:color-mix(in srgb,currentColor 10%,transparent)}
${flags}

[data-cyextv-modbar]{display:grid;gap:6px;padding:8px 10px;border-top:1px solid ${HAIR};font-size:12px;text-align:left;color:inherit}
[data-cyextv-modbar] .cyextv-mb-label{font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.65}
[data-cyextv-modbar] .cyextv-mb-row{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
[data-cyextv-modbar] button,.cyextv-mp button{all:unset;box-sizing:border-box;height:24px;padding:0 8px;display:inline-flex;align-items:center;border:1px solid ${HAIR};border-radius:3px;cursor:pointer;font:600 12px/1 ${FONT};font-variant-numeric:tabular-nums;color:inherit;white-space:nowrap}
[data-cyextv-modbar] button:hover{background:${HAIR}}
[data-cyextv-modbar] button:active,.cyextv-mp button:active{opacity:.6;transition:none}
[data-cyextv-modbar] button:focus-visible,.cyextv-mp button:focus-visible,[data-cyextv-modbar] input:focus-visible{outline:2px solid currentColor;outline-offset:1px}
[data-cyextv-modbar] button[disabled]{opacity:.4;cursor:default}
[data-cyextv-modbar] button.cyextv-mb-danger:hover{color:${DANGER};border-color:${DANGER}}
[data-cyextv-modbar] input{flex:1;min-width:0;height:24px;box-sizing:border-box;padding:0 6px;border:1px solid ${HAIR};border-radius:3px;background:transparent;color:inherit;font:inherit}

.cyextv-mp{position:fixed;z-index:2147483000;box-sizing:border-box;max-width:min(360px,calc(100vw - 16px));padding:10px 12px;display:grid;gap:8px;background:${BG};color:${TEXT};border:1px solid ${STRONG};border-radius:3px;box-shadow:0 8px 24px rgba(0,0,0,.45);font:13px/1.45 ${FONT};animation:cyextv-mp-in .2s ease-out}
.cyextv-mp *{box-sizing:border-box}
.cyextv-mp-title{display:flex;align-items:center;gap:6px;font-weight:700;font-size:.8rem}
.cyextv-mp-chip{padding:0 6px;border:1px solid ${DANGER};border-radius:3px;color:${DANGER};font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.cyextv-mp-label{font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${MUTED}}
.cyextv-mp-hint{color:${MUTED};font-size:.78rem}
.cyextv-mp-row{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
.cyextv-mp button{border-color:${STRONG};background:${SURFACE};color:${TEXT}}
.cyextv-mp button:hover{background:${STRONG}}
.cyextv-mp button.cyextv-mp-primary{background:var(--color-text-base,#efeff1);border-color:var(--color-text-base,#efeff1);color:var(--color-background-base,#0e0e10)}
.cyextv-mp button.cyextv-mp-danger{background:${DANGER};border-color:${DANGER};color:#fff}
.cyextv-mp button[data-armed]{border-color:${DANGER};color:${DANGER}}
.cyextv-mp input{height:28px;padding:0 8px;background:${SURFACE};color:${TEXT};border:1px solid ${STRONG};border-radius:3px;font:inherit;outline:none;width:100%}
.cyextv-mp input:focus{border-color:currentColor}
.cyextv-mp-names{color:${MUTED};font-size:.78rem;overflow-wrap:anywhere}
.cyextv-mp-bar{height:4px;border-radius:999px;background:${SURFACE};overflow:hidden}
.cyextv-mp-bar>span{display:block;height:100%;background:currentColor;transition:width .12s ease-out}
.cyextv-mp-modes{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;align-items:center}
#cyextv-mod-toast{position:fixed;left:50%;bottom:24px;translate:-50% 0;z-index:2147483646;display:flex;gap:10px;align-items:center;padding:6px 10px;border:1px solid ${STRONG};border-radius:3px;background:${SURFACE};color:${TEXT};font:600 12px/1.4 ${FONT};box-shadow:0 8px 24px rgba(0,0,0,.45)}
#cyextv-mod-toast button{all:unset;cursor:pointer;color:${TEXT};text-decoration:underline;text-underline-offset:2px}
#cyextv-mod-toast button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.cyextv-modes-btn{all:unset;box-sizing:border-box;width:30px;height:30px;display:inline-flex;align-self:center;vertical-align:middle;align-items:center;justify-content:center;border-radius:3px;cursor:pointer;color:inherit;opacity:.8}
.cyextv-modes-btn:hover,.cyextv-modes-btn[aria-expanded="true"]{background:color-mix(in srgb,currentColor 14%,transparent);opacity:1}
.cyextv-modes-btn:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.cyextv-modes-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
@keyframes cyextv-mp-in{from{opacity:0;transform:translateY(4px) scale(.98)}}
@media (prefers-reduced-motion:reduce){.cyextv-mp{animation:none}.cyextv-mp-bar>span{transition:none}}
`;
}

/** Lucide-style 24-grid paths. */
export const ICONS = {
  delete: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5',
  timeout: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 7v5l3 2',
  ban: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM4.9 4.9l14.2 14.2',
  warn: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01',
  unban: 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3',
  pin: 'M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V17h14v-1.8a2 2 0 0 0-1.1-1.8l-1.8-.9a2 2 0 0 1-1.1-1.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
  grip: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
} as const;

export function svg(doc: Document, d: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const s = doc.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = doc.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}
