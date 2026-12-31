// Looks for the mod tools, in cyex deck's style: the shared site colours and corners, hairlines, the accent only for
// state (a slider's fill, a selected preset), red only for a ban. Buttons inside chat lines take
// the site's text colour, so they read on Twitch's and Kick's light and dark themes alike. Sizes are
// px: Twitch's root font is 10px, Kick's 16px, so a rem is not the same text on both.
import { MOD_FLAGS, type ModButton, type ModSettings } from '../../settings';
import { slimScroll } from '../../ui/scrollbar';
import { askCss, filledCss, iconButtonCss } from '../../ui/site-tokens';

/** On a line that has our buttons at its start. */
export const MODDED = 'data-cyextv-modded';
export const DANGER = 'var(--cx-danger)';
const SURFACE = 'var(--cx-raised)';
const STRONG = 'var(--cx-border)';
const TEXT = 'var(--cx-text)';
const MUTED = 'var(--cx-dim)';
const FONT = `Inter,system-ui,sans-serif`;
const HAIR = 'color-mix(in srgb,currentColor 18%,transparent)';
/** A field's outline has to be seen (3:1), a hairline doesn't. */
const FIELD = 'color-mix(in srgb,currentColor 45%,transparent)';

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

/**
 * The site's own mod buttons in a line, by what they do. Twitch (its `ModerationIcons`) draws up to four in
 * a fixed order, labelled "Ban name", "Timeout name", "Warn name" and "Delete message" in English.
 */
const TWITCH_OWN: Partial<Record<ModButton, { label: string; place?: number }>> = {
  ban: { label: '^="Ban "', place: 1 },
  timeout: { label: '^="Timeout "', place: 2 },
  warn: { label: '^="Warn "', place: 3 },
  delete: { label: '="Delete message"', place: 4 },
  unban: { label: '^="Unban "' },
};
/** Kick's, by the whole label (not captured yet), and never the name button. */
const KICK_OWN: Partial<Record<ModButton, readonly string[]>> = { ban: ['Ban', 'Ban user'], timeout: ['Timeout', 'Time out', 'Timeout user'], unban: ['Unban', 'Unban user'] };

/** On lines with our buttons, the site's own button for the same action goes; the ones we don't show stay. */
function ownButtonsCss(buttons: readonly ModButton[]): string {
  const out: string[] = [];
  const line = `[data-a-target="chat-line-message"][${MODDED}]`;
  // Each button is alone in its tooltip's one or two wrappers.
  const inside = (nth: string) => [`${nth} > :only-child > button.mod-icon`, `${nth} > :only-child > :only-child > button.mod-icon`];
  for (const b of buttons) {
    const own = TWITCH_OWN[b];
    if (own) {
      out.push(`${line} button.mod-icon[aria-label${own.label}]`);
      // In other languages only the order tells. All four there: a line neither deleted nor banned, so the first is Ban.
      // Three: the message is deleted, and the first may be Unban, so it stays.
      const other = `html:not([lang|="en"]) ${line}`;
      if (own.place) out.push(...inside(`${other} :nth-child(${own.place}):nth-last-child(${5 - own.place})`));
      if (own.place === 2 || own.place === 3) out.push(...inside(`${other} :nth-child(${own.place}):nth-last-child(${4 - own.place})`));
    }
    for (const label of KICK_OWN[b] ?? []) out.push(`${KICK_LINE}[${MODDED}] button:is([aria-label="${label}" i],[title="${label}" i]):not([data-prevent-expand],.cyextv-mod-btn)`);
  }
  return out.length ? `${out.join(',\n')}{display:none!important}` : '';
}

