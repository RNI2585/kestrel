import { useEffect, useMemo, useRef, useState } from 'react'
import type { Instrument } from '../market'

interface Props {
  instruments: Instrument[]
  selected: string
  favorites?: string[]
  onSelect: (symbol: string) => void
}

const MAX_RESULTS = 60
const NO_FAVORITES: string[] = []

/** Searchable chart picker: a full catalog would make a native select huge. */
export default function InstrumentPicker({
  instruments,
  selected,
  favorites = NO_FAVORITES,
  onSelect,
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const favoriteSet = useMemo(() => new Set(favorites), [favorites])
  const current = instruments.find((instrument) => instrument.symbol === selected)
  const needle = query.trim().toLowerCase()

  const results = useMemo(() => {
    const matches = needle
      ? instruments.filter(
          (instrument) =>
            instrument.symbol.toLowerCase().includes(needle) ||
            instrument.name.toLowerCase().includes(needle),
        )
      : instruments
    const matchScore = (instrument: Instrument) => {
      const symbol = instrument.symbol.toLowerCase()
      if (symbol === needle) return 0
      return symbol.startsWith(needle) ? 1 : 2
    }
    const sorted = [...matches].sort(
      (a, b) =>
        matchScore(a) - matchScore(b) ||
        Number(favoriteSet.has(b.symbol)) - Number(favoriteSet.has(a.symbol)) ||
        (a.catalogRank ?? 10_000) - (b.catalogRank ?? 10_000),
    )
    const top = sorted.slice(0, MAX_RESULTS)
    if (!needle && current && !top.some((instrument) => instrument.symbol === current.symbol)) {
      top.unshift(current)
    }
    return top
  }, [instruments, needle, favoriteSet, current])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const choose = (symbol: string) => {
    onSelect(symbol)
    setOpen(false)
    setQuery('')
  }

  const focusFirst = () => {
    listRef.current?.querySelector<HTMLButtonElement>('.chartpick__option')?.focus()
  }

  return (
    <div className="chartpick" ref={rootRef}>
      <button
        className="chartpick__button"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value)
          setQuery('')
        }}
      >
        <span>{current?.symbol ?? selected}</span>
        <i aria-hidden="true">▾</i>
      </button>
      {open && (
        <div
          className="chartpick__menu"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setOpen(false)
            }
          }}
        >
          <input
            className="chartpick__search"
            type="search"
            value={query}
            placeholder="Search symbol or name"
            aria-label="Search chart instruments"
            autoFocus
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                setOpen(false)
              } else if (event.key === 'ArrowDown') {
                event.preventDefault()
                focusFirst()
              }
            }}
          />
          <div className="chartpick__list" ref={listRef} role="listbox">
            {results.map((instrument) => (
              <button
                key={instrument.symbol}
                className="chartpick__option"
                type="button"
                role="option"
                aria-selected={instrument.symbol === selected}
                onClick={() => choose(instrument.symbol)}
              >
                <span className="chartpick__sym">{instrument.symbol}</span>
                <span className="chartpick__name">{instrument.name}</span>
                {favoriteSet.has(instrument.symbol) && <span className="chartpick__star">★</span>}
              </button>
            ))}
            {results.length === 0 && (
              <p className="chartpick__empty">No markets match that search.</p>
            )}
          </div>
          <p className="chartpick__hint">
            {needle ? `${results.length} shown` : 'Search the full market list'}
          </p>
        </div>
      )}
    </div>
  )
}
