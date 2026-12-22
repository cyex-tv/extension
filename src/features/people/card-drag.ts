/** The site still owns the card, its actions and initial position. Move only the
 * outer layer (Twitch's draggable layer, Kick's fixed `#user-identity`) with `translate`,
 * without feeding every pointer sample back through React. */
export function cardDrag(banner: HTMLElement, outer?: HTMLElement | null) {
  const layer = outer ?? banner.closest<HTMLElement>('.viewer-card-layer__draggable');
  const win = banner.ownerDocument.defaultView;
  if (!layer || !win || (!outer && layer.style.translate)) return () => {};
  // Kick's card may sit on a translate of its own (Tailwind's translate utilities): add to it.
  const oldTranslate = layer.style.translate;
  let base: [string, string] | null = null;
  const offset = () => {
    if (!outer) return x + 'px ' + y + 'px';
    if (!base) {
      const parts = (oldTranslate || win.getComputedStyle(layer).translate || '').trim().split(/\s+/).filter(p => p && p !== 'none');
      base = [parts[0] ?? '0px', parts[1] ?? '0px'];
    }
    return `calc(${base[0]} + ${x}px) calc(${base[1]} + ${y}px)`;
  };
  const oldTouch = banner.style.touchAction;
  banner.style.touchAction = 'none';
  let x = 0, y = 0;
  let finish: (() => void) | undefined;

  const down = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || finish ||
        (event.target as Element).closest('a,button,input,textarea,select,[role="button"],[contenteditable],.cyextv-tools,.tw-avatar,.cyextv-kc-avatar,.cyextv-pic-switch')) return;
    try { banner.setPointerCapture(event.pointerId); } catch { return; }
    event.preventDefault();
    event.stopPropagation();
    const rect = (outer ?? banner.closest('.viewer-card') ?? banner).getBoundingClientRect();
    const left = x - rect.left, top = y - rect.top;
    const right = left + Math.max(0, win.innerWidth - rect.width);
    const bottom = top + Math.max(0, win.innerHeight - rect.height);
    const startX = x - event.clientX, startY = y - event.clientY;
    const previousHint = layer.style.willChange;
    layer.style.willChange = 'translate';
    let frame = 0;
    const draw = () => {
      frame = 0;
      layer.style.translate = offset();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      x = Math.max(left, Math.min(right, startX + e.clientX));
      y = Math.max(top, Math.min(bottom, startY + e.clientY));
      if (!frame) frame = win.requestAnimationFrame(draw);
    };
    const end = (e?: PointerEvent) => {
      if (e && e.pointerId !== event.pointerId) return;
      banner.removeEventListener('pointermove', move);
      for (const type of endings) banner.removeEventListener(type, end);
      win.removeEventListener('blur', blur);
      if (banner.hasPointerCapture(event.pointerId)) banner.releasePointerCapture(event.pointerId);
      if (e?.type === 'pointerup') move(e);
      if (frame) { win.cancelAnimationFrame(frame); draw(); }
      layer.style.willChange = previousHint;
      finish = undefined;
    };
    const blur = () => end();
    const endings = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;
    finish = blur;
    banner.addEventListener('pointermove', move);
    for (const type of endings) banner.addEventListener(type, end);
    win.addEventListener('blur', blur);
  };
  banner.addEventListener('pointerdown', down, true);
  return () => {
    finish?.();
    banner.removeEventListener('pointerdown', down, true);
    banner.style.touchAction = oldTouch;
    layer.style.translate = outer ? oldTranslate : '';
  };
}
