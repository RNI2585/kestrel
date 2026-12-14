// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import InstrumentPicker from '../components/InstrumentPicker'
import type { Instrument } from '../market'

function make(symbol: string, name: string, cls: Instrument['cls']): Instrument {
  return {
    symbol,
    name,
    cls,
    dp: 2,
    price: 100,
    prevClose: 99,
    history: [100],
    vol: 0.001,
    base: 100,
  }
}

afterEach(cleanup)

describe('InstrumentPicker', () => {
  const instruments = [make('JPM', 'JPMorgan Chase', 'Stocks'), make('BTC', 'Bitcoin', 'Crypto')]

  it('searches the catalog and selects a market', () => {
    const onSelect = vi.fn()
    render(
      <InstrumentPicker
        instruments={instruments}
        selected="JPM"
        favorites={['BTC']}
        onSelect={onSelect}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /JPM/ }))
    fireEvent.change(screen.getByLabelText('Search chart instruments'), {
      target: { value: 'btc' },
    })
    fireEvent.click(screen.getByRole('option', { name: /BTC/ }))
    expect(onSelect).toHaveBeenCalledWith('BTC')
    expect(screen.queryByLabelText('Search chart instruments')).toBeNull()
  })

  it('puts an exact symbol match before a longer ticker', () => {
    render(
      <InstrumentPicker
        instruments={[
          make('JPMC', 'JPMorgan Chase notes', 'Stocks'),
          make('JPM', 'JPMorgan Chase', 'Stocks'),
        ]}
        selected="JPM"
        onSelect={() => {}}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /JPM/ }))
    fireEvent.change(screen.getByLabelText('Search chart instruments'), {
      target: { value: 'JPM' },
    })
    expect(screen.getAllByRole('option')[0].textContent).toContain('JPMJPMorgan Chase')
  })

  it('closes on Escape and explains an empty search', () => {
    render(<InstrumentPicker instruments={instruments} selected="JPM" onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /JPM/ }))
    const search = screen.getByLabelText('Search chart instruments')
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.getByText('No markets match that search.')).toBeTruthy()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(screen.queryByLabelText('Search chart instruments')).toBeNull()
  })
})
