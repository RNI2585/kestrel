/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ErrorBoundary from '../components/ErrorBoundary'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Boom(): never {
  throw new Error('render exploded')
}

describe('ErrorBoundary', () => {
  it('renders children when nothing fails', () => {
    render(
      <ErrorBoundary>
        <p>desk is fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('desk is fine')).toBeTruthy()
  })

  it('keeps the operator oriented after a render crash', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const silence = (event: ErrorEvent) => event.preventDefault()
    window.addEventListener('error', silence)
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    )
    window.removeEventListener('error', silence)
    expect(screen.getByRole('heading', { name: 'RAHADESK hit an unexpected error' })).toBeTruthy()
    expect(screen.getByText('render exploded')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload RAHADESK' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try this view again' })).toBeTruthy()
    expect(screen.getByText('Technical details')).toBeTruthy()
  })
})
