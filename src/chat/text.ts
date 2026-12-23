// Putting our elements in place of a message's words without taking a text node away from the
// site. Twitch and Kick draw chat with React, which keeps hold of the text nodes it made and
// breaks the whole chat when one is gone as it updates the line. So the site's node stays where
// it is, emptied, with ours right after it.

/** What stands in for a site's text node, in order. */
const partsOf = new WeakMap<Text, ChildNode[]>();
/** The site's text node each of our parts stands in for. */
const siteNode = new WeakMap<Node, Text>();

const isText = (n: Node | undefined): n is Text => n?.nodeType === 3;

/** Puts `parts` where `node` is: a text node in a message, or one of our own parts. */
export function swap(node: ChildNode, ...parts: (ChildNode | string)[]): void {
  const doc = node.ownerDocument!;
  const next = parts.filter((p) => p !== '').map((p) => (typeof p === 'string' ? doc.createTextNode(p) : p));
  const site = siteNode.get(node);
  if (site) {
    const all = partsOf.get(site)!;
    all.splice(all.indexOf(node), 1, ...next);
    node.replaceWith(...next);
    siteNode.delete(node);
    for (const p of next) siteNode.set(p, site);
  } else if (isText(node)) {
    node.after(...next);
    node.data = '';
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
  site.data = whole;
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
