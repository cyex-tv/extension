// The one short note we show over Twitch and Kick: a stack at the bottom of the page, a new note above
// the one that is there (which stays where it is). A chat popout has its message box down there, so
// there, and in any narrow window, the stack is at the top. Each has its own id, and a new text replaces the old one.
const STACK_ID = 'cyextv-toasts';
const STYLE_ID = 'cyextv-toast-style';

export const TOAST_CSS = `
#${STACK_ID}{position:fixed;left:50%;bottom:24px;translate:-50% 0;z-index:2147483646;display:flex;flex-direction:column-reverse;align-items:center;gap:8px;width:max-content;max-width:calc(100vw - 16px);pointer-events:none}
#${STACK_ID}[data-top]{top:8px;bottom:auto;flex-direction:column}
@media (max-width:600px){#${STACK_ID}{top:8px;bottom:auto;flex-direction:column}}
.cyextv-toast{box-sizing:border-box;display:flex;gap:10px;align-items:center;min-height:38px;max-width:100%;padding:6px 10px;border:1px solid var(--cx-border);border-radius:var(--cx-r-s);background:var(--cx-surface);color:var(--cx-text);box-shadow:var(--cx-lift);font:600 12px/1.4 Inter,system-ui,sans-serif;overflow-wrap:anywhere;animation:cyextv-toast-in .2s ease-out}
@keyframes cyextv-toast-in{from{opacity:0;transform:translateY(4px)}}
@media (prefers-reduced-motion:reduce){.cyextv-toast{animation:none}}
.cyextv-toast button{all:unset;box-sizing:border-box;flex:none;min-height:24px;padding:0 4px;border-radius:var(--cx-r-c);cursor:pointer;text-decoration:underline;text-underline-offset:2px;pointer-events:auto}
.cyextv-toast button:hover{background:var(--cx-over)}
.cyextv-toast button:active{opacity:.6}
.cyextv-toast button:focus-visible{outline:2px solid currentColor}
`;

/** Pages that are nothing but chat: /popout/<name>/chat, /embed/<name>/chat and Kick's /<name>/chatroom. */
const CHAT_PAGE = /^\/(?:popout|embed)\/|\/chatroom\/?$/;

const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

export type ToastOptions = { ms: number; role?: 'status' | 'alert'; action?: { label: string; run: () => void } };

export function closeToast(doc: Document, id: string): void {
  const toast = doc.getElementById(id);
  if (!toast) return;
  clearTimeout(timers.get(toast));
  toast.remove();
  const stack = doc.getElementById(STACK_ID);
  if (stack && !stack.childElementCount) stack.remove();
}

export function siteToast(doc: Document, id: string, text: string, { ms, role = 'status', action }: ToastOptions): void {
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = TOAST_CSS;
    (doc.head ?? doc.documentElement).append(style);
  }
  let stack = doc.getElementById(STACK_ID);
  if (!stack) {
    stack = doc.createElement('div');
    stack.id = STACK_ID;
    stack.setAttribute('data-cyextv', '');
    stack.toggleAttribute('data-top', CHAT_PAGE.test(doc.location?.pathname ?? ''));
    (doc.body ?? doc.documentElement).append(stack);
  }
  let toast = doc.getElementById(id);
  if (!toast) {
    toast = doc.createElement('div');
    toast.id = id;
    toast.className = 'cyextv-toast';
    toast.setAttribute('data-cyextv', '');
    toast.setAttribute('role', role);
    stack.append(toast);
  }
  const words = doc.createElement('span');
  words.textContent = text;
  toast.replaceChildren(words);
  if (action) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      // Closed first: what it does may answer in the same toast.
      closeToast(doc, id);
      action.run();
    });
    toast.append(button);
  }
  clearTimeout(timers.get(toast));
  timers.set(toast, setTimeout(() => closeToast(doc, id), ms));
}
