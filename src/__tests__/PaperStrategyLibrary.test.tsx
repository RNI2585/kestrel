/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PaperStrategyLibrary from '../components/PaperStrategyLibrary'
import { DEFAULT_BOT } from '../bot'

afterEach(cleanup)

describe('paper strategy library', () => {
  it('opens the full catalog and filters it', () => {
    render(<PaperStrategyLibrary bot={DEFAULT_BOT} onChange={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'Paper strategy library' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Browse every paper strategy' }))
    expect(screen.getByText('Covered call')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'covered call' } })
    expect(screen.getByText('Covered call')).toBeTruthy()
    expect(screen.queryByText('Loan sharking')).toBeNull()

    fireEvent.change(screen.getByLabelText('Search'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'implemented' } })
    expect(screen.getByText('Price-momentum')).toBeTruthy()
  })

  it('arms a newly implemented paper model', () => {
    const onChange = vi.fn()
    render(<PaperStrategyLibrary bot={DEFAULT_BOT} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Browse every paper strategy' }))
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'implemented' } })

    const card = screen.getByText('Price-momentum').closest('article')
    expect(card).toBeTruthy()
    fireEvent.click(card!.querySelector('button')!)

    expect(onChange).toHaveBeenCalledWith({ strategy: 'pricemom' })
  })
})
