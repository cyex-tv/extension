// Pinning a chat line (Twitch and Kick, mods). Kick draws Pin in the line's own hover row: the
// line is hovered and that button pressed (the mod tools try `site.lineButton(line, 'pin')` first).
// Twitch has no chat command for it and we hold no token, so
// the pin button goes through Twitch's own line menu, as a mod would: the line is hovered (Twitch
// draws its line actions on hover), its "more options" button is pressed, and the menu's Pin item
// is clicked. Twitch decides whether you may. When any step isn't found, nothing is clicked.
// Selectors are best guesses until checked on the live site.

/** The line's own "more options" button, most stable first. */
export const MORE_BUTTONS = [
  'button[data-test-selector="chat-message-actions-more-button"]',
  'button[data-a-target="chat-more-options"]',
  'button[aria-label*="more options" i]',
  'button[aria-label*="more message options" i]',
];
/** A Pin button right in the line's hover row (Kick), found by its label; never Unpin. */
export const DIRECT_PIN = ['button[aria-label="Pin message" i]', 'button[aria-label="Pin" i]', 'button[title="Pin message" i]', 'button[title="Pin" i]'];
/** Menu items Twitch opens from it. */
const MENU_ITEMS = '[role="menuitem"], [role="menu"] button, [data-a-target*="pin" i], button';
const PIN = /^\s*pin(\s+message)?\s*$/i;

type Later = (fn: () => void, ms: number) => void;

function find(scope: ParentNode, selectors: readonly string[]): HTMLElement | null {
  for (const s of selectors) {
    // Never ours, and never a chatter's name button (Kick's title is the login, which can be "pin").
    for (const e of scope.querySelectorAll<HTMLElement>(s)) if (!e.closest('[data-cyextv]') && !e.hasAttribute('data-prevent-expand')) return e;
  }
  return null;
}

/**
 * Resolves true once the site's Pin was clicked; false when a step wasn't found. `direct`: the
 * site draws Pin straight in the line's hover row (Kick); Twitch goes through the line's menu.
 */
export function pinFromMenu(doc: Document, msg: Element, later: Later = (fn, ms) => void setTimeout(fn, ms), direct = false): Promise<boolean> {
  const Ev = doc.defaultView?.MouseEvent ?? MouseEvent;
  for (const type of ['mouseover', 'mouseenter', 'mousemove']) msg.dispatchEvent(new Ev(type, { bubbles: type !== 'mouseenter' }));
  return new Promise((resolve) => {
    later(() => {
      // Sites that draw Pin straight in the line's hover actions (Kick): that button, no menu.
      const button = direct ? find(msg, DIRECT_PIN) : null;
      if (button) {
        button.click();
        return resolve(true);
      }
      const more = find(msg, MORE_BUTTONS);
      if (!more) return resolve(false);
      more.click();
      later(() => {
        const item = [...doc.querySelectorAll<HTMLElement>(MENU_ITEMS)].find((e) => !e.closest('[data-cyextv]') && !msg.contains(e) && PIN.test(e.textContent ?? ''));
        if (!item) {
          // Close the menu we opened.
          doc.dispatchEvent(new (doc.defaultView?.KeyboardEvent ?? KeyboardEvent)('keydown', { key: 'Escape', bubbles: true }));
          return resolve(false);
        }
        item.click();
        resolve(true);
      }, 120);
    }, 60);
  });
}
