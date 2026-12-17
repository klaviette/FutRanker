import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import RankRow from './RankRow'

const CONFEDERATION_OPTIONS = ['CONMEBOL', 'UEFA', 'CAF', 'AFC', 'CONCACAF', 'OFC']

// Pointer has to travel this far before a press on the handle becomes a drag,
// so a plain click (or a shaky tap) never starts one.
const DRAG_THRESHOLD = 4
// Auto-scroll the page while dragging within this many px of the viewport edge.
const SCROLL_EDGE = 56
const SCROLL_MAX_SPEED = 14

export default function RankPanel({
  ranked,
  selectedConfederations,
  onToggleConfederation,
  positionOptions = [],
  selectedPositions = [],
  onTogglePosition,
}) {
  const [order, setOrder] = useState(ranked)
  const [draggingKey, setDraggingKey] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const filterRef = useRef(null)
  const listRef = useRef(null)
  const rowEls = useRef(new Map())
  const flipRects = useRef(null)
  const orderRef = useRef(order)
  const focusKey = useRef(null)
  // The one in-progress press/drag, or null. Everything the window listeners
  // need lives here so they never read stale render state.
  const session = useRef(null)

  orderRef.current = order

  // FLIP: whenever the order changes because of a reorder, animate rows from
  // their previous screen position to their new one instead of snapping.
  useLayoutEffect(() => {
    const prevRects = flipRects.current
    flipRects.current = null
    if (prevRects) {
      rowEls.current.forEach((el, key) => {
        const prev = prevRects.get(key)
        if (!el || !prev) return
        const next = el.getBoundingClientRect()
        const dx = prev.left - next.left
        const dy = prev.top - next.top
        if (!dx && !dy) return
        el.style.transition = 'none'
        el.style.transform = `translate(${dx}px, ${dy}px)`
        // eslint-disable-next-line no-unused-expressions
        el.offsetHeight // force reflow so the transform above actually applies first
        requestAnimationFrame(() => {
          el.style.transition = 'transform .22s ease'
          el.style.transform = ''
        })
      })
    }
    // Keyboard reordering: keep focus on the handle of the row that moved.
    if (focusKey.current) {
      rowEls.current.get(focusKey.current)?.querySelector('.drag-handle')?.focus()
      focusKey.current = null
    }
  }, [order])

  // Reorder with a FLIP snapshot taken first (positions include any in-flight
  // animation, so back-to-back moves stay smooth).
  function commitOrder(next) {
    const rects = new Map()
    rowEls.current.forEach((el, key) => { if (el) rects.set(key, el.getBoundingClientRect()) })
    flipRects.current = rects
    orderRef.current = next
    setOrder(next)
  }

  // Custom pointer-driven drag: we deliberately avoid the native HTML5 Drag
  // and Drop API here. Browsers (Chrome/Edge especially) force their own
  // drag-image preview to render at reduced opacity as part of native OS
  // drag compositing — no CSS on the dragged element can override that. A
  // real, fixed-position DOM clone that we move ourselves has no such limit.
  //
  // The handlers are created once (refs + state setters only), so the exact
  // same functions are added to and removed from window, and unmount cleanup
  // can always end a drag.
  const [drag] = useState(() => {
    function onPointerDown(e, key) {
      if (session.current) return // already pressing/dragging (e.g. a second finger)
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      const handle = e.currentTarget
      try { handle.setPointerCapture?.(e.pointerId) } catch { /* not supported */ }
      session.current = {
        key, handle, pointerId: e.pointerId,
        startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
        active: false, ghost: null, grab: { x: 0, y: 0 }, raf: null,
        originalOrder: orderRef.current,
      }
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
      window.addEventListener('keydown', onKeyDown, true)
      window.addEventListener('blur', onWindowBlur)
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
      ghost.classList.remove('rank-row--dragging')
      ghost.classList.add('rank-row--ghost')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.querySelectorAll('button').forEach(b => b.setAttribute('tabindex', '-1'))
      Object.assign(ghost.style, {
        position: 'fixed',
        top: `${s.y - s.grab.y}px`,
        left: `${s.x - s.grab.x}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        margin: '0',
        transform: 'none',
        transition: 'none',
        animation: 'none',
        zIndex: '1000',
        pointerEvents: 'none',
      })
      document.body.appendChild(ghost)
      s.ghost = ghost

      document.body.classList.add('is-row-dragging')
      setDraggingKey(s.key)
      s.raf = requestAnimationFrame(tick)
    }

    // Runs every frame while dragging: edge auto-scroll, then retarget. Running
    // continuously (not only on pointermove) keeps scrolling and retargeting
    // working while the pointer rests near an edge or the page scrolls.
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

    // Where the dragged row should sit: count the other rows whose midpoint is
    // above the pointer. Uses offsetTop/offsetHeight (layout positions, which
    // ignore the FLIP transforms) so rows mid-animation can't make the target
    // flicker back and forth.
    function retarget(s) {
      const listEl = listRef.current
      if (!listEl) return
      const y = s.y - listEl.getBoundingClientRect().top
      const current = orderRef.current
      let target = 0
      for (const p of current) {
        if (p.name === s.key) continue
        const el = rowEls.current.get(p.name)
        if (el && el.offsetTop + el.offsetHeight / 2 < y) target++
      }
      const from = current.findIndex(p => p.name === s.key)
      if (from === -1 || from === target) return
      const next = [...current]
      const [item] = next.splice(from, 1)
      next.splice(target, 0, item)
      commitOrder(next)
      // Show the rank the row would land on in the floating copy too.
      const num = s.ghost?.querySelector('.rank-num')
      if (num) num.textContent = String(target + 1)
    }

    function onPointerUp(e) {
      const s = session.current
      if (!s || e.pointerId !== s.pointerId) return
      if (s.active) retarget(s)
      end(true)
    }

    // The browser took the pointer (e.g. a touch turned into a scroll): undo.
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

    // Switching windows mid-drag: keep where the row is now.
    function onWindowBlur() { end(true) }

    // Finish the press/drag. `keep` false restores the order from before it began.
    function end(keep) {
      const s = session.current
      if (!s) return
      session.current = null
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', onWindowBlur)
      if (s.raf) cancelAnimationFrame(s.raf)
      try { s.handle.releasePointerCapture?.(s.pointerId) } catch { /* already released */ }
      s.ghost?.remove()
      document.body.classList.remove('is-row-dragging')
      if (!s.active) return
      setDraggingKey(null)
      if (!keep && orderRef.current !== s.originalOrder) commitOrder(s.originalOrder)
      const rank = orderRef.current.findIndex(p => p.name === s.key) + 1
      if (rank > 0) setAnnouncement(`${s.key} ${keep ? 'moved to' : 'returned to'} rank ${rank} of ${orderRef.current.length}.`)
    }

    return { onPointerDown, end }
  })

  // New rankings (weights/filters changed) replace any manual order. If that
  // happens mid-drag, finish the drag first so nothing is left half-done.
  useEffect(() => {
    drag.end(true)
    orderRef.current = ranked
    setOrder(ranked)
  }, [ranked, drag])

  // Leaving the page mid-drag must not strand the ghost, listeners or cursor.
  useEffect(() => () => drag.end(false), [drag])

  // Keyboard reordering on the focused handle.
  function handleKeyDown(e, key) {
    const current = orderRef.current
    const from = current.findIndex(p => p.name === key)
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
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    focusKey.current = key
    commitOrder(next)
    setAnnouncement(`${key} moved to rank ${to + 1} of ${next.length}.`)
  }

  // close the filter popover when clicking outside of it.
  useEffect(() => {
    if (!filterOpen) return
    function handleClickOutside(e) {
      if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [filterOpen])

  const selectedFilterCount = selectedConfederations.length + selectedPositions.length

  return (
    <section className="panel rank-panel">
      <h3>
        Your Top 10{' '}
        <div className="confed-filter" ref={filterRef}>
          <button
            className={`filter-btn filter-btn--icon${selectedFilterCount ? ' active' : ''}`}
            type="button"
            onClick={() => setFilterOpen(v => !v)}
          >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" focusable="false">
              <path
                d="M1 1.5h14L9.5 8.2v5.1L6.5 15v-6.8z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinejoin="round"
              />
            </svg>
            Filter{selectedFilterCount ? ` (${selectedFilterCount})` : ''}
          </button>
          {filterOpen && (
            <div className="filter-menu">
              <div className="filter-section">
                <div className="filter-section-title">Position</div>
                {positionOptions.map(pos => (
                  <label key={pos} className="filter-option">
                    <input
                      type="checkbox"
                      checked={selectedPositions.includes(pos)}
                      onChange={() => onTogglePosition(pos)}
                    />
                    {pos}
                  </label>
                ))}
              </div>
              <div className="filter-section">
                <div className="filter-section-title">Confederation</div>
                {CONFEDERATION_OPTIONS.map(conf => (
                  <label key={conf} className="filter-option">
                    <input
                      type="checkbox"
                      checked={selectedConfederations.includes(conf)}
                      onChange={() => onToggleConfederation(conf)}
                    />
                    {conf}
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </h3>
      <ul className="rank-list" ref={listRef}>
        {order.map((player, idx) => (
          <RankRow
            key={player.name}
            player={player}
            rank={idx + 1}
            total={order.length}
            isDragging={player.name === draggingKey}
            rowRef={el => {
              if (el) rowEls.current.set(player.name, el)
              else rowEls.current.delete(player.name)
            }}
            onHandlePointerDown={e => drag.onPointerDown(e, player.name)}
            onHandleKeyDown={e => handleKeyDown(e, player.name)}
          />
        ))}
      </ul>
      <p className="visually-hidden" role="status" aria-live="polite">{announcement}</p>
    </section>
  )
}
