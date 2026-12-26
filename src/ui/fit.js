// Makes whatever is open fit the window, so that nothing needs a scroll bar: a little smaller first, then in two
// columns where there is room beside, then smaller still. What is too long even so scrolls, and fades at the edge.
const SLIGHT = 0.9;
const TWO_COLUMNS = 700; // px of window width
const ONE_COLUMN = new Set(['title', 'story', 'ending', 'themes']); // these stand beside the scene
const LOW = 520; // but on a phone held sideways a long ending needs all the width

export function createFit(sheet) {
  const least = matchMedia('(pointer: coarse)').matches ? 0.84 : 0.76; // fingers need bigger buttons than a mouse
  let zoom = 1;
  let queued = false;

  const over = () => sheet.scrollHeight > sheet.clientHeight + 1;
  const set = (z) => { zoom = z; sheet.style.zoom = z === 1 ? '' : z; };
  /** Smaller until it fits, but not below `floor`. */
  function shrink(floor) {
    for (let n = 0; n < 6 && over() && zoom > floor; n++) {
      set(Math.max(floor, Math.floor(Math.min(zoom - 0.01, zoom * sheet.clientHeight / sheet.scrollHeight) * 100) / 100));
    }
    return !over();
  }
  const mayWiden = () => innerWidth >= TWO_COLUMNS && !sheet.classList.contains('wide')
    && (!ONE_COLUMN.has(sheet.dataset.name) || (sheet.dataset.name === 'ending' && innerHeight <= LOW));
  const edge = () => sheet.classList.toggle('more', sheet.scrollTop + sheet.clientHeight < sheet.scrollHeight - 2);

  /** `fresh`: another screen or window size. Otherwise it only ever gets smaller, so that it does not jump about. */
  function fit(fresh) {
    if (!sheet.clientHeight) return;
    if (fresh) {
      sheet.classList.remove('wide');
      set(1);
    }
    if (over() && !shrink(SLIGHT) && mayWiden()) {
      set(1);
      sheet.classList.add('wide');
    }
    shrink(least);
    edge();
  }

  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fit(false); });
  }).observe(sheet, { childList: true, subtree: true, characterData: true });
  addEventListener('resize', () => fit(true));
  sheet.addEventListener('scroll', edge, { passive: true });
  sheet.addEventListener('toggle', edge, true); // what somebody unfolds may scroll: shrinking the page under them would be worse
  document.fonts?.ready.then(() => fit(true));
  return () => fit(true);
}
