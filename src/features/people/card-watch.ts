import type { FeatureContext } from '../types';

type Listener = (records: MutationRecord[], list: Element | null) => void;
const watches = new WeakMap<Document,{ stop: () => void; listeners: Set<Listener> }>();

const TWITCH_CARD = '.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"]';
const OLD_KICK_CARD = '[data-testid*="user-card"],[data-testid*="user-info"],[role="dialog"],[data-radix-popper-content-wrapper]';

/** Share one list lookup across the card sections. Only inspect changed subtrees. */
export function watchCard(c: FeatureContext, listener: Listener) {
  const {doc,site} = c;
  let watch = watches.get(doc);
  if (!watch) {
    const listeners = new Set<Listener>();
    const notify = (records: MutationRecord[], list: Element | null) => { for (const l of [...listeners]) l(records, list); };
    const stop = site.platform === 'kick' && site.userCardSelector
      ? watchBodyCard(doc, site.userCardSelector, records => notify(records, null))
      : watchPage(c, site.platform === 'twitch' ? TWITCH_CARD : site.userCardSelector ?? OLD_KICK_CARD, notify);
    watch = {stop,listeners};
    watches.set(doc, watch);
  }
  const w = watch;
  w.listeners.add(listener);
  return () => {
    w.listeners.delete(listener);
    if (!w.listeners.size) {
      w.stop();
      watches.delete(doc);
    }
  };
}

/** Twitch: the card sits deep in the page, so watch the page and pass on only card records. */
function watchPage(c: FeatureContext, selector: string, notify: Listener) {
  const {doc,site} = c;
  let list = site.chatList(doc);
  let card = doc.querySelector(selector);
  const hasCard = (nodes: NodeList) => {
    for (const el of nodes) if (el instanceof Element && (el.matches(selector) || el.querySelector(selector))) return true;
    return false;
  };
  const observer = new MutationObserver(records => {
    if (list && !list.isConnected) list = null;
    if (!list && records.some(r => r.target instanceof Element && r.target.closest('[data-test-selector="chat-scrollable-area__message-container"],#chatroom-messages'))) list = site.chatList(doc);
    const open = card?.isConnected;
    const relevant = records.filter(r => {
      if (list?.contains(r.target)) return open && r.target !== list && r.target instanceof Element && !!r.target.closest('[data-cyextv-uid]');
      return (r.target instanceof Element && r.target.closest(selector)) || hasCard(r.addedNodes) || hasCard(r.removedNodes);
    });
    if (!relevant.length) return;
    if (!open) card = doc.querySelector(selector);
    notify(relevant, list);
  });
  observer.observe(doc.body, {childList:true,subtree:true});
  return () => observer.disconnect();
}

/**
 * Kick: the card (`#user-identity`) is a direct child of `<body>`. Watch only `<body>`'s own
 * children for it coming and going, and the card's subtree while it is open, never the chat.
 * When it shows up deeper (a portal wrapper), the wrapper's subtree is watched instead.
 */
export function watchBodyCard(doc: Document, selector: string, notify: (records: MutationRecord[]) => void) {
  let root: Element | null = null;
  const inner = new MutationObserver(records => notify(records));
  const attach = () => {
    const card = doc.querySelector(selector);
    let top = card;
    while (top && top.parentElement && top.parentElement !== doc.body) top = top.parentElement;
    if (top === root) return;
    inner.disconnect();
    root = top && top.isConnected ? top : null;
    if (root) inner.observe(root, {childList:true,subtree:true});
  };
  const outer = new MutationObserver(records => {
    const touched = records.some(r => [...r.addedNodes, ...r.removedNodes].some(n =>
      n instanceof Element && (n === root || n.matches(selector) || !!n.querySelector(selector))));
    if (!touched) return;
    attach();
    notify(records);
  });
  outer.observe(doc.body, {childList:true});
  attach();
  return () => {
    outer.disconnect();
    inner.disconnect();
    root = null;
  };
}
