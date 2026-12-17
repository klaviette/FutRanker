// Pure helpers + localStorage persistence for the Daily Game Stacker.
// State = { games: [{ id, name, url }], day: { date, done: { [id]: true } } }.
// `games` is the saved stack (its order is the play order). Today's queue is every game not
// yet done today; completing one pops it. `day` belongs to one local date and resets daily.

// The owner's chosen default stack, in play order. Several games have look-alike sites; the
// owner picked magnitudle.com's Size It Up (it embeds; magnitudle.net/.app forbid framing) and
// daily360.app ("official", credits its creator; daily360.io is an unofficial spin-off,
// daily360.com is a blog).
export const DEFAULT_GAMES = [
  { id: 'connections', name: 'Connections', url: 'https://www.nytimes.com/games/connections' },
  { id: 'krillion', name: 'Krillion', url: 'https://krillion.io/' },
  { id: 'magnitudle', name: 'Magnitudle', url: 'https://magnitudle.com/size-it-up' },
  { id: 'bandle', name: 'Bandle', url: 'https://bandle.app/' },
  { id: 'daily360', name: 'Daily 360', url: 'https://daily360.app/' },
  { id: 'contexto', name: 'Contexto', url: 'https://contexto.me/' },
  { id: 'onepiecedle', name: 'Onepiecedle', url: 'https://onepiecedle.net/' },
  { id: 'loldle', name: 'LoLdle', url: 'https://loldle.net/' },
  { id: 'pyralinks', name: 'Pyralinks', url: 'https://www.pyralinks.com/' },
]

// Sites that refuse being shown inside another page, checked Dec 2026: most via
// X-Frame-Options / CSP frame-ancestors. Some load but show a notice instead of the game when
// framed, and we respect that too: teuteuf.fr (Worldle: "this website has stolen it") and the
// *dle.net network (LoLdle, Onepiecedle: "you're trying to play from a non-official website";
// its sister sites Pokédle, Dotadle, Smashdle and Narutodle are listed on the same assumption).
// Browsers can't detect any of this from our side, so these get an "open in a new tab" card
// instead of a frame. Matches the host or any subdomain.
export const BLOCKS_EMBEDDING = [
  'nytimes.com', 'bandle.app', 'contexto.me', 'playfootball.games', 'gamedle.wtf', 'teuteuf.fr',
  'krillion.io', 'magnitudle.net', 'magnitudle.app', 'pyralinks.com',
  'loldle.net', 'onepiecedle.net', 'pokedle.net', 'dotadle.net', 'smashdle.net', 'narutodle.net',
]

// v2: the default stack changed before launch, so stacks saved with the old defaults start fresh.
const KEY = 'dailyStacker.v2'

// Local calendar date as YYYY-MM-DD (not UTC, so the day flips at the viewer's midnight).
export function todayKey(now = new Date()) {
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function emptyDay(date) {
  return { date, done: {} }
}

// Accepts "example.com/game" or a full URL; only http(s). Returns null if unusable.
export function normalizeUrl(input) {
  const text = String(input ?? '').trim()
  if (!text) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname.includes('.')) return null
    return url.href
  } catch {
    return null
  }
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

export function canEmbed(url) {
  const host = hostOf(url)
  return !BLOCKS_EMBEDDING.some(b => host === b || host.endsWith(`.${b}`))
}

// Whether to show a game inside the page: not on the known-blocked list, and not marked
// "open in a new tab" by the user (for sites we don't know block embedding).
export function showsInPage(game) {
  return canEmbed(game.url) && !game.external
}

// Today's queue: the first unfinished game is current, the rest are up next.
export function queueOf(games, day) {
  const remaining = games.filter(g => !day.done[g.id])
  return {
    current: remaining[0] ?? null,
    upcoming: remaining.slice(1),
    completed: games.filter(g => day.done[g.id]),
  }
}

// Apply a new order for just the "up next" games, leaving every other game's slot alone.
export function reorderUpcoming(games, upcomingIds) {
  const slots = new Set(upcomingIds)
  const byId = new Map(games.map(g => [g.id, g]))
  let i = 0
  return games.map(g => {
    if (!slots.has(g.id)) return g
    const id = upcomingIds[i]
    i += 1
    return byId.get(id) ?? g
  })
}

// Move a game to just before `beforeId` (or to the end when beforeId is null).
export function moveBefore(games, id, beforeId) {
  const game = games.find(g => g.id === id)
  if (!game || id === beforeId) return games
  const rest = games.filter(g => g.id !== id)
  const at = beforeId ? rest.findIndex(g => g.id === beforeId) : -1
  if (at === -1) return [...rest, game]
  return [...rest.slice(0, at), game, ...rest.slice(at)]
}

function validGames(list) {
  if (!Array.isArray(list)) return null
  const games = list.filter(g =>
    g && typeof g.id === 'string' && typeof g.name === 'string' && g.name.trim() && normalizeUrl(g.url)
  )
  // Built-in games can't be edited on the page, so a saved one always follows the current
  // default name and link (e.g. Magnitudle moving to magnitudle.com/size-it-up).
  const defaults = new Map(DEFAULT_GAMES.map(d => [d.id, d]))
  return games.length || list.length === 0
    ? games.map(g => {
      const d = defaults.get(g.id)
      return {
        id: g.id,
        name: d ? d.name : g.name,
        url: d ? d.url : normalizeUrl(g.url),
        ...(g.external === true ? { external: true } : {}),
      }
    })
    : null
}

function validDay(day, date) {
  if (!day || day.date !== date) return emptyDay(date)
  const done = day.done && typeof day.done === 'object' ? day.done : {}
  return { date, done: Object.fromEntries(Object.entries(done).filter(([, v]) => v === true)) }
}

// Saved state, or defaults. Storage may be unavailable (private mode, blocked site data).
export function loadState(now = new Date()) {
  const date = todayKey(now)
  try {
    const raw = window.localStorage.getItem(KEY)
    const saved = raw ? JSON.parse(raw) : null
    const games = validGames(saved?.games) ?? DEFAULT_GAMES
    return { games, day: validDay(saved?.day, date) }
  } catch {
    return { games: DEFAULT_GAMES, day: emptyDay(date) }
  }
}

export function saveState(state) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // Not saving is fine; the page still works for this visit.
  }
}
