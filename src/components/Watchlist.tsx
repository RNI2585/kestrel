import { useEffect, useMemo, useRef, useState } from 'react'
import { ASSET_CLASSES, changePct, type AssetClass, type Instrument } from '../market'
import { price, signedPct } from '../format'
import Sparkline from './Sparkline'

interface Props {
  instruments: Instrument[]
  selected: string
  filter: AssetClass | 'All'
  onFilter: (value: AssetClass | 'All') => void
  onSelect: (symbol: string) => void
  /** Adds a US ticker; returns an error message or null on success. */
  onAddStock: (symbol: string) => string | null
  favorites: string[]
  onToggleFavorite: (symbol: string) => void
  catalog?: {
    at: number
    added: number
    sources: { name: string; detail: string }[]
    failed: string[]
  }
}

type Entry = { kind: 'header'; cls: AssetClass; total: number } | { kind: 'row'; ins: Instrument }

const ROW_H = 46
const HEADER_H = 27
const VIEWPORT = 560

export default function Watchlist({
  instruments,
  selected,
  filter,
  onFilter,
  onSelect,
  onAddStock,
  favorites,
  onToggleFavorite,
  catalog,
}: Props) {
  const [adding, setAdding] = useState(false)
  const [symbol, setSymbol] = useState('')
  const [problem, setProblem] = useState('')
  const [query, setQuery] = useState('')
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setScrollTop(0)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }, [query, filter, onlyFavorites])

  const favoriteSet = useMemo(() => new Set(favorites), [favorites])
  const visible = useMemo(() => {
    const byClass = filter === 'All' ? instruments : instruments.filter((i) => i.cls === filter)
    return onlyFavorites ? byClass.filter((i) => favoriteSet.has(i.symbol)) : byClass
  }, [instruments, filter, onlyFavorites, favoriteSet])
  const needle = query.trim().toLowerCase()
  const matching = useMemo(
    () =>
      needle
        ? visible.filter(
            (ins) =>
              ins.symbol.toLowerCase().includes(needle) || ins.name.toLowerCase().includes(needle),
          )
        : visible,
    [visible, needle],
  )

  const entries = useMemo(() => {
    const order = (a: Instrument, b: Instrument) => {
      const fav = Number(favoriteSet.has(b.symbol)) - Number(favoriteSet.has(a.symbol))
      return fav || (a.catalogRank ?? 10_000) - (b.catalogRank ?? 10_000)
    }
    const classes = filter === 'All' ? ASSET_CLASSES : [filter]
    return classes.flatMap<Entry>((cls) => {
      const items = matching.filter((ins) => ins.cls === cls).sort(order)
      if (items.length === 0) return []
      return [
        { kind: 'header', cls, total: items.length },
        ...items.map((ins): Entry => ({ kind: 'row', ins })),
      ]
    })
  }, [matching, filter, favoriteSet])

  const offsets = useMemo(() => {
    let top = 0
    return entries.map((entry) => {
      const height = entry.kind === 'header' ? HEADER_H : ROW_H
      const item = { entry, top, height }
      top += height
      return item
    })
  }, [entries])
  const totalHeight =
    offsets.length > 0 ? offsets[offsets.length - 1].top + offsets[offsets.length - 1].height : 0

  let first = 0
  while (first < offsets.length && offsets[first].top + offsets[first].height < scrollTop)
    first += 1
  let last = first
  while (last < offsets.length && offsets[last].top < scrollTop + VIEWPORT) last += 1
  const windowed = offsets.slice(first, last)

  useEffect(() => {
    const index = offsets.findIndex(
      (item) => item.entry.kind === 'row' && item.entry.ins.symbol === selected,
    )
    const viewport = scrollRef.current
    if (index < 0 || !viewport) return
    const item = offsets[index]
    if (item.top < scrollTop || item.top + item.height > scrollTop + VIEWPORT) {
      viewport.scrollTop = Math.max(0, item.top - ROW_H)
    }
  }, [selected, offsets, scrollTop])

  const focusRow = (delta: number) => {
    const rows = [...(scrollRef.current?.querySelectorAll<HTMLElement>('.row__main') ?? [])]
    if (rows.length === 0) return
    const active = document.activeElement as HTMLElement | null
    const index = active ? rows.indexOf(active) : -1
    const next = Math.max(0, Math.min(rows.length - 1, index + delta))
    rows[next]?.focus()
  }

  return (
    <div className="watch">
      <header className="watch__head">
        <div>
          <h2>Watchlist</h2>
          <span className="panel__meta">
            {visible.filter((i) => i.live).length} quoted · {visible.length} instruments
          </span>
          {catalog && catalog.sources.length > 0 && (
            <span className="watch__catalog">
              {catalog.sources.map((source) => `${source.name} ${source.detail}`).join(' · ')}
            </span>
          )}
          {catalog && catalog.failed.length > 0 && (
            <span className="watch__catalog is-warn">{catalog.failed.join(' · ')}</span>
          )}
        </div>
        <button
          className="watch__add"
          type="button"
          aria-expanded={adding}
          onClick={() => {
            setAdding((open) => !open)
            setProblem('')
          }}
        >
          {adding ? 'Cancel' : '+ Add'}
        </button>
      </header>

      {adding && (
        <form
          className="watch__form"
          onSubmit={(event) => {
            event.preventDefault()
            const error = onAddStock(symbol)
            if (error) {
              setProblem(error)
              return
            }
            setSymbol('')
            setProblem('')
            setAdding(false)
          }}
        >
          <label className="watch__form-label" htmlFor="watch-add-symbol">
            NYSE ticker
          </label>
          <div className="watch__form-row">
            <input
              id="watch-add-symbol"
              value={symbol}
              onChange={(event) => {
                setSymbol(event.target.value.toUpperCase())
                if (problem) setProblem('')
              }}
              placeholder="KO"
              maxLength={6}
              autoComplete="off"
              spellCheck={false}
              autoFocus
            />
            <button type="submit">Add</button>
          </div>
          {problem && <p className="watch__problem">{problem}</p>}
        </form>
      )}

      <input
        className="watch__search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            focusRow(0)
          }
        }}
        placeholder="Search symbol or name"
        aria-label="Search instruments"
      />

      <div className="pills" role="group" aria-label="Filter by asset class">
        {(['All', ...ASSET_CLASSES] as const).map((cls) => (
          <button
            key={cls}
            className={filter === cls ? 'pill is-active' : 'pill'}
            aria-pressed={filter === cls}
            onClick={() => onFilter(cls)}
          >
            {cls}
          </button>
        ))}
        <button
          className={onlyFavorites ? 'pill pill--star is-active' : 'pill pill--star'}
          aria-pressed={onlyFavorites}
          onClick={() => setOnlyFavorites((value) => !value)}
        >
          ★ {favorites.length}
        </button>
      </div>

      {entries.length === 0 && (
        <p className="watch__empty">
          {onlyFavorites && favorites.length === 0
            ? 'Pin a market with the star to keep it here.'
            : 'No instruments match that search.'}
        </p>
      )}

      <div
        className="watch__scroll"
        ref={scrollRef}
        style={{ height: Math.min(totalHeight, VIEWPORT) }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            focusRow(1)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            focusRow(-1)
          }
        }}
      >
        <div style={{ height: windowed.length > 0 ? windowed[0].top : 0 }} />
        {windowed.map(({ entry }) => {
          if (entry.kind === 'header') {
            return (
              <div key={`header-${entry.cls}`} className="watch__label">
                {entry.cls} <span>{entry.total}</span>
              </div>
            )
          }
          const ins = entry.ins
          const chg = changePct(ins)
          return (
            <div
              key={ins.symbol}
              className={selected === ins.symbol ? 'row is-active' : 'row'}
              data-symbol={ins.symbol}
            >
              <button
                className="row__main"
                onClick={() => onSelect(ins.symbol)}
                aria-current={selected === ins.symbol}
              >
                <span className="row__id">
                  <span className="row__sym">{ins.symbol}</span>
                  <span className="row__name">{ins.name}</span>
                </span>
                <Sparkline
                  data={ins.history.slice(-40)}
                  color={chg === null ? '#8ea09a' : chg >= 0 ? '#00c46a' : '#ff4d5e'}
                  synthetic={!ins.historyVerified}
                />
                <span className="row__nums">
                  <span className="row__price">{price(ins.price, ins.dp)}</span>
                  {chg === null ? (
                    <span className="row__chg" title="No provider previous close yet">
                      —
                    </span>
                  ) : (
                    <span className={chg >= 0 ? 'row__chg up' : 'row__chg down'}>
                      {chg >= 0 ? '▲' : '▼'} {signedPct(chg)}
                    </span>
                  )}
                </span>
              </button>
              <button
                className={favoriteSet.has(ins.symbol) ? 'row__star is-on' : 'row__star'}
                type="button"
                aria-label={`${favoriteSet.has(ins.symbol) ? 'Unpin' : 'Pin'} ${ins.symbol}`}
                aria-pressed={favoriteSet.has(ins.symbol)}
                onClick={() => onToggleFavorite(ins.symbol)}
              >
                ★
              </button>
            </div>
          )
        })}
        <div
          style={{
            height:
              windowed.length > 0
                ? Math.max(
                    0,
                    totalHeight -
                      (windowed[windowed.length - 1].top + windowed[windowed.length - 1].height),
                  )
                : 0,
          }}
        />
      </div>
    </div>
  )
}
