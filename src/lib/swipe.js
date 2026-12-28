import { useRef } from 'react'

const FAR = 50 // pixels
const EDGE = 20 // the phone's own back gesture starts here

// The direction of a swipe: 1 for left (forwards), -1 for right (back), 0 for a tap or a scroll.
export function direction(from, to) {
  const x = to.x - from.x
  const y = to.y - from.y
  return Math.abs(x) >= FAR && Math.abs(x) > Math.abs(y) * 1.5 ? (x < 0 ? 1 : -1) : 0
}

// Handlers for an element that can be swiped sideways. Give it the class `touch-pan-y` too, so it still scrolls.
export function useSwipe(go) {
  const from = useRef(null)
  const at = (t) => ({ x: t.clientX, y: t.clientY })
  return {
    onTouchStart: (e) => {
      const p = at(e.touches[0])
      from.current = e.touches.length === 1 && p.x >= EDGE && p.x <= innerWidth - EDGE ? p : null
    },
    onTouchEnd: (e) => {
      const n = from.current ? direction(from.current, at(e.changedTouches[0])) : 0
      from.current = null
      if (n) go(n)
    },
    onTouchCancel: () => void (from.current = null),
  }
}
