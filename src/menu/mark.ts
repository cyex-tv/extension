// The cyex.tv mark as a hollow, one-colour logo: three outlined bars in `currentColor`, no glow.
// Used on the top-bar button and in the menu's header. `solid` fills the bars, for bars of filled icons (Kick).
const SVG = 'http://www.w3.org/2000/svg';

export function hollowMark(doc: Document, size = 20, solid = false): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '1 3 29 26');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', solid ? 'currentColor' : 'none');
  if (!solid) {
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
  }
  for (const [x, y, w] of [
    [3, 5, 15],
    [10, 13, 18],
    [3, 21, 15],
  ] as const) {
    const rect = doc.createElementNS(SVG, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(w));
    rect.setAttribute('height', '6');
    svg.append(rect);
  }
  return svg;
}
