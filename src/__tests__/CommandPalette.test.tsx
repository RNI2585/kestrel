/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CommandPalette, { type Command } from '../components/CommandPalette'

afterEach(cleanup)

const commands: Command[] = [
  { id: 'desk', label: 'Desk', hint: 'Chart & ticket', group: 'Go to', run: vi.fn() },
  { id: 'scan', label: 'Scan', hint: 'Ranked signals', group: 'Go to', run: vi.fn() },
  {
    id: 'reset',
    label: 'Reset day anchor',
    hint: 'Start a fresh risk day',
    group: 'Actions',
    run: vi.fn(),
  },
]

function renderPalette(open = true) {
  const onClose = vi.fn()
  render(<CommandPalette open={open} commands={commands} onClose={onClose} />)
  return { onClose }
}

describe('CommandPalette', () => {
  it('renders nothing while closed', () => {
    renderPalette(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('filters commands by label and hint', () => {
    renderPalette()
    fireEvent.change(screen.getByLabelText('Search commands'), { target: { value: 'signals' } })
    expect(screen.getByText('Scan')).toBeTruthy()
    expect(screen.queryByText('Desk')).toBeNull()
  })

  it('runs the active command with Enter and closes', () => {
    const { onClose } = renderPalette()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter' })
    expect(commands[0].run).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('moves the selection with arrow keys', () => {
    const { onClose } = renderPalette()
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'ArrowDown' })
    fireEvent.keyDown(dialog, { key: 'Enter' })
    expect(commands[1].run).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('closes on Escape', () => {
    const { onClose } = renderPalette()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
