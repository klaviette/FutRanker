import { useEffect, useRef, useState } from 'react'
import logo from '../assets/GoatCalcLogo.png'
import { useDragReorder } from '../shared/useDragReorder'
import {
  DEFAULT_GAMES, loadState, saveState, todayKey, emptyDay, normalizeUrl, hostOf, canEmbed, showsInPage,
  queueOf, reorderUpcoming, moveBefore,
} from './dailyStore'

export default function DailyStacker() {
  const [state, setState] = useState(() => loadState())
  const { games, day } = state
  const { current, upcoming, completed } = queueOf(games, day)

  useEffect(() => { saveState(state) }, [state])

  // A tab left open past midnight starts a fresh day when the viewer comes back to it.
  useEffect(() => {
    function rollOver() {
      const date = todayKey()
      setState(s => (s.day.date === date ? s : { ...s, day: emptyDay(date) }))
    }
    document.addEventListener('visibilitychange', rollOver)
    window.addEventListener('focus', rollOver)
    const timer = setInterval(rollOver, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', rollOver)
      window.removeEventListener('focus', rollOver)
      clearInterval(timer)
    }
  }, [])

  const setGames = fn => setState(s => ({ ...s, games: fn(s.games) }))
  const setDone = (id, done) => setState(s => {
    const next = { ...s.day.done }
    if (done) next[id] = true
    else delete next[id]
    return { ...s, day: { ...s.day, done: next } }
  })

  const actions = {
    complete: id => setDone(id, true),
    undo: id => setDone(id, false),
    // Send the current game to the back of today's queue.
    skip: id => setGames(g => moveBefore(g, id, null)),
    // Put a queued game in front of the one being played.
    playNow: id => setGames(g => moveBefore(g, id, current?.id ?? null)),
    remove: id => setGames(g => g.filter(x => x.id !== id)),
    add: (name, url) => setGames(g => [...g, { id: `custom-${Date.now()}`, name, url }]),
    reorder: ids => setGames(g => reorderUpcoming(g, ids)),
    // Remember that a site won't load inside the page (we can't detect it ourselves).
    setExternal: (id, external) => setGames(g => g.map(x => {
      if (x.id !== id) return x
      const { external: _old, ...rest } = x
      return external ? { ...rest, external: true } : rest
    })),
    restoreDefaults: () => setGames(g => [...g, ...DEFAULT_GAMES.filter(d => !g.some(x => x.id === d.id))]),
  }

  return (
    <div className="wrap dg-wrap">
      <header>
        <div className="heading-block">
          <a href="/" className="home-link">&larr; All tools</a>
          <img src={logo} alt="Daily Game Stacker logo" className="header-logo" />
          <p className="eyebrow">Daily Tracker</p>
          <h1>Daily Game Stacker</h1>
          <p className="sub">
            Consolidate your daily games. Play each one right here, mark it complete, and the next game
            in your stack comes up.
          </p>
        </div>
      </header>

      <Player
        game={current}
        left={upcoming.length + (current ? 1 : 0)}
        total={games.length}
        onComplete={() => current && actions.complete(current.id)}
        onSkip={() => current && actions.skip(current.id)}
        onExternal={external => current && actions.setExternal(current.id, external)}
        canSkip={upcoming.length > 0}
      />

      <Queue upcoming={upcoming} actions={actions} />

      {completed.length > 0 && <Completed games={completed} onUndo={actions.undo} />}

      <section className="panel dg-help">
        <h3>How it works</h3>
        <div className="note">
          <p>Your stack (games and their order) is saved in this browser. Completed games come back into the queue at midnight your time.</p>
          <p>Some sites — including the New York Times games — don’t allow being shown inside other pages. Those open in a new tab instead; mark them complete when you’re done.</p>
          <p>Games played in the view may not keep their own streaks or stats, since browsers limit storage for sites shown inside another page. Use “Open in new tab” for games where that matters.</p>
        </div>
        {DEFAULT_GAMES.some(d => !games.some(g => g.id === d.id)) && (
          <button type="button" className="preset-btn" onClick={actions.restoreDefaults}>Restore default games</button>
        )}
      </section>
    </div>
  )
}

