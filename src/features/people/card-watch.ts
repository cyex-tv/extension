import type { FeatureContext } from '../types';

type Listener = (records: MutationRecord[], list: Element | null) => void;
const watches = new WeakMap<Document,{ observer: MutationObserver; listeners: Set<Listener> }>();

/** Share one list lookup across the card sections. Only inspect changed subtrees. */
export function watchCard(c: FeatureContext, listener: Listener) {
  const {doc,site} = c;
  let watch = watches.get(doc);
  if (!watch) {
    const listeners = new Set<Listener>();
    const selector = site.platform === 'twitch'
      ? '.viewer-card,[data-a-target="viewer-card"],[data-test-selector="viewer-card"]'
      : '[data-testid*="user-card"],[data-testid*="user-info"],[role="dialog"],[data-radix-popper-content-wrapper]';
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
      for (const notify of listeners) notify(relevant, list);
    });
    observer.observe(doc.body, {childList:true,subtree:true});
    watch = {observer,listeners};
    watches.set(doc, watch);
  }
  watch.listeners.add(listener);
  return () => {
    watch.listeners.delete(listener);
    if (!watch.listeners.size) {
      watch.observer.disconnect();
      watches.delete(doc);
    }
  };
}
