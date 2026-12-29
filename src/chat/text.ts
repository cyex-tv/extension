// Putting our elements in place of a message's words without taking a text node away from the
// site. Twitch and Kick draw chat with React, which keeps hold of the text nodes it made and
// breaks the whole chat when one is gone as it updates the line. So the site's node stays where
// it is, emptied, with ours right after it.
import { textOf } from './render';

/** What stands in for a site's text node, in order. */
const partsOf = new WeakMap<Text, ChildNode[]>();
/** The site's text node each of our parts stands in for. */
const siteNode = new WeakMap<Node, Text>();

/** Text nodes we made: never the site's. */
const made = new WeakSet<Node>();
/** The last value we know of a site's text node: what we wrote, or the site's as we were told of it. */
const known = new WeakMap<Text, string>();
/** Emptied nodes we filled again in this tick (see `siteWrote`). */
const refilled = new WeakSet<Text>();

const isText = (n: Node | undefined): n is Text => n?.nodeType === 3;

/** Every write of ours into a text node. */
function write(node: Text, text: string): void {
  if (!node.data && text) {
    refilled.add(node);
    // After the page's observers have heard of it.
    node.data = text;
    queueMicrotask(() => refilled.delete(node));
  } else node.data = text;
  known.set(node, text);
}

/** Whether a change of a text node (it held `old`) was the site's: new words, or none. */
export function siteWrote(node: Text, old: string | null): boolean {
  if (made.has(node)) return false;
  // Emptied by us before, and now by the site: the value alone doesn't tell.
  const cleared = !node.data && !old && !refilled.has(node);
  if (node.data === known.get(node) && !cleared) return false;
  known.set(node, node.data);
  return true;
}

/** Whether the site made this text node. */
export const isSiteText = (n: Node): n is Text => isText(n) && !made.has(n);

/** Puts `parts` where `node` is: a text node in a message, or one of our own parts. */
export function swap(node: ChildNode, ...parts: (ChildNode | string)[]): void {
  const doc = node.ownerDocument!;
  const next = parts.filter((p) => p !== '').map((p) => {
    if (typeof p !== 'string') return p;
    const t = doc.createTextNode(p);
    made.add(t);
    return t;
  });
  const site = siteNode.get(node);
  if (site) {
    const all = partsOf.get(site)!;
    all.splice(all.indexOf(node), 1, ...next);
    node.replaceWith(...next);
    siteNode.delete(node);
    for (const p of next) siteNode.set(p, site);
  } else if (isText(node)) {
    node.after(...next);
    write(node, '');
    partsOf.set(node, next);
    for (const p of next) siteNode.set(p, node);
  } else node.replaceWith(...next);
}

/** Takes one of our elements back out, leaving `text`; once only text is left, the site's own node holds it again. */
export function unswap(el: ChildNode, text: string): void {
  const site = siteNode.get(el);
  swap(el, text);
  if (!site) return;
  const all = partsOf.get(site)!;
  for (let i = all.length - 1; i > 0; i--) {
    const [a, b] = [all[i - 1], all[i]];
    if (!isText(a) || !isText(b)) continue;
    a.data += b.data;
    b.remove();
    all.splice(i, 1);
  }
  if (!all.every(isText)) return;
  const whole = all.map((t) => (t as Text).data).join('');
  dropParts(site);
  write(site, whole);
}

/** The site changed or removed a text node: ours for its old words go. False when there were none. */
export function dropParts(node: Node): boolean {
  const all = isText(node) && partsOf.get(node);
  if (!all) return false;
  partsOf.delete(node as Text);
  for (const p of all) {
    siteNode.delete(p);
    p.remove();
  }
  return true;
}

/** The site moved a text node: ours go right after it again. False when there were none. */
export function followNode(node: Node): boolean {
  const all = isText(node) && partsOf.get(node);
  if (!all) return false;
  if (node.nextSibling !== all[0]) (node as Text).after(...all);
  return true;
}

/** What a site's text node said before we changed its words, and what it says since. */
const words = new WeakMap<Text, { from: string; to: string }>();
let rewrote = false;

/** The words a site's text node stands for, our parts included. */
const wordsOf = (site: Text) => partsOf.get(site)?.map((p) => textOf(p)).join('') ?? site.data;

/** Changes the words of a text node, remembering the site's own for `restoreWords`. */
export function rewrite(node: Text, text: string): void {
  const site = siteNode.get(node) ?? node;
  const before = wordsOf(site);
  const was = words.get(site);
  write(node, text);
  words.set(site, { from: was?.to === before ? was.from : before, to: wordsOf(site) });
  rewrote = true;
}

/** Puts the site's own words back under `root`, where it hasn't written new ones since. */
export function restoreWords(root: Node): void {
  if (!rewrote) return;
  const found: Text[] = [];
  const walker = root.ownerDocument!.createTreeWalker(root, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (words.has(n as Text)) found.push(n as Text);
  for (const node of found) {
    const { from, to } = words.get(node)!;
    words.delete(node);
    if (wordsOf(node) !== to) continue;
    dropParts(node);
    write(node, from);
  }
}
