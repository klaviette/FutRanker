import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import RankPanel from '../components/RankPanel'

function buildRanked() {
  return [
    { name: 'Player A', _pct: 90 },
    { name: 'Player B', _pct: 70 },
    { name: 'Player C', _pct: 50 },
  ]
}

describe('RankPanel', () => {
  it('renders one row per ranked player in order', () => {
    render(<RankPanel ranked={buildRanked()} selectedConfederations={[]} onToggleConfederation={() => {}} />)
    const names = screen.getAllByText(/Player [ABC]/).map(el => el.textContent)
    expect(names).toEqual(['Player A', 'Player B', 'Player C'])
  })

  it('shows the combined filter count when confederations are selected', () => {
    render(
      <RankPanel ranked={buildRanked()} selectedConfederations={['UEFA']} onToggleConfederation={() => {}} />
    )
    expect(screen.getByRole('button', { name: /Filter \(1\)/ })).toBeInTheDocument()
  })

  it('opens the filter menu and toggles a confederation checkbox', () => {
    const onToggleConfederation = vi.fn()
    render(
      <RankPanel ranked={buildRanked()} selectedConfederations={[]} onToggleConfederation={onToggleConfederation} />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const uefaCheckbox = screen.getByLabelText('UEFA')
    fireEvent.click(uefaCheckbox)
    expect(onToggleConfederation).toHaveBeenCalledWith('UEFA')
  })

  it('shows the combined filter count when positions are selected', () => {
    render(
      <RankPanel
        ranked={buildRanked()}
        selectedConfederations={[]}
        onToggleConfederation={() => {}}
        positionOptions={['GK', 'FW']}
        selectedPositions={['FW']}
        onTogglePosition={() => {}}
      />
    )
    expect(screen.getByRole('button', { name: /Filter \(1\)/ })).toBeInTheDocument()
  })

  it('opens the filter menu and toggles a position checkbox', () => {
    const onTogglePosition = vi.fn()
    render(
      <RankPanel
        ranked={buildRanked()}
        selectedConfederations={[]}
        onToggleConfederation={() => {}}
        positionOptions={['GK', 'FW']}
        selectedPositions={[]}
        onTogglePosition={onTogglePosition}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
    const fwCheckbox = screen.getByLabelText('FW')
    fireEvent.click(fwCheckbox)
    expect(onTogglePosition).toHaveBeenCalledWith('FW')
  })

  it('re-syncs its internal order whenever the ranked prop changes', () => {
    const { rerender } = render(
      <RankPanel ranked={buildRanked()} selectedConfederations={[]} onToggleConfederation={() => {}} />
    )
    const reordered = [
      { name: 'Player C', _pct: 99 },
      { name: 'Player A', _pct: 80 },
      { name: 'Player B', _pct: 60 },
    ]
    rerender(<RankPanel ranked={reordered} selectedConfederations={[]} onToggleConfederation={() => {}} />)
    const names = screen.getAllByText(/Player [ABC]/).map(el => el.textContent)
    expect(names).toEqual(['Player C', 'Player A', 'Player B'])
  })
})

describe('RankPanel drag and drop', () => {
  // jsdom has no layout: give each row a 40px-tall box every 50px down the list.
  const ROW_STEP = 50
  let restore
  beforeEach(() => {
    const proto = HTMLElement.prototype
    const saved = {
      offsetTop: Object.getOwnPropertyDescriptor(proto, 'offsetTop'),
      offsetHeight: Object.getOwnPropertyDescriptor(proto, 'offsetHeight'),
    }
    const isRow = el => el.classList?.contains('rank-row') && el.parentElement
    Object.defineProperty(proto, 'offsetTop', {
      configurable: true,
      get() { return isRow(this) ? [...this.parentElement.children].indexOf(this) * ROW_STEP : 0 },
    })
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get() { return isRow(this) ? 40 : 0 },
    })
    vi.stubGlobal('requestAnimationFrame', cb => setTimeout(() => cb(performance.now()), 16))
    vi.stubGlobal('cancelAnimationFrame', id => clearTimeout(id))
    window.scrollBy = vi.fn()
    restore = () => {
      Object.defineProperty(proto, 'offsetTop', saved.offsetTop)
      Object.defineProperty(proto, 'offsetHeight', saved.offsetHeight)
      vi.unstubAllGlobals()
    }
  })
  afterEach(() => restore())

  // Read names from the list only (the floating drag copy also shows a name).
  const names = () => [...document.querySelectorAll('.rank-list .rank-name')].map(el => el.textContent)
  const handle = name => screen.getByRole('button', { name: new RegExp(`^Reorder ${name}`) })
  const panel = props => <RankPanel ranked={buildRanked()} selectedConfederations={[]} onToggleConfederation={() => {}} {...props} />
  const down = (name, y) => fireEvent.pointerDown(handle(name), { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 5, clientY: y })
  const move = y => fireEvent.pointerMove(window, { pointerId: 1, clientX: 5, clientY: y })
  const ghost = () => document.querySelector('.rank-row--ghost')

  it('drags a row to a new position and keeps it on release', async () => {
    render(panel())
    down('Player A', 300)
    move(310) // past the threshold → drag starts
    expect(ghost()).toBeInTheDocument()
    move(130) // below B (mid 70) and C (mid 120)
    await waitFor(() => expect(names()).toEqual(['Player B', 'Player C', 'Player A']))
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 130 })
    expect(ghost()).not.toBeInTheDocument()
    expect(document.body).not.toHaveClass('is-row-dragging')
    expect(names()).toEqual(['Player B', 'Player C', 'Player A'])
    expect(screen.getByRole('status')).toHaveTextContent('Player A moved to rank 3 of 3.')
  })

  it('Escape cancels the drag and restores the original order', async () => {
    render(panel())
    down('Player A', 20)
    move(130)
    await waitFor(() => expect(names()).toEqual(['Player B', 'Player C', 'Player A']))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(names()).toEqual(['Player A', 'Player B', 'Player C'])
    expect(ghost()).not.toBeInTheDocument()
  })

  it('a click without movement never starts a drag', () => {
    const { container } = render(panel())
    down('Player B', 70)
    move(72)
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 72 })
    expect(ghost()).not.toBeInTheDocument()
    expect(container.querySelector('.rank-row--dragging')).toBeNull()
  })

  it('ignores a second pointer while one drag is in progress', async () => {
    render(panel())
    down('Player A', 20)
    move(130)
    await waitFor(() => expect(names()).toEqual(['Player B', 'Player C', 'Player A']))
    fireEvent.pointerMove(window, { pointerId: 2, clientX: 5, clientY: 0 })
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 5, clientY: 0 })
    expect(ghost()).toBeInTheDocument()
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 130 })
    expect(names()).toEqual(['Player B', 'Player C', 'Player A'])
  })

  it('cleans up if the panel unmounts mid-drag', () => {
    const { unmount } = render(panel())
    down('Player A', 20)
    move(60)
    expect(ghost()).toBeInTheDocument()
    unmount()
    expect(ghost()).not.toBeInTheDocument()
    expect(document.body).not.toHaveClass('is-row-dragging')
  })

  it('ends a drag cleanly when the rankings change underneath it', () => {
    const { rerender } = render(panel())
    down('Player A', 20)
    move(60)
    rerender(panel({ ranked: [{ name: 'Player C', _pct: 99 }, { name: 'Player A', _pct: 80 }, { name: 'Player B', _pct: 60 }] }))
    expect(ghost()).not.toBeInTheDocument()
    expect(names()).toEqual(['Player C', 'Player A', 'Player B'])
  })

  it('reorders with the keyboard from the drag handle', () => {
    render(panel())
    fireEvent.keyDown(handle('Player A'), { key: 'ArrowDown' })
    expect(names()).toEqual(['Player B', 'Player A', 'Player C'])
    expect(screen.getByRole('status')).toHaveTextContent('Player A moved to rank 2 of 3.')
    fireEvent.keyDown(handle('Player C'), { key: 'Home' })
    expect(names()).toEqual(['Player C', 'Player B', 'Player A'])
    fireEvent.keyDown(handle('Player C'), { key: 'ArrowUp' }) // already first: no change
    expect(names()).toEqual(['Player C', 'Player B', 'Player A'])
  })
})
