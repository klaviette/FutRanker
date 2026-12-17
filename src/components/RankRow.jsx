import { useState } from 'react'
import { CATEGORIES } from '../data/categories'

export default function RankRow({ player, rank, total, onHandlePointerDown, onHandleKeyDown, rowRef, isDragging }) {
  const [isOpen, setIsOpen] = useState(false)

  // While dragging, the row stays rendered (hidden) as the placeholder. Keeping it
  // mounted holds its exact height and keeps the pressed handle in the DOM, which
  // touch browsers need to keep delivering pointer events.
  return (
    <li
      ref={rowRef}
      className={`rank-row${isDragging ? ' rank-row--dragging' : ''}`}
      style={{ animationDelay: `${(rank - 1) * 30}ms` }}
    >
      <button
        type="button"
        className="drag-handle"
        aria-label={`Reorder ${player.name}, rank ${rank}${total ? ` of ${total}` : ''}. Use arrow keys to move.`}
        onPointerDown={onHandlePointerDown}
        onKeyDown={onHandleKeyDown}
      />
      <div className="rank-num">{rank}</div>
      <div className="rank-main">
        <div className="rank-name">{player.name}</div>
        <div className={`breakdown${isOpen ? ' open' : ''}`}>
          <div className="breakdown-inner">
            <div className="breakdown-grid">
              {CATEGORIES.map(c => (
                <div key={c.key} className="breakdown-row">
                  <span className="k">{c.label}</span>
                  <span className="v">{player[c.key]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="gauge" style={{ '--pct': player._pct.toFixed(0) }}>
        <span>{player._pct.toFixed(0)}</span>
      </div>
      <button
        className={`rank-toggle${isOpen ? ' open' : ''}`}
        type="button"
        aria-label={`${isOpen ? 'Hide' : 'Show'} ${player.name} stats`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(v => !v)}
      >
        i
      </button>
    </li>
  )
}
