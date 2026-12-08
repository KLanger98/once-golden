/**
 * Shows the hover state on a few listing cards as they scroll past.
 *
 * Each grid is split into bands of two rows, and one card with a hover image
 * is picked at random in every band. While the page is being scrolled, a
 * picked card shows its hover state as it passes through the middle of the
 * viewport. It returns to normal when it leaves or when scrolling stops.
 * Picks are kept when more products load in (filters, infinite scroll) and
 * redrawn when the number of columns changes.
 */

const PICKED = 'data-scroll-reveal';
const REVEALED = 'is-revealed';
const ROWS_PER_BAND = 2;

/**
 * Sets a card's revealed state and announces it, so the shared hover video
 * (assets/listing-card-hover-video.js) can follow along.
 * @param {Element} card
 * @param {boolean} revealed
 */
function setRevealed(card, revealed) {
  if (card.classList.contains(REVEALED) === revealed) return;
  card.classList.toggle(REVEALED, revealed);
  card.dispatchEvent(new CustomEvent('listing-card:reveal', { bubbles: true, detail: { revealed } }));
}

/** Picked cards currently in the middle of the viewport. */
const inView = new Set();

/** Reveals only show while the page is moving: a card that sits mid-screen
    on page load, or once scrolling stops, is in its normal state. */
let isScrolling = false;
let stopTimer = 0;

/** How long after the last scroll event the page counts as stopped. */
const STOP_DELAY = 250;

/** Cards count as "in the middle" inside the central 40% of the viewport. */
const observer = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) inView.add(entry.target);
      else inView.delete(entry.target);
      setRevealed(entry.target, isScrolling && entry.isIntersecting);
    }
  },
  { rootMargin: '-30% 0px -30% 0px' }
);

// Captured on the document because the page scrolls inside .page-wrapper,
// not the window, and scroll events don't bubble.
document.addEventListener(
  'scroll',
  () => {
    if (!isScrolling) {
      isScrolling = true;
      inView.forEach((card) => setRevealed(card, true));
    }

    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      isScrolling = false;
      inView.forEach((card) => setRevealed(card, false));
    }, STOP_DELAY);
  },
  { capture: true, passive: true }
);

/** @type {WeakMap<Element, number>} Column count each grid was last set up with. */
const columnCounts = new WeakMap();

/** @param {Element} card */
function unpick(card) {
  observer.unobserve(card);
  inView.delete(card);
  card.removeAttribute(PICKED);
  setRevealed(card, false);
}

/** @param {HTMLElement} grid */
function setUpGrid(grid) {
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const items = [...grid.children];

  if (columnCounts.get(grid) !== columns) {
    grid.querySelectorAll(`[${PICKED}]`).forEach(unpick);
    columnCounts.set(grid, columns);
  }

  const bandSize = columns * ROWS_PER_BAND;

  for (let start = 0; start < items.length; start += bandSize) {
    const cards = items
      .slice(start, start + bandSize)
      .map((item) => item.querySelector('.listing-card--has-hover'))
      .filter((card) => card !== null);

    const picked = cards.filter((card) => card.hasAttribute(PICKED));
    // Appended products can shift a band's edges and leave it with two picks.
    picked.slice(1).forEach(unpick);
    if (picked.length > 0 || cards.length === 0) continue;

    const card = cards[Math.floor(Math.random() * cards.length)];
    card.setAttribute(PICKED, '');
    observer.observe(card);
  }
}

function setUp() {
  document.querySelectorAll('.listing-grid').forEach((grid) => {
    if (grid instanceof HTMLElement) setUpGrid(grid);
  });
}

let frame = 0;
function scheduleSetUp() {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(setUp);
}

setUp();
window.addEventListener('resize', scheduleSetUp);

// Filtering, sorting and infinite scroll replace or add cards without a page load.
new MutationObserver((mutations) => {
  const gridChanged = mutations.some(
    (mutation) =>
      mutation.target instanceof Element &&
      (mutation.target.matches('.listing-grid') || mutation.target.querySelector('.listing-grid') !== null)
  );
  if (gridChanged) scheduleSetUp();
}).observe(document.body, { childList: true, subtree: true });
