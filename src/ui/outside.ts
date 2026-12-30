// Closing something on a press outside it. A `click` alone misses two of them: a chat line that is
// gone before the button is let go gives none, and a press in a frame (an overlay on the video)
// never reaches this page, which only loses focus to it.

/** Calls `close` on a press anywhere `keep` doesn't claim, or in a frame; returns what stops it. */
export function onPressOutside(doc: Document, keep: (target: Node) => boolean, close: () => void): () => void {
  const win = doc.defaultView;
  const onPress = (e: Event) => {
    if (!(e.target instanceof Node) || !keep(e.target)) close();
  };
  // The frame has the focus only after the window's `blur`. Another window or tab leaves it alone.
  const onBlur = () => setTimeout(() => {
    if (doc.activeElement?.tagName === 'IFRAME') close();
  });
  win?.addEventListener('pointerdown', onPress, true);
  win?.addEventListener('blur', onBlur);
  return () => {
    win?.removeEventListener('pointerdown', onPress, true);
    win?.removeEventListener('blur', onBlur);
  };
}
