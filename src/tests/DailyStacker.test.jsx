import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DailyStacker from '../daily/DailyStacker'

beforeEach(() => { window.localStorage.clear() })

const nowPlaying = () => screen.getByRole('region', { name: 'Current game' })
const queueNames = () => [...document.querySelectorAll('.dg-queue:not(.dg-completed) .dg-name')].map(n => n.textContent)
const seed = games => window.localStorage.setItem('dailyStacker.v2', JSON.stringify({ games }))
const game = id => ({ id, name: id.toUpperCase(), url: `https://${id}.example.com/` })

describe('DailyStacker queue', () => {
  it('shows the first game and the rest of the stack as the queue', () => {
    render(<DailyStacker />)
    expect(within(nowPlaying()).getByText('Connections')).toBeInTheDocument()
    expect(queueNames()).toEqual(['Krillion', 'Magnitudle', 'Bandle', 'Daily 360', 'Contexto', 'Onepiecedle', 'LoLdle', 'Pyralinks'])
  })

  it('marking a game complete pops it and brings the next one into view', async () => {
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: /Mark complete/ }))
    expect(within(nowPlaying()).getByText('Krillion')).toBeInTheDocument()
    expect(within(nowPlaying()).getByRole('link', { name: /Play Krillion/ })).toHaveAttribute('href', 'https://krillion.io/')
    expect(queueNames()[0]).toBe('Magnitudle')
    const done = screen.getByRole('region', { name: /Completed today/ })
    expect(within(done).getByText('Connections')).toBeInTheDocument()
  })

  it('embeds games that allow it and offers a new tab for ones that do not', async () => {
    render(<DailyStacker />)
    expect(within(nowPlaying()).queryByTitle('Connections')).toBeNull()
    expect(within(nowPlaying()).getByRole('link', { name: /Play Connections/ })).toHaveAttribute('target', '_blank')
    // Connections and Krillion open in a new tab; Magnitudle (Size It Up) embeds.
    for (let i = 0; i < 2; i++) await userEvent.click(screen.getByRole('button', { name: /Mark complete/ }))
    const frame = within(nowPlaying()).getByTitle('Magnitudle')
    expect(frame).toHaveAttribute('src', 'https://magnitudle.com/size-it-up')
    expect(frame.tagName).toBe('IFRAME')
    // The sandbox must not let a game navigate this page away.
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
  })

  it('undo puts a completed game back in its place', async () => {
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: /Mark complete/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Undo Connections' }))
    expect(within(nowPlaying()).getByText('Connections')).toBeInTheDocument()
  })

  it('skip sends the current game to the back, Play now jumps a game to the front', async () => {
    seed([game('a'), game('b'), game('c')])
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    expect(within(nowPlaying()).getByText('B')).toBeInTheDocument()
    expect(queueNames()).toEqual(['C', 'A'])
    const rowA = [...document.querySelectorAll('.dg-qrow')].find(r => r.querySelector('.dg-name')?.textContent === 'A')
    await userEvent.click(within(rowA).getByRole('button', { name: 'Play now' }))
    expect(within(nowPlaying()).getByText('A')).toBeInTheDocument()
    expect(queueNames()).toEqual(['B', 'C'])
  })

  it('adds a game from a link with the + card and saves the stack', async () => {
    const { unmount } = render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: 'Add a daily game' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Game link' }), 'mygame.example.com/daily')
    await userEvent.type(screen.getByRole('textbox', { name: 'Game name' }), 'My Game')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(queueNames().at(-1)).toBe('My Game')
    unmount()
    render(<DailyStacker />)
    expect(queueNames().at(-1)).toBe('My Game')
  })

  it('rejects a link that is not a web address', async () => {
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: 'Add a daily game' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Game link' }), 'javascript:alert(1)')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a web address')
  })

  it('removes a game from the stack', async () => {
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: 'Remove Bandle from your stack' }))
    expect(queueNames()).not.toContain('Bandle')
  })

  it('reorders the queue with the keyboard', () => {
    render(<DailyStacker />)
    fireEvent.keyDown(screen.getByRole('button', { name: /^Reorder Krillion/ }), { key: 'End' })
    expect(queueNames().at(-1)).toBe('Krillion')
    expect(screen.getAllByRole('status').some(s => s.textContent.includes('Krillion moved to position 8 of 8.'))).toBe(true)
  })

  it('shows an all-done state when the queue is empty', async () => {
    seed([game('a')])
    render(<DailyStacker />)
    await userEvent.click(screen.getByRole('button', { name: /Mark complete/ }))
    expect(screen.getByText('All done for today')).toBeInTheDocument()
  })
})

describe('DailyStacker drag to reorder', () => {
  let restore
  beforeEach(() => {
    const proto = HTMLElement.prototype
    const saved = {
      offsetTop: Object.getOwnPropertyDescriptor(proto, 'offsetTop'),
      offsetHeight: Object.getOwnPropertyDescriptor(proto, 'offsetHeight'),
    }
    const isRow = el => el.classList?.contains('dg-qrow') && el.parentElement
    Object.defineProperty(proto, 'offsetTop', {
      configurable: true,
      get() { return isRow(this) ? [...this.parentElement.children].indexOf(this) * 60 : 0 },
    })
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get() { return isRow(this) ? 50 : 0 },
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

  it('drags a queued game to a new position and saves it', async () => {
    seed([game('a'), game('b'), game('c'), game('d')])
    const { unmount } = render(<DailyStacker />)
    expect(queueNames()).toEqual(['B', 'C', 'D'])
    const handle = screen.getByRole('button', { name: /^Reorder B/ })
    fireEvent.pointerDown(handle, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 5, clientY: 300 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 5, clientY: 310 })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 5, clientY: 150 }) // below C (mid 25) and D (mid 85)
    await waitFor(() => expect(queueNames()).toEqual(['C', 'D', 'B']))
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 150 })
    expect(document.querySelector('.dg-qrow--ghost')).toBeNull()
    unmount()
    render(<DailyStacker />)
    expect(queueNames()).toEqual(['C', 'D', 'B'])
  })
})

describe('DailyStacker embedding fallbacks', () => {
  it('sends known-blocked sites like krillion.io straight to a new tab', () => {
    seed([{ id: 'k', name: 'Krillion', url: 'https://krillion.io/' }])
    render(<DailyStacker />)
    expect(within(nowPlaying()).queryByTitle('Krillion')).toBeNull()
    expect(within(nowPlaying()).getByRole('link', { name: /Play Krillion/ })).toHaveAttribute('href', 'https://krillion.io/')
    expect(screen.queryByText(/refused to connect/)).toBeNull()
  })

  it('lets the viewer switch an unknown site to a new tab, remembered after reload, and undo it', async () => {
    seed([game('a'), game('b')])
    const { unmount } = render(<DailyStacker />)
    expect(within(nowPlaying()).getByTitle('A').tagName).toBe('IFRAME')
    await userEvent.click(screen.getByRole('button', { name: 'Open A in a new tab instead' }))
    expect(within(nowPlaying()).queryByTitle('A')).toBeNull()
    expect(within(nowPlaying()).getByText('A opens in a new tab')).toBeInTheDocument()
    unmount()
    render(<DailyStacker />)
    expect(within(nowPlaying()).queryByTitle('A')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try showing it here again' }))
    expect(within(nowPlaying()).getByTitle('A').tagName).toBe('IFRAME')
  })
})