function Player({ game, left, total, onComplete, onSkip, onExternal, canSkip }) {
  const stageRef = useRef(null)
  const [fill, setFill] = useState(false) // fallback "fullscreen" when the Fullscreen API isn't available
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => { setLoaded(false) }, [game?.id])

  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement === stageRef.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  useEffect(() => {
    if (!fill) return
    const onKey = e => { if (e.key === 'Escape') setFill(false) }
    window.addEventListener('keydown', onKey)
    document.body.classList.add('dg-no-scroll')
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.classList.remove('dg-no-scroll')
    }
  }, [fill])

  async function toggleFullscreen() {
    if (isFullscreen) { document.exitFullscreen?.(); return }
    if (fill) { setFill(false); return }
    const el = stageRef.current
    try {
      if (!el?.requestFullscreen) throw new Error('unsupported')
      await el.requestFullscreen()
    } catch {
      setFill(true)
    }
  }

  const expanded = isFullscreen || fill

  if (!game) {
    return (
      <section className="panel dg-stage dg-stage--done">
        <p className="dg-done-title">All done for today</p>
        <p className="dg-empty">
          {total ? `You’ve completed all ${total} games in your stack. They’ll be back in the queue at midnight.` : 'Your stack is empty. Add a game below to get started.'}
        </p>
      </section>
    )
  }

  const embeddable = showsInPage(game)
  // User chose "open in a new tab" for a site we don't know blocks embedding — allow undoing it.
  const userChoseExternal = Boolean(game.external) && canEmbed(game.url)

  return (
    <section ref={stageRef} className={`panel dg-stage${expanded ? ' is-expanded' : ''}${fill ? ' is-fill' : ''}`} aria-label="Current game">
      <div className="dg-bar">
        <div className="dg-bar-title">
          <span className="dg-now">Now playing</span>
          <span className="dg-bar-name">{game.name}</span>
          <span className="dg-bar-meta">{hostOf(game.url)} · {left} left today</span>
        </div>
        <div className="dg-bar-actions">
          <a className="filter-btn" href={game.url} target="_blank" rel="noopener noreferrer">
            Open in new tab <span aria-hidden="true">↗</span>
          </a>
          <button type="button" className="filter-btn" onClick={onSkip} disabled={!canSkip}>Skip for now</button>
          {(embeddable || expanded) && (
            <button type="button" className="filter-btn" onClick={toggleFullscreen} aria-pressed={expanded}>
              {expanded ? 'Exit fullscreen' : 'Fullscreen'}
            </button>
          )}
          <button type="button" className="preset-btn preset-btn--random dg-complete" onClick={onComplete}>
            Mark complete ✓
          </button>
        </div>
      </div>

      {embeddable ? (
        <div className="dg-view">
          {!loaded && <p className="dg-loading">Loading {game.name}…</p>}
          <iframe
            key={game.id}
            src={game.url}
            title={game.name}
            onLoad={() => setLoaded(true)}
            // Sandbox keeps the game from navigating this page away (frame-busting) while
            // still letting it run, save, open links and play audio.
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
            allow="fullscreen; autoplay; clipboard-write; encrypted-media"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      ) : (
        <div className="dg-view dg-view--external">
          <p className="dg-external-title">
            {userChoseExternal ? `${game.name} opens in a new tab` : `${game.name} can’t be shown inside this page`}
          </p>
          <p className="dg-empty">
            {userChoseExternal
              ? 'You set this game to open in a new tab. Play it there, then come back and mark it complete.'
              : `${hostOf(game.url)} doesn’t allow other sites to display it. Play it in a new tab, then come back and mark it complete.`}
          </p>
          <a className="preset-btn preset-btn--random dg-external-open" href={game.url} target="_blank" rel="noopener noreferrer">
            Play {game.name} <span aria-hidden="true">↗</span>
          </a>
          {userChoseExternal && (
            <button type="button" className="dg-link-btn" onClick={() => onExternal(false)}>
              Try showing it here again
            </button>
          )}
        </div>
      )}

      {/* We can't detect a site refusing to be embedded, so let the viewer say so once. */}
      {embeddable && (
        <p className="dg-blocked-hint">
          Blank page or “refused to connect”? Some sites don’t allow being shown here.
          <button type="button" className="dg-link-btn" onClick={() => onExternal(true)}>
            Open {game.name} in a new tab instead
          </button>
        </p>
      )}
    </section>
  )
}

