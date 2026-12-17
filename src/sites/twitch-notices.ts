import type { NoticeKind } from './index';

// Shared by the page tagger and the isolated content script. Never infer a notice
// from the words in an ordinary chat message.
const milestone = '[class*="viewer-milestone" i], [class*="watch-streak" i], [data-test-selector*="viewer-milestone" i], [data-test-selector*="watch-streak" i], [data-a-target="watch-streak"]';
const announcement = '[data-test-selector*="announcement" i], [class*="announcement-line"]';
export const TWITCH_NOTICE = [
  '[data-test-selector="user-notice-line"]', '[data-a-target="user-notice-line"]', '.user-notice-line',
  '.chat-line__status', milestone, announcement,
].join(', ');

export function noticeFromMarkup(row: Element): NoticeKind | 'raid' | null {
  const has = (selector: string) => row.matches(selector) || !!row.querySelector(selector);
  if (has(milestone)) return 'streak';
  if (has(announcement)) return 'announcement';
  const text = (row.textContent ?? '').slice(0, 300);
  if (/^\s*announcement\b/i.test(text)) return 'announcement';
  if (/\bwatch(?:ing)?[\s-]+streak\b/i.test(text)) return 'streak';
  if (has('[data-test-selector*="raid-notice" i]') || /\bis raiding with\b/i.test(text)) return 'raid';
  if (has('[class*="subscription" i], [data-test-selector*="sub-notice" i], [class*="gift" i]') ||
      /\b(?:re)?subscribed\b|\bgift(?:ed|ing)?\b.*\bsubs?\b/i.test(text)) return 'sub';
  return null;
}
