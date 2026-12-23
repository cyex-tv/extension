/**
 * The slim scroll bar of our cards and menus, the same on Twitch and Kick: a 4px grey thumb on
 * nothing, no arrows. `sel` is one selector (wrap a list in `:is()`). Chrome ignores the
 * `::-webkit-scrollbar` parts wherever `scrollbar-width` or `scrollbar-color` is set, and falls
 * back to its own bar with arrows, so those two are only for browsers without the parts.
 */
export const slimScroll = (sel: string): string => `
${sel}{scrollbar-width:thin;scrollbar-color:#8888 transparent}
@supports selector(::-webkit-scrollbar){
${sel}{scrollbar-width:auto;scrollbar-color:auto}
${sel}::-webkit-scrollbar{width:4px;height:4px}
${sel}::-webkit-scrollbar-track,${sel}::-webkit-scrollbar-corner{background:transparent}
${sel}::-webkit-scrollbar-thumb{background:#8888;border-radius:4px}
${sel}::-webkit-scrollbar-button{display:none}
}`;
