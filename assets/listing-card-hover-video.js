/**
 * Plays the shared hover video inside whichever product cards are showing
 * their hover state.
 *
 * The markup has no <video> per card. The player lives once in the
 * #ListingCardHoverVideo template (snippets/listing-card-hover-video.liquid)
 * and is cloned into a card when it is hovered, focused or revealed on
 * scroll, then taken back out. At most MAX_PLAYERS exist at a time and they
 * are reused, so a page of 50 cards still means one download and a couple of
 * decoders rather than 50.
 */

const template = document.getElementById('ListingCardHoverVideo');
const CARD = '.listing-card[data-hover-video]';

/** Enough for a pointer hover plus the scroll reveals on screen at once. */
const MAX_PLAYERS = 3;

/** Matches the card's fade-out, so a video isn't pulled while still visible. */
const RELEASE_DELAY = 450;

/** @type {HTMLVideoElement[]} Players not in a card right now. */
const idle = [];
let created = 0;

/** @type {Map<Element, { video: HTMLVideoElement | null, reasons: Set<string>, timer: number }>} */
const active = new Map();

/** Visitors who asked for less motion or data keep the still frame. */
const allowed =
  template instanceof HTMLTemplateElement &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches &&
  !(/** @type {any} */ (navigator).connection?.saveData);

/** @returns {HTMLVideoElement | null} */
function takePlayer() {
  const spare = idle.pop();
  if (spare) return spare;
  if (created >= MAX_PLAYERS || !(template instanceof HTMLTemplateElement)) return null;

  const video = template.content.querySelector('video')?.cloneNode(true);
  if (!(video instanceof HTMLVideoElement)) return null;
  created += 1;
  return video;
}

/** @param {Element} card */
function release(card) {
  const state = active.get(card);
  if (!state) return;
  active.delete(card);

  if (state.video) {
    state.video.pause();
    state.video.remove();
    idle.push(state.video);
  }
}

/**
 * @param {Element} card
 * @param {string} reason - 'hover', 'focus' or 'reveal'
 * @param {boolean} on
 */
function setReason(card, reason, on) {
  let state = active.get(card);

  if (on) {
    // Cards removed by filtering or sorting give their players back.
    for (const other of active.keys()) {
      if (!other.isConnected) release(other);
    }

    if (!state) {
      state = { video: takePlayer(), reasons: new Set(), timer: 0 };
      active.set(card, state);

      if (state.video) {
        // After the still frame and under the product shot, which is
        // multiplied over whatever sits behind it.
        const still = card.querySelector('.listing-card__hover');
        still?.after(state.video);
        state.video.play().catch(() => {});
      }
    }

    clearTimeout(state.timer);
    state.reasons.add(reason);
    return;
  }

  if (!state) return;
  state.reasons.delete(reason);
  if (state.reasons.size > 0) return;

  clearTimeout(state.timer);
  state.timer = setTimeout(() => release(card), RELEASE_DELAY);
}

/**
 * @param {EventTarget | null} target
 * @returns {Element | null}
 */
function cardFrom(target) {
  return target instanceof Element ? target.closest(CARD) : null;
}

if (allowed) {
  document.addEventListener('listing-card:reveal', (event) => {
    const card = cardFrom(event.target);
    if (card && event instanceof CustomEvent) setReason(card, 'reveal', event.detail.revealed);
  });

  if (matchMedia('(hover: hover)').matches) {
    // mouseover/mouseout bubble, so one listener covers cards added later.
    document.addEventListener('mouseover', (event) => {
      const card = cardFrom(event.target);
      if (card && !(event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) {
        setReason(card, 'hover', true);
      }
    });

    document.addEventListener('mouseout', (event) => {
      const card = cardFrom(event.target);
      if (card && !(event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) {
        setReason(card, 'hover', false);
      }
    });

    document.addEventListener('focusin', (event) => {
      const card = cardFrom(event.target);
      if (card?.matches(':focus-visible')) setReason(card, 'focus', true);
    });

    document.addEventListener('focusout', (event) => {
      const card = cardFrom(event.target);
      if (card) setReason(card, 'focus', false);
    });
  }
}
