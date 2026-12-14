import { useEffect, useMemo, useRef, useState } from 'react'

export interface Command {
  id: string
  label: string
  hint: string
  group: string
  run: () => void
}

interface Props {
  open: boolean
  commands: Command[]
  onClose: () => void
}

/** Keyboard-first navigation for the terminal. Cmd/Ctrl+K opens it. */
export default function CommandPalette({ open, commands, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return commands
    return commands.filter((command) =>
      `${command.label} ${command.hint} ${command.group}`.toLowerCase().includes(needle),
    )
  }, [commands, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    const id = window.setTimeout(() => inputRef.current?.focus(), 0)
    return () => window.clearTimeout(id)
  }, [open])

  useEffect(() => {
    setActive(0)
  }, [query])

  if (!open) return null

  const run = (command: Command | undefined) => {
    if (!command) return
    command.run()
    onClose()
  }

  return (
    <div
      className="palette"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="palette__box"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
            return
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setActive((current) => (results.length ? (current + 1) % results.length : 0))
            return
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setActive((current) =>
              results.length ? (current - 1 + results.length) % results.length : 0,
            )
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            run(results[active])
          }
        }}
      >
        <div className="palette__search">
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <circle
              cx="10.5"
              cy="10.5"
              r="6.2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
            />
            <path d="m15.2 15.2 4.1 4.1" stroke="currentColor" strokeWidth="1.7" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Jump to a view or run an action"
            aria-label="Search commands"
            spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>

        <div className="palette__results" role="listbox" aria-label="Commands">
          {results.length === 0 ? (
            <p className="palette__empty">No command matches “{query}”.</p>
          ) : (
            results.map((command, index) => (
              <button
                key={command.id}
                className={`palette__item${index === active ? ' is-active' : ''}`}
                role="option"
                aria-selected={index === active}
                onMouseEnter={() => setActive(index)}
                onClick={() => run(command)}
              >
                <span className="palette__group">{command.group}</span>
                <span className="palette__label">{command.label}</span>
                <span className="palette__hint">{command.hint}</span>
              </button>
            ))
          )}
        </div>

        <footer className="palette__foot">
          <span>↑↓ navigate</span>
          <span>↵ run</span>
          <span>esc close</span>
        </footer>
      </div>
    </div>
  )
}
