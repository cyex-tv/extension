// The mod slider: drag a line's handle to the right. The first 16 px do nothing (a click or a
// wobble never acts); the track after that is split evenly between the timeout lengths, shortest
// first, and the last tenth is a ban. Releasing sends it; Escape, or dragging back to the start,
// cancels. The handle also works from the keyboard: arrows step through the same choices, Enter
// sends, Escape cancels.

export const DEAD_ZONE = 16;
/** From this share of the track on, the slider bans. */
export const BAN_FROM = 0.9;

export type SliderPick = { kind: 'none' } | { kind: 'timeout'; seconds: number } | { kind: 'ban' };

/** What a drag of `dx` px along a line `width` px wide would do, with these timeout lengths (seconds). */
export function sliderPick(dx: number, width: number, timeouts: readonly number[]): SliderPick {
  const track = Math.max(1, width - DEAD_ZONE);
  if (!Number.isFinite(dx) || dx <= DEAD_ZONE) return { kind: 'none' };
  const share = Math.min(1, (dx - DEAD_ZONE) / track);
  const sorted = [...timeouts].sort((a, b) => a - b);
  if (share >= BAN_FROM || sorted.length === 0) return { kind: 'ban' };
  const i = Math.min(sorted.length - 1, Math.floor((share / BAN_FROM) * sorted.length));
  return { kind: 'timeout', seconds: sorted[i]! };
}

/** The keyboard's steps: nothing, each timeout (shortest first), ban. */
export function sliderSteps(timeouts: readonly number[]): SliderPick[] {
  return [{ kind: 'none' }, ...[...timeouts].sort((a, b) => a - b).map((seconds) => ({ kind: 'timeout' as const, seconds })), { kind: 'ban' }];
}

/** Where step `i` of `n` sits on a line `width` px wide (for drawing the fill), in px. */
export function stepOffset(i: number, n: number, width: number): number {
  if (i <= 0) return 0;
  const track = Math.max(1, width - DEAD_ZONE);
  if (i >= n - 1) return width;
  const timeouts = n - 2;
  // The middle of that timeout's slice.
  return DEAD_ZONE + ((i - 0.5) / timeouts) * BAN_FROM * track;
}
