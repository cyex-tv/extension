// @vitest-environment jsdom
import { expect, it } from 'vitest';
import html from '../src/popup/popup.html?raw';
import { DISCORD, X } from '../src/public-links';

// The toolbar pop-up is plain HTML, so its links are checked against the ones the menu uses.
it('links to our Discord and X from the toolbar pop-up, in a new tab and with a name', () => {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const links = [...page.querySelectorAll<HTMLAnchorElement>('.social a')];
  expect(links.map((a) => a.getAttribute('href'))).toEqual([DISCORD, X]);
  for (const a of links) {
    expect(a.target).toBe('_blank');
    expect(a.getAttribute('aria-label')).toMatch(/^cyex\.tv on /);
  }
});