function Queue({ upcoming, actions }) {
  const listRef = useRef(null)
  const [adding, setAdding] = useState(false)
  const names = Object.fromEntries(upcoming.map(g => [g.id, g.name]))
  const dnd = useDragReorder({
    keys: upcoming.map(g => g.id),
    onReorder: actions.reorder,
    listRef,
    describe: id => names[id] ?? 'Game',
    ghostClass: 'dg-qrow--ghost',
  })

  return (
    <section className="dg-queue" aria-labelledby="dg-queue-title">
      <h2 id="dg-queue-title" className="dg-section-title">
        Up next <span className="dg-count">{upcoming.length}</span>
      </h2>
      <ul className="dg-qlist" ref={listRef}>
        {upcoming.map((g, i) => (
          <li
            key={g.id}
            ref={dnd.rowRef(g.id)}
            className={`dg-qrow${dnd.draggingKey === g.id ? ' is-dragging' : ''}`}
          >
            <button
              type="button"
              className="drag-handle"
              aria-label={`Reorder ${g.name}, position ${i + 1} of ${upcoming.length}. Use arrow keys to move.`}
              {...dnd.handleProps(g.id)}
            />
            <span className="dg-qnum">{i + 1}</span>
            <div className="dg-game">
              <span className="dg-name">{g.name}</span>
              <span className="dg-host">{hostOf(g.url)}{showsInPage(g) ? '' : ' · opens in new tab'}</span>
            </div>
            <div className="dg-qactions">
              <button type="button" className="filter-btn" onClick={() => actions.playNow(g.id)}>Play now</button>
              <button type="button" className="rank-toggle dg-remove" aria-label={`Remove ${g.name} from your stack`} onClick={() => actions.remove(g.id)}>×</button>
            </div>
          </li>
        ))}
      </ul>
      <p className="visually-hidden" role="status" aria-live="polite">{dnd.announcement}</p>

      {adding ? (
        <AddGameForm onAdd={(name, url) => { actions.add(name, url); setAdding(false) }} onCancel={() => setAdding(false)} />
      ) : (
        <button type="button" className="dg-add-row" onClick={() => setAdding(true)} aria-label="Add a daily game">
          <span aria-hidden="true">+</span>
        </button>
      )}
    </section>
  )
}

function Completed({ games, onUndo }) {
  return (
    <section className="dg-queue dg-completed" aria-labelledby="dg-done-title">
      <h2 id="dg-done-title" className="dg-section-title">
        Completed today <span className="dg-count">{games.length}</span>
      </h2>
      <ul className="dg-qlist">
        {games.map(g => (
          <li key={g.id} className="dg-qrow is-complete">
            <span className="dg-check" aria-hidden="true">✓</span>
            <div className="dg-game">
              <span className="dg-name">{g.name}</span>
              <span className="dg-host">{hostOf(g.url)}</span>
            </div>
            <div className="dg-qactions">
              <button type="button" className="filter-btn" onClick={() => onUndo(g.id)} aria-label={`Undo ${g.name}`}>Undo</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function AddGameForm({ onAdd, onCancel }) {
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')

  function submit(e) {
    e.preventDefault()
    const clean = normalizeUrl(url)
    if (!clean) { setError('Enter a web address, like example.com/game.'); return }
    onAdd(name.trim() || hostOf(clean), clean)
  }

  return (
    <form className="dg-add" onSubmit={submit} noValidate>
      <span className="dg-add-title">Add a daily game</span>
      <div className="dg-add-fields">
        <input className="dg-input" value={url} onChange={e => setUrl(e.target.value)} placeholder="Link, e.g. example.com/daily" aria-label="Game link" inputMode="url" autoFocus />
        <input className="dg-input" value={name} onChange={e => setName(e.target.value)} placeholder="Name (optional)" aria-label="Game name" />
        <button type="submit" className="preset-btn">Add</button>
        <button type="button" className="preset-btn" onClick={onCancel}>Cancel</button>
      </div>
      {error && <p className="dg-error" role="alert">{error}</p>}
    </form>
  )
}
