import { useEffect, useLayoutEffect, useRef, useState } from 'react'

// Pointer drag-to-reorder for a vertical list, with the same safeguards as the GOAT
// Calculator's RankPanel (see CLAUDE.md): one stable set of window listeners, a 4px
// threshold, one pointer at a time, drop slot from layout (offsetTop — the list must be
// `position: relative`), the dragged row kept mounted as a placeholder, edge auto-scroll,
// Escape/pointercancel restore, cleanup on unmount, keyboard moves and announcements.
//
//   const dnd = useDragReorder({ keys, onReorder, listRef, describe })
//   <ul ref={listRef}> … <li ref={dnd.rowRef(key)} className={dnd.draggingKey === key ? 'is-dragging' : ''}>
//     <button className="drag-handle" {...dnd.handleProps(key)} />
//
// `keys` is the current order; `onReorder(nextKeys)` must apply it. `describe(key)` names a row
// for announcements. The floating copy gets `ghostClass`; style it and the placeholder in CSS.

const DRAG_THRESHOLD = 4
const SCROLL_EDGE = 56
const SCROLL_MAX_SPEED = 14

export function useDragReorder({ keys, onReorder, listRef, describe = k => k, ghostClass = 'is-ghost' }) {
  const [draggingKey, setDraggingKey] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const rowEls = useRef(new Map())
  const flipRects = useRef(null)
  const focusKey = useRef(null)
  const keysRef = useRef(keys)
  const latest = useRef({ onReorder, describe, listRef, ghostClass })
  const session = useRef(null)

  keysRef.current = keys
  latest.current = { onReorder, describe, listRef, ghostClass }

  const orderSig = keys.join('\u0000')
  useLayoutEffect(() => {
    const prev = flipRects.current
    flipRects.current = null
    if (prev) {
      rowEls.current.forEach((el, key) => {
        const before = prev.get(key)
        if (!el || !before) return
        const now = el.getBoundingClientRect()
        const dx = before.left - now.left
        const dy = before.top - now.top
        if (!dx && !dy) return
        el.style.transition = 'none'
        el.style.transform = `translate(${dx}px, ${dy}px)`
        // eslint-disable-next-line no-unused-expressions
        el.offsetHeight // force reflow so the transform above applies before animating back
        requestAnimationFrame(() => {
          el.style.transition = 'transform .22s ease'
          el.style.transform = ''
        })
      })
    }
    if (focusKey.current) {
      rowEls.current.get(focusKey.current)?.querySelector('.drag-handle')?.focus()
      focusKey.current = null
    }
  }, [orderSig])

  function apply(next) {
    const rects = new Map()
    rowEls.current.forEach((el, key) => { if (el) rects.set(key, el.getBoundingClientRect()) })
    flipRects.current = rects
    keysRef.current = next
    latest.current.onReorder(next)
  }

  const [drag] = useState(() => {
    function onPointerDown(e, key) {
      if (session.current) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      const handle = e.currentTarget
      try { handle.setPointerCapture?.(e.pointerId) } catch { /* not supported */ }
      session.current = {
        key, handle, pointerId: e.pointerId,
        startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
        active: false, ghost: null, grab: { x: 0, y: 0 }, raf: null,
        original: keysRef.current,
      }
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('blur', onBlur)
    }

    function onPointerMove(e) {
      const s = session.current
      if (!s || e.pointerId !== s.pointerId) return
      s.x = e.clientX
      s.y = e.clientY
      if (!s.active) {
        if (Math.hypot(s.x - s.startX, s.y - s.startY) < DRAG_THRESHOLD) return
        activate(s)
      }
      if (s.ghost) {
        s.ghost.style.left = `${s.x - s.grab.x}px`
        s.ghost.style.top = `${s.y - s.grab.y}px`
      }
    }

    function activate(s) {
      const rowEl = rowEls.current.get(s.key)
      if (!rowEl) { end(false); return }
      const rect = rowEl.getBoundingClientRect()
      s.active = true
      s.grab = { x: s.startX - rect.left, y: s.startY - rect.top }
      const ghost = rowEl.cloneNode(true)
      ghost.classList.add(latest.current.ghostClass)
      ghost.setAttribute('aria-hidden', 'true')
      ghost.querySelectorAll('button, a, input').forEach(b => b.setAttribute('tabindex', '-1'))
      Object.assign(ghost.style, {
        position: 'fixed', top: `${s.y - s.grab.y}px`, left: `${s.x - s.grab.x}px`,
        width: `${rect.width}px`, height: `${rect.height}px`, margin: '0',
        transform: 'none', transition: 'none', animation: 'none',
        zIndex: '1000', pointerEvents: 'none', boxSizing: 'border-box',
      })
      document.body.appendChild(ghost)
      s.ghost = ghost
      document.body.classList.add('is-row-dragging')
      setDraggingKey(s.key)
      s.raf = requestAnimationFrame(tick)
    }

    function tick() {
      const s = session.current
      if (!s || !s.active) return
      const h = window.innerHeight
      let dy = 0
      if (s.y < SCROLL_EDGE) dy = -SCROLL_MAX_SPEED * (1 - s.y / SCROLL_EDGE)
      else if (s.y > h - SCROLL_EDGE) dy = SCROLL_MAX_SPEED * (1 - (h - s.y) / SCROLL_EDGE)
      if (dy) window.scrollBy(0, Math.round(dy))
      retarget(s)
      s.raf = requestAnimationFrame(tick)
    }

    function retarget(s) {
      const listEl = latest.current.listRef.current
      if (!listEl) return
      const y = s.y - listEl.getBoundingClientRect().top
      const current = keysRef.current
      let target = 0
      for (const k of current) {
        if (k === s.key) continue
        const el = rowEls.current.get(k)
        if (el && el.offsetTop + el.offsetHeight / 2 < y) target++
      }
      const from = current.indexOf(s.key)
      if (from === -1 || from === target) return
      const next = [...current]
      next.splice(from, 1)
      next.splice(target, 0, s.key)
      apply(next)
    }

    function onPointerUp(e) {
      const s = session.current
      if (!s || e.pointerId !== s.pointerId) return
      if (s.active) retarget(s)
      end(true)
    }

    function onPointerCancel(e) {
      const s = session.current
      if (!s || e.pointerId !== s.pointerId) return
      end(false)
    }

    function onKeyDown(e) {
      if (e.key !== 'Escape' || !session.current) return
      e.preventDefault()
      e.stopPropagation()
      end(false)
    }

    function onBlur() { end(true) }

    function end(keep) {
      const s = session.current
      if (!s) return
      session.current = null
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onBlur)
      if (s.raf) cancelAnimationFrame(s.raf)
      try { s.handle.releasePointerCapture?.(s.pointerId) } catch { /* already released */ }
      s.ghost?.remove()
      document.body.classList.remove('is-row-dragging')
      if (!s.active) return
      setDraggingKey(null)
      if (!keep && keysRef.current !== s.original) apply(s.original)
      const at = keysRef.current.indexOf(s.key) + 1
      if (at > 0) {
        setAnnouncement(`${latest.current.describe(s.key)} ${keep ? 'moved to' : 'returned to'} position ${at} of ${keysRef.current.length}.`)
      }
    }

    return { onPointerDown, end }
  })

  useEffect(() => () => drag.end(false), [drag])

  function onHandleKeyDown(e, key) {
    const current = keysRef.current
    const from = current.indexOf(key)
    const to =
      e.key === 'ArrowUp' ? from - 1
      : e.key === 'ArrowDown' ? from + 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? current.length - 1
      : null
    if (to === null) return
    e.preventDefault()
    if (from === -1 || to < 0 || to >= current.length || to === from) return
    const next = [...current]
    next.splice(from, 1)
    next.splice(to, 0, key)
    focusKey.current = key
    apply(next)
    setAnnouncement(`${latest.current.describe(key)} moved to position ${to + 1} of ${next.length}.`)
  }

  return {
    draggingKey,
    announcement,
    endDrag: drag.end,
    rowRef: key => el => {
      if (el) rowEls.current.set(key, el)
      else rowEls.current.delete(key)
    },
    handleProps: key => ({
      onPointerDown: e => drag.onPointerDown(e, key),
      onKeyDown: e => onHandleKeyDown(e, key),
    }),
  }
}
