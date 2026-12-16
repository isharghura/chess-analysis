/**
 * Bring `el` into view inside its nearest scrolling ancestor only.
 * `scrollIntoView` also scrolls the page, which on a phone yanks the board off screen
 * every time the move list follows the current move.
 */
export function scrollWithin(el: HTMLElement | null, block: 'nearest' | 'end' = 'nearest') {
  if (!el) return
  let box = el.parentElement
  while (box && box !== document.body) {
    const { overflowY } = getComputedStyle(box)
    if ((overflowY === 'auto' || overflowY === 'scroll') && box.scrollHeight > box.clientHeight) break
    box = box.parentElement
  }
  if (!box || box === document.body) return
  const e = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  if (block === 'end') box.scrollTop += e.bottom - b.bottom
  else if (e.top < b.top) box.scrollTop -= b.top - e.top
  else if (e.bottom > b.bottom) box.scrollTop += e.bottom - b.bottom
}

/** Centre `el` horizontally inside its nearest horizontally scrolling ancestor, without touching the page. */
export function centerWithinX(el: HTMLElement | null) {
  if (!el) return
  let box = el.parentElement
  while (box && box !== document.body) {
    const { overflowX } = getComputedStyle(box)
    if ((overflowX === 'auto' || overflowX === 'scroll') && box.scrollWidth > box.clientWidth) break
    box = box.parentElement
  }
  if (!box || box === document.body) return
  const e = el.getBoundingClientRect()
  const b = box.getBoundingClientRect()
  box.scrollLeft += e.left + e.width / 2 - (b.left + b.width / 2)
}
