/**
 * Scroll a timeline to a spot over about 300ms. Done by hand because the header
 * and body keep each other in step on every scroll event, which cancels the
 * browser's own smooth scrolling part way. Returns a function that stops it.
 */
export function glide(el: HTMLElement, to: number): () => void {
  const from = el.scrollLeft
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (from === to || reduce || typeof requestAnimationFrame !== 'function') {
    el.scrollLeft = to
    return () => {}
  }
  let t0 = -1
  let stopped = false
  const step = (now: number) => {
    if (stopped) return
    if (t0 < 0) t0 = now
    const t = Math.min(1, Math.max(0, (now - t0) / 300))
    el.scrollLeft = from + (to - from) * (1 - (1 - t) ** 3)
    if (t < 1) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
  return () => {
    stopped = true
  }
}
