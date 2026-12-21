import { useMemo, useState } from 'react'
import { STRATEGIES, type BotConfig, type StrategyId } from '../bot'
import {
  PAPER_CATEGORIES,
  PAPER_SOURCE,
  PAPER_STRATEGIES,
  type PaperStrategyStatus,
} from '../paperStrategies'

interface Props {
  bot: BotConfig
  onChange: (patch: Partial<BotConfig>) => void
}

type StatusFilter = PaperStrategyStatus | 'all'

const STATUS_LABEL: Record<PaperStrategyStatus, string> = {
  existing: 'Already in Rahadesk',
  implemented: 'New model',
  reference: 'Reference',
  excluded: 'Out of scope',
}

const PAGE_SIZE = 24

function sentence(text: string): string {
  const capitalized = text.charAt(0).toUpperCase() + text.slice(1)
  return /[.!?]$/.test(capitalized) ? capitalized : `${capitalized}.`
}

export default function PaperStrategyLibrary({ bot, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [visible, setVisible] = useState(PAGE_SIZE)

  const counts = useMemo(() => {
    const out: Record<PaperStrategyStatus, number> = {
      existing: 0,
      implemented: 0,
      reference: 0,
      excluded: 0,
    }
    for (const item of PAPER_STRATEGIES) out[item.status] += 1
    return out
  }, [])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return PAPER_STRATEGIES.filter((item) => {
      if (category !== 'All' && item.category !== category) return false
      if (status !== 'all' && item.status !== status) return false
      if (!needle) return true
      return (
        item.title.toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle) ||
        item.section.includes(needle)
      )
    })
  }, [category, query, status])

  const arm = (strategyId: StrategyId) => {
    onChange({ strategy: strategyId })
  }

  return (
    <section className="panel paper-library">
      <header className="panel__head">
        <h2>Paper strategy library</h2>
        <span className="panel__meta">{PAPER_STRATEGIES.length} headings · SSRN 3247865</span>
      </header>
      <p className="hint">
        Every strategy heading in {PAPER_SOURCE.authors}&rsquo; {PAPER_SOURCE.title} is listed here.{' '}
        {counts.existing + counts.implemented} are in the model book above; reference entries show
        the data or instrument support Rahadesk would need before they can trade.
      </p>
      <div className="paper-library__stats" aria-label="Paper strategy coverage">
        <span>
          <strong>{counts.existing}</strong> already here
        </span>
        <span>
          <strong>{counts.implemented}</strong> new models
        </span>
        <span>
          <strong>{counts.reference}</strong> reference
        </span>
        <span>
          <strong>{counts.excluded}</strong> out of scope
        </span>
      </div>
      <button
        className="link-btn link-btn--block"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? 'Close the paper library' : 'Browse every paper strategy'}
      </button>

      {open && (
        <>
          <div className="paper-library__filters">
            <label className="field">
              <span>Search</span>
              <input
                type="search"
                value={query}
                placeholder="Title, section or category"
                onChange={(event) => {
                  setQuery(event.target.value)
                  setVisible(PAGE_SIZE)
                }}
              />
            </label>
            <label className="field">
              <span>Category</span>
              <select
                value={category}
                onChange={(event) => {
                  setCategory(event.target.value)
                  setVisible(PAGE_SIZE)
                }}
              >
                <option value="All">All categories</option>
                {PAPER_CATEGORIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Status</span>
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as StatusFilter)
                  setVisible(PAGE_SIZE)
                }}
              >
                <option value="all">All statuses</option>
                <option value="existing">Already in Rahadesk</option>
                <option value="implemented">New models</option>
                <option value="reference">Reference</option>
                <option value="excluded">Out of scope</option>
              </select>
            </label>
          </div>

          <p className="hint" aria-live="polite">
            Showing {Math.min(visible, filtered.length)} of {filtered.length} matching strategies.
            Source:{' '}
            <a href={PAPER_SOURCE.url} target="_blank" rel="noreferrer">
              {PAPER_SOURCE.title}
            </a>
            .
          </p>

          <div className="paper-library__grid">
            {filtered.slice(0, visible).map((item) => {
              const model = item.strategyId
                ? STRATEGIES.find((strategy) => strategy.id === item.strategyId)
                : null
              const armed = item.strategyId !== undefined && bot.strategy === item.strategyId
              return (
                <article
                  key={`${item.section}-${item.title}`}
                  className={`paper-card paper-card--${item.status}`}
                >
                  <div className="paper-card__top">
                    <span>§{item.section}</span>
                    <span>{item.category}</span>
                    <span className="paper-card__status">{STATUS_LABEL[item.status]}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{sentence(item.note)}</p>
                  {item.strategyId && model && (
                    <div className="paper-card__foot">
                      <span>{model.name}</span>
                      <button
                        type="button"
                        className={armed ? 'mini-btn mini-btn--on' : 'mini-btn'}
                        disabled={armed}
                        onClick={() => arm(item.strategyId!)}
                      >
                        {armed ? 'Armed' : 'Arm'}
                      </button>
                    </div>
                  )}
                </article>
              )
            })}
          </div>

          {filtered.length > visible && (
            <button
              className="link-btn link-btn--block"
              type="button"
              onClick={() => setVisible((value) => value + PAGE_SIZE)}
            >
              Show {Math.min(PAGE_SIZE, filtered.length - visible)} more
            </button>
          )}
        </>
      )}
    </section>
  )
}
