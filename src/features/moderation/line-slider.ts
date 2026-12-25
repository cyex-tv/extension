// The mod slider on a chat line: dragging its handle, or stepping it with the keys. What a distance
// means is in slider.ts.
import { formatDuration } from './commands';
import type { Mod } from './mod';
import { type SliderPick, sliderPick, sliderSteps, stepOffset } from './slider';

const pickLabel = (p: SliderPick) => (p.kind === 'ban' ? 'Ban' : p.kind === 'timeout' ? `Time out ${formatDuration(p.seconds)}` : 'Cancel');

export function lineSlider(mod: Mod) {
  const { ctx, m, run, protectedLogin } = mod;
  let drag: { message: Element; login: string | null; grip: HTMLElement; x: number; width: number; pick: SliderPick; overlay: HTMLElement; id: number } | null = null;

  /** `from`: whose line it was when the slider was taken; a line that is someone else's by now is left alone. */
  function slidePick(p: SliderPick, msg: Element, from: string | null) {
    const login = ctx.site.login(msg);
    if (!login || login !== from || p.kind === 'none' || protectedLogin(login, ctx.site.badges(msg))) return;
    if (p.kind === 'ban') run({ kind: 'ban', login });
    else run({ kind: 'timeout', login, seconds: p.seconds });
  }

  function showSlide(msg: Element, x: number, p: SliderPick): HTMLElement {
    let overlay = msg.querySelector<HTMLElement>('.cyextv-mod-slide');
    if (!overlay) {
      msg.setAttribute('data-cyextv-sliding', '');
      overlay = ctx.doc.createElement('div');
      overlay.className = 'cyextv-mod-slide';
      overlay.setAttribute('aria-hidden', 'true');
      msg.append(overlay);
    }
    overlay.style.width = `${Math.max(0, Math.round(x))}px`;
    overlay.dataset.pick = p.kind;
    const label = overlay.firstElementChild ?? overlay.appendChild(ctx.doc.createElement('span'));
    label.textContent = pickLabel(p);
    return overlay;
  }

  function hideSlide(msg: Element) {
    msg.querySelector('.cyextv-mod-slide')?.remove();
    msg.removeAttribute('data-cyextv-sliding');
  }

  const onPointerDown = (e: PointerEvent) => {
    if (!mod.active() || e.button !== 0) return;
    const grip = e.target instanceof Element ? e.target.closest<HTMLElement>('.cyextv-mod-grip') : null;
    const msg = grip?.closest(ctx.site.messageSelector);
    if (!grip || !msg) return;
    e.preventDefault();
    const width = msg.getBoundingClientRect().width || 300;
    drag = { message: msg, login: ctx.site.login(msg), grip, x: e.clientX, width, pick: { kind: 'none' }, overlay: showSlide(msg, 0, { kind: 'none' }), id: e.pointerId };
    grip.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    drag.pick = sliderPick(dx, drag.width, m.timeouts);
    showSlide(drag.message, dx, drag.pick);
    drag.grip.setAttribute('aria-valuetext', pickLabel(drag.pick));
  };

  const endDrag = (send: boolean) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    hideSlide(d.message);
    d.grip.setAttribute('aria-valuetext', 'Nothing');
    if (send) slidePick(d.pick, d.message, d.login);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (drag && e.pointerId === drag.id) endDrag(true);
  };
  const onPointerCancel = () => endDrag(false);

  /** Keyboard use of a focused handle: arrows step, Enter sends, Escape cancels. */
  const keySteps = new WeakMap<Element, { step: number; login: string | null }>();
  function gripKey(e: KeyboardEvent, grip: HTMLElement) {
    const msg = grip.closest(ctx.site.messageSelector);
    if (!msg) return;
    const steps = sliderSteps(m.timeouts);
    const held = keySteps.get(grip);
    const login = held ? held.login : ctx.site.login(msg);
    let i = held?.step ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') i = Math.min(steps.length - 1, i + 1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') i = Math.max(0, i - 1);
    else if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = steps.length - 1;
    else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      keySteps.delete(grip);
      hideSlide(msg);
      grip.setAttribute('aria-valuetext', 'Nothing');
      slidePick(steps[i]!, msg, login);
      return;
    } else if (e.key === 'Escape') {
      keySteps.delete(grip);
      hideSlide(msg);
      grip.setAttribute('aria-valuetext', 'Nothing');
      e.stopPropagation();
      return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    keySteps.set(grip, { step: i, login });
    const pick = steps[i]!;
    grip.setAttribute('aria-valuetext', pickLabel(pick));
    if (i === 0) hideSlide(msg);
    else showSlide(msg, stepOffset(i, steps.length, msg.getBoundingClientRect().width || 300), pick);
  }

  /** Keys for a drag or a focused handle; true when it was one of ours. */
  function key(e: KeyboardEvent, t: Element | null): boolean {
    if (e.key === 'Escape' && drag) {
      e.stopPropagation();
      endDrag(false);
      return true;
    }
    const grip = t?.closest<HTMLElement>('.cyextv-mod-grip');
    if (!grip || !mod.active()) return false;
    gripKey(e, grip);
    return true;
  }

  const onFocusOut = (e: FocusEvent) => {
    const grip = e.target instanceof Element ? e.target.closest<HTMLElement>('.cyextv-mod-grip') : null;
    if (!grip || !keySteps.has(grip)) return;
    keySteps.delete(grip);
    const msg = grip.closest(ctx.site.messageSelector);
    if (msg) hideSlide(msg);
    grip.setAttribute('aria-valuetext', 'Nothing');
  };

  const { doc } = ctx;
  doc.addEventListener('pointerdown', onPointerDown);
  doc.addEventListener('pointermove', onPointerMove);
  doc.addEventListener('pointerup', onPointerUp);
  doc.addEventListener('pointercancel', onPointerCancel);
  doc.addEventListener('focusout', onFocusOut);

  return {
    key,
    /** Takes the fills off the lines. */
    clear() {
      doc.querySelectorAll('.cyextv-mod-slide').forEach((n) => n.remove());
      doc.querySelectorAll('[data-cyextv-sliding]').forEach((n) => n.removeAttribute('data-cyextv-sliding'));
    },
    stop() {
      drag = null;
      doc.removeEventListener('pointerdown', onPointerDown);
      doc.removeEventListener('pointermove', onPointerMove);
      doc.removeEventListener('pointerup', onPointerUp);
      doc.removeEventListener('pointercancel', onPointerCancel);
      doc.removeEventListener('focusout', onFocusOut);
    },
  };
}
