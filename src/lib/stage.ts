/**
 * The stage is everything behind the UI: sky, scene and dimming layers. It has
 * to reach the physical edges of the screen, which iOS makes surprisingly hard.
 *
 * In a Safari tab the page only gets the area between the status bar and the
 * toolbar. Page content can show behind both, but only if it is laid out there:
 * anything `position: fixed` is cut off, and Safari paints solid bands instead.
 * So nothing is fixed: the stage is absolutely positioned, taller than the
 * viewport by a bleed at each end, and the page is held scrolled past the top one.
 *
 * Opened from the home screen there are no bars, but iOS launches the page a
 * status bar too short (100dvh and innerHeight both say so) until its content
 * is taller than that. 100lvh is the full screen from the start.
 */
export interface Bleed { top: number; bottom: number }

const STATUS_BAR_MAX = 80; // px, a little more than the tallest one
const STATUS_BAR_MIN = 20;

/** How far to draw past the visible page, given the screen and page heights. */
export function bleedFor(screenHeight: number, pageHeight: number): Bleed {
  const hidden = Math.max(0, screenHeight - pageHeight);
  return { top: Math.min(STATUS_BAR_MAX, hidden), bottom: Math.max(0, hidden - STATUS_BAR_MIN) };
}

/** True in a browser tab on iOS and iPadOS, the only place `standalone` exists and is false. */
const inIosTab = (): boolean =>
  navigator.standalone === false && navigator.maxTouchPoints > 0;

let bleed: Bleed = { top: 0, bottom: 0 };

function fit(): void {
  if (inIosTab()) {
    // iOS reports the screen as if held upright, whichever way it is turned
    const { width, height } = screen;
    const landscape = window.innerWidth > window.innerHeight;
    bleed = bleedFor(landscape ? Math.min(width, height) : Math.max(width, height), window.innerHeight);
  }
  const { style } = document.documentElement;
  if (navigator.standalone) style.setProperty('--page-h', '100lvh');
  style.setProperty('--bleed-top', `${bleed.top}px`);
  style.setProperty('--bleed-bottom', `${bleed.bottom}px`);
  pin();
}

/** iOS scrolls the page when the keyboard opens; the one field we have sits at
 *  the top, in view either way, so the page can always be put straight back. */
function pin(): void {
  if (Math.abs(window.scrollY - bleed.top) > 0.5) window.scrollTo(0, bleed.top);
}

/** Size the stage now, and keep it sized and in place. */
export function initStage(): void {
  history.scrollRestoration = 'manual';
  fit();
  window.addEventListener('resize', fit);
  window.addEventListener('pageshow', fit);
  window.addEventListener('scroll', pin, { passive: true });
}

export const stageBleed = (): Bleed => bleed;