export function modCss(m: ModSettings): string {
  const flags = MOD_FLAGS.map((f) => {
    const c = m.flagColors[f];
    return `[data-cyextv-modflag="${f}"]{background:color-mix(in srgb,${c} 12%,transparent)}[data-cyextv-modflag="${f}"] .cyextv-mod-flag{border-color:${c}}`;
  }).join('');
  return `
.cyextv-mod{display:inline-flex;align-items:center;gap:0;margin-inline-start:-4px;vertical-align:middle;user-select:none}
.cyextv-mod-btn{all:unset;box-sizing:border-box;width:24px;height:24px;margin-block:-3px;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--cx-r-c);cursor:pointer;color:inherit;opacity:.55}
.cyextv-mod-btn:hover{opacity:1;background:${HAIR}}
.cyextv-mod-btn[data-cyextv-mod-act="ban"]:hover{color:${DANGER}}
@layer cyextv-anchor { :where([data-a-target="chat-line-message"][data-cyextv-pinnable]) { position:relative } }
[data-a-target="chat-line-message"][data-cyextv-pinnable]{padding-inline-end:30px}
/* Twitch's hover box ends short of that padding; it goes on under the pin, as far from the edge as at the start. */
[data-a-target="chat-line-message"][data-cyextv-pinnable] .chat-line__message-highlight{inset-inline-end:-24px!important}
/* A message inside a notice is inline there: blank space under it, and no corner for the buttons. */
[data-cyextv-notice] [data-a-target="chat-line-message"][data-cyextv-pinnable]{display:block}
[data-a-target="chat-line-message"] > button[data-cyextv-pin]{position:absolute;inset-block-start:min(calc(50% - 12px),3px);inset-inline-end:6px}
@media (hover:hover){
  [data-a-target="chat-line-message"]:not(:hover,:focus-within) > button[data-cyextv-pin]{opacity:0;pointer-events:none}
}
[data-a-target="chat-line-message"][data-cyextv-pinnable] :is(button[data-a-target="chat-pin-button"],button[data-test-selector="chat-pin-button"],button[aria-label="Pin message" i]):not([data-cyextv]){display:none!important}
/* Twitch's own pin with the bubble round it; hidden, not gone, as its "unable to pin" note is placed by it. */
[data-a-target="chat-line-message"][data-cyextv-pinnable] .chat-line__pin-icon{visibility:hidden!important}
/* Inside the box Kick colours on hover, so the pin is in it too. */
${KICK_LINE}[data-cyextv-pinnable] > div:not(.cyextv-context) > div{padding-inline-end:26px}
${KICK_LINE} > button[data-cyextv-pin]{position:absolute;inset-block-start:min(calc(50% - 12px),2px);inset-inline-end:8px;color:#fff}
@media (hover:hover){
  ${KICK_LINE}:not(:hover,:focus-within) > button[data-cyextv-pin]{opacity:0;pointer-events:none}
}
${KICK_LINE}[data-cyextv-pinnable] :is(${KICK_PIN}):not([data-cyextv]){display:none!important}
/* The reply button's look (src/features/actions/reply.ts): the two stand side by side. */
.cyextv-mod-btn[data-cyextv-pin]{margin:0;border-radius:var(--cx-r-i);opacity:.8}
.cyextv-mod-btn[data-cyextv-pin]:hover{opacity:1;background:color-mix(in srgb,currentColor 14%,transparent)}
${ownButtonsCss(m.buttons)}
.cyextv-mod-btn:active{opacity:.6;transition:none}
.cyextv-mod-face{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%}
.cyextv-mod-btn:focus-visible,.cyextv-mod-grip:focus-visible{outline:2px solid currentColor;outline-offset:-2px;opacity:1}
.cyextv-mod-btn svg,.cyextv-mod-grip svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.cyextv-mod-grip{all:unset;box-sizing:border-box;width:24px;height:24px;margin-block:-3px;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--cx-r-c);cursor:ew-resize;color:inherit;opacity:.55;touch-action:none}
.cyextv-mod-grip:hover{opacity:1;background:${HAIR}}
.cyextv-mod-grip svg{stroke-width:3}
/* Kick's rows are placed (absolutely) already. */
[data-cyextv-sliding]:not([data-index]){position:relative}
.cyextv-mod-slide{position:absolute;inset:0 auto 0 0;z-index:2;box-sizing:border-box;max-width:100%;border-radius:0 var(--cx-r-c) var(--cx-r-c) 0;background:color-mix(in srgb,currentColor 22%,transparent);pointer-events:none}
/* The words sit on their own chip: over the message alone neither could be read. One width for every length. */
.cyextv-mod-slide>span{position:absolute;top:2px;left:max(4px,calc(100% - 112px));box-sizing:border-box;width:108px;height:24px;border:1px solid ${STRONG};border-radius:var(--cx-r-c);background:var(--cx-surface);color:${TEXT};font:600 12px/22px ${FONT};text-align:center;white-space:nowrap}
.cyextv-mod-slide[data-pick="ban"]>span{background:var(--cx-danger-fill);border-color:var(--cx-danger-fill);color:#fff}
.cyextv-mod-slide[data-pick="ban"]{background:color-mix(in srgb,${DANGER} 35%,transparent)}
.cyextv-mod-slide[data-pick="none"]{background:${HAIR}}
.cyextv-mod-note{margin-inline-start:4px;font-size:.85em;color:color-mix(in srgb,currentColor 65%,transparent)}
.cyextv-mod-flag{display:inline-block;margin-inline-end:4px;padding:0 4px;border:1px solid ${HAIR};border-radius:var(--cx-r-c);font-size:.75em;line-height:1.5;vertical-align:middle;color:inherit}
/* Kick keeps time, badges and name in one unbreakable flex row; with our buttons in it the name was
   cut to a letter. Inline, the line wraps between them, as Twitch's does. */
[data-cyextv-modhead]{display:inline!important}
[data-cyextv-carded]{background:color-mix(in srgb,currentColor 10%,transparent)}
${flags}

[data-cyextv-modbar]{display:grid;gap:6px;padding:8px 10px;border-top:1px solid ${HAIR};font-size:12px;text-align:left;color:inherit}
[data-cyextv-modbar] .cyextv-mb-label{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.65}
[data-cyextv-modbar] .cyextv-mb-who{min-width:0;font-weight:600;overflow-wrap:anywhere}
[data-cyextv-modbar] .cyextv-mb-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
[data-cyextv-modbar] button,.cyextv-mp button{all:unset;box-sizing:border-box;height:28px;padding:0 8px;display:inline-flex;align-items:center;border:1px solid ${HAIR};border-radius:var(--cx-r-c);cursor:pointer;font:600 13px/1 ${FONT};font-variant-numeric:tabular-nums;color:inherit;white-space:nowrap}
[data-cyextv-modbar] button:hover{background:${HAIR}}
[data-cyextv-modbar] button:active{opacity:.6;transition:none}
[data-cyextv-modbar] :is(button,input):focus-visible,.cyextv-mp input:focus-visible{outline:2px solid currentColor;outline-offset:2px}
[data-cyextv-modbar] button[disabled]{opacity:.4;cursor:default}
[data-cyextv-modbar] button.cyextv-mb-danger:hover{color:${DANGER};border-color:${DANGER}}
[data-cyextv-modbar] input{flex:1;min-width:0;height:28px;box-sizing:border-box;padding:0 6px;border:1px solid ${FIELD};border-radius:var(--cx-r-c);background:transparent;color:inherit;font:13px/1.45 ${FONT}}
${askCss('.cyextv-mp', '.cyextv-mp-primary', TEXT, 'var(--cx-surface)')}${filledCss('.cyextv-mp button.cyextv-mp-danger', 'var(--cx-danger-fill)', '#fff')}
.cyextv-mp{max-width:min(360px,calc(100vw - 16px));display:grid;overflow:auto;overscroll-behavior:contain;animation:cyextv-mp-in .2s ease-out}
.cyextv-mp *{box-sizing:border-box}
.cyextv-mp-title{display:flex;align-items:center;gap:6px;font-weight:700;font-size:13px}
.cyextv-mp-chip{padding:0 6px;border:1px solid ${DANGER};border-radius:var(--cx-r-c);color:var(--cx-danger);font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase}
.cyextv-mp-label{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:${MUTED}}
.cyextv-mp-hint{color:${MUTED};font-size:12px}
.cyextv-mp-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.cyextv-mp button[data-armed]{border-color:${DANGER};color:var(--cx-danger)}
.cyextv-mp input{height:28px;padding:0 8px;background:${SURFACE};color:${TEXT};border:1px solid var(--cx-field);border-radius:var(--cx-r-c);font:inherit;width:100%}
.cyextv-mp-names{color:${MUTED};font-size:12px}
[data-cyextv-modbar] input::placeholder,.cyextv-mp input::placeholder{color:inherit;opacity:.7}
/* Both labels take the room from the start, so asking again never moves the button beside it. */
.cyextv-mp button[data-wide]{flex-direction:column;justify-content:center}
.cyextv-mp button[data-wide]::after{content:attr(data-wide);height:0;overflow:hidden;visibility:hidden}
.cyextv-mp[data-kind="progress"]{width:240px;font-variant-numeric:tabular-nums}
/* Room for two lines from the start: a count that grows, or a failure, never moves the bar and Stop. */
.cyextv-mp-sent{display:grid;align-content:end;min-height:2.9em}
${slimScroll('.cyextv-mp')}
.cyextv-mp-bar{height:4px;border-radius:999px;background:${SURFACE};overflow:hidden}
.cyextv-mp-bar>span{display:block;height:100%;background:currentColor;transition:width .12s ease-out}
.cyextv-mp-modes{display:grid;grid-template-columns:auto 1fr;gap:6px 10px;align-items:center}
/* Closer, so that the followers lengths stay on two lines. */
.cyextv-mp-modes button{padding:0 8px}
@media (max-width:300px){.cyextv-mp-modes{grid-template-columns:1fr}.cyextv-mp-modes>.cyextv-mp-row{margin-bottom:4px}}
${iconButtonCss('.cyextv-modes-btn')}
@keyframes cyextv-mp-in{from{opacity:0;transform:translateY(4px) scale(.98)}}
@media (prefers-reduced-motion:reduce){.cyextv-mp{animation:none}.cyextv-mp-bar>span{transition:none}}
@media (forced-colors:active){.cyextv-mp-bar{border:1px solid;height:8px}.cyextv-mp-bar>span{background:Highlight;forced-color-adjust:none}.cyextv-mod-slide{background:none;border:2px solid Highlight}}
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
