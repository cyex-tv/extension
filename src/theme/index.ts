// Loaded in <head> of every extension page, before the styles: sets the theme from the mirror so
// the first paint is already right.
import { applyTheme, CORNER_MIRROR, readMirror } from '../ui/theme';

applyTheme(document, readMirror(document));
try {
  if (localStorage.getItem(CORNER_MIRROR) === 'sharp') document.documentElement.dataset.corners = 'sharp';
} catch {
  // Storage may be unavailable until the extension page loads its settings.
}
