import { describe, it, expect, beforeEach } from 'vitest'
import {
  todayKey, normalizeUrl, loadState, saveState, DEFAULT_GAMES, canEmbed, queueOf, reorderUpcoming, moveBefore,
} from '../daily/dailyStore'

beforeEach(() => { window.localStorage.clear() })

const g = id => ({ id, name: id.toUpperCase(), url: `https://${id}.example.com/` })

describe('dailyStore', () => {
  it('uses the local calendar date', () => {
    expect(todayKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })

  it('normalizes web addresses and rejects anything else', () => {
    expect(normalizeUrl('example.com/game')).toBe('https://example.com/game')
    expect(normalizeUrl('http://example.com')).toBe('http://example.com/')
    expect(normalizeUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeUrl('notaurl')).toBeNull()
    expect(normalizeUrl('')).toBeNull()
  })

  it('knows which sites refuse to be embedded, including subdomains', () => {
    expect(canEmbed('https://www.nytimes.com/games/connections')).toBe(false)
    expect(canEmbed('https://bandle.app/')).toBe(false)
    expect(canEmbed('https://worldle.teuteuf.fr/')).toBe(false) // shows an anti-embedding notice
    expect(canEmbed('https://globle-game.com/')).toBe(true)
    expect(canEmbed('https://krillion.io/')).toBe(false)
    expect(canEmbed('https://www.krillion.io/daily')).toBe(false)
    expect(canEmbed('https://www.magnitudle.net/')).toBe(false)
    expect(canEmbed('https://magnitudle.com/size-it-up')).toBe(true)
    expect(canEmbed('https://loldle.net/')).toBe(false) // shows a non-official-site notice
    expect(canEmbed('https://www.pyralinks.com/')).toBe(false)
    expect(canEmbed('https://daily360.app/')).toBe(true)
  })

  it('builds today’s queue: first unfinished game is current', () => {
    const games = [g('a'), g('b'), g('c'), g('d')]
    const q = queueOf(games, { date: 'x', done: { a: true, c: true } })
    expect(q.current.id).toBe('b')
    expect(q.upcoming.map(x => x.id)).toEqual(['d'])
    expect(q.completed.map(x => x.id)).toEqual(['a', 'c'])
    expect(queueOf(games, { date: 'x', done: { a: true, b: true, c: true, d: true } }).current).toBeNull()
  })

  it('reorders only the up-next slots and moves games before another', () => {
    const games = [g('a'), g('b'), g('c'), g('d'), g('e')]
    // a done, b current, upcoming c d e → e c d
    expect(reorderUpcoming(games, ['e', 'c', 'd']).map(x => x.id)).toEqual(['a', 'b', 'e', 'c', 'd'])
    expect(moveBefore(games, 'd', 'b').map(x => x.id)).toEqual(['a', 'd', 'b', 'c', 'e'])
    expect(moveBefore(games, 'b', null).map(x => x.id)).toEqual(['a', 'c', 'd', 'e', 'b'])
  })

  it('keeps the stack across days but clears yesterday’s completions', () => {
    saveState({ games: [g('mine')], day: { date: '2026-12-16', done: { mine: true } } })
    const state = loadState(new Date(2026, 11, 17, 9))
    expect(state.games.map(x => x.id)).toEqual(['mine'])
    expect(state.day).toEqual({ date: '2026-12-17', done: {} })
  })

  it('updates a saved built-in game to the current default link, keeping order and custom games', () => {
    saveState({
      games: [
        { id: 'custom-1', name: 'Mine', url: 'https://mine.example.com/' },
        { id: 'magnitudle', name: 'Magnitudle', url: 'https://www.magnitudle.net/', external: true },
      ],
      day: { date: '2026-12-17', done: {} },
    })
    const { games } = loadState(new Date(2026, 11, 17, 9))
    expect(games).toEqual([
      { id: 'custom-1', name: 'Mine', url: 'https://mine.example.com/' },
      { id: 'magnitudle', name: 'Magnitudle', url: 'https://magnitudle.com/size-it-up', external: true },
    ])
  })

  it('falls back to the defaults when saved data is unusable', () => {
    window.localStorage.setItem('dailyStacker.v2', '{not json')
    expect(loadState().games).toEqual(DEFAULT_GAMES)
    window.localStorage.setItem('dailyStacker.v2', JSON.stringify({ games: [{ id: 1, url: 'x' }] }))
    expect(loadState().games).toEqual(DEFAULT_GAMES)
  })
})
