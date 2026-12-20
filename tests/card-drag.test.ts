// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { cardDrag } from '../src/features/people/card-drag';

it('coalesces moves without remeasuring or taking over actions and preserves Twitch positioning', () => {
  document.body.innerHTML = '<div class="viewer-card-layer__draggable" style="transform:translateX(5px)"><header><button></button></header></div>';
  const banner = document.querySelector('header')!;
  const layer = banner.parentElement!;
  banner.setPointerCapture = vi.fn();
  banner.hasPointerCapture = () => false;
  const rect = vi.spyOn(banner, 'getBoundingClientRect');
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(4);
  const stop = cardDrag(banner);
  const fire = (type: string, clientX: number, target: Element = banner) =>
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 2, isPrimary: true }));
  fire('pointerdown', 0, banner.firstElementChild!);
  expect(banner.setPointerCapture).not.toHaveBeenCalled();
  fire('pointerdown', 10);
  expect(layer.style.willChange).toBe('translate');
  for (let i = 11; i <= 100; i++) fire('pointermove', i);
  expect(raf).toHaveBeenCalledTimes(1);
  expect(rect).toHaveBeenCalledTimes(1);
  raf.mock.calls[0]![0](0);
  expect(layer.style.translate).toBe('90px 0px');
  fire('pointerup', 105);
  expect(layer.style.willChange).toBe('');
  fire('pointermove', 115);
  expect(layer.style.translate).toBe('95px 0px');
  rect.mockReturnValue({ left: 95, top: 0, width: 340, height: 92 } as DOMRect);
  fire('pointerdown', 105);
  fire('pointermove', 85);
  fire('pointercancel', 0);
  expect(layer.style.willChange).toBe('');
  expect(layer.style.translate).toBe('75px 0px');
  stop();
  expect(layer.style.translate).toBe('');
  expect(layer.style.transform).toBe('translateX(5px)');
  vi.restoreAllMocks();
});
