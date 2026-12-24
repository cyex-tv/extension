// The chat Twitch draws over a clip (`/name/clip/…`, seen in December 2026). Its lines have no
// hook of their own, only the chatter's name in them has: a line is found from there. Shared by
// the page script and the site adapter.
const NAME = '[aria-hidden="true"] > div > span > span > .chat-author__display-name[data-a-user]';

/** The lines of a clip's chat in or at `root`. */
export const clipLines = (root: ParentNode): Element[] => [...root.querySelectorAll(NAME)].map((name) => name.closest('div')!);

export const isClipLine = (el: Element): boolean => el.parentElement?.getAttribute('aria-hidden') === 'true' && !!el.querySelector(NAME);
