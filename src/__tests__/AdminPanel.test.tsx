/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerLocalAccount } from '../auth'
import AdminPanel from '../components/AdminPanel'
import type { Profile } from '../settings'

class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(key: string) {
    return this.map.get(key) ?? null
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.map.delete(key)
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
}

const profile: Profile = {
  name: 'Alex',
  email: 'alex@example.com',
  since: 1_000,
  provider: 'password',
  role: 'admin',
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', new MemoryStorage())
  await registerLocalAccount({
    name: 'Alex',
    email: 'alex@example.com',
    password: 'long enough',
  })
  await registerLocalAccount({
    name: 'Sam',
    email: 'sam@example.com',
    password: 'long enough',
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the admin console', () => {
  it('lists local accounts and promotes a trader', async () => {
    render(<AdminPanel profile={profile} />)

    expect(screen.getByRole('heading', { name: 'Admin console' })).toBeTruthy()
    const table = screen.getByRole('table')
    expect(within(table).getByText('alex@example.com')).toBeTruthy()
    expect(within(table).getByText('sam@example.com')).toBeTruthy()

    const samRow = within(table).getByText('Sam').closest('tr')!
    fireEvent.click(within(samRow).getByRole('button', { name: 'Make admin' }))

    await waitFor(() => expect(within(samRow).getByText('Admin')).toBeTruthy())
    expect(screen.getByText('sam@example.com is now admin.')).toBeTruthy()
  })

  it('removes another account after confirmation', async () => {
    render(<AdminPanel profile={profile} />)

    const table = screen.getByRole('table')
    const samRow = within(table).getByText('Sam').closest('tr')!
    fireEvent.click(within(samRow).getByRole('button', { name: 'Remove' }))
    expect(screen.getByText('Click Remove again to delete sam@example.com.')).toBeTruthy()
    fireEvent.click(within(samRow).getByRole('button', { name: 'Confirm remove' }))

    await waitFor(() => expect(screen.queryByText('sam@example.com')).toBeNull())
  })

  it('does not allow removing the signed-in account', () => {
    render(<AdminPanel profile={profile} />)

    const table = screen.getByRole('table')
    const alexRow = within(table).getByText('Alex').closest('tr')!
    expect(
      (within(alexRow).getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled,
    ).toBe(true)
    expect(
      (within(alexRow).getByRole('button', { name: 'Make trader' }) as HTMLButtonElement).disabled,
    ).toBe(true)
  })

  it('shows OAuth readiness and the redirect URI', () => {
    render(<AdminPanel profile={profile} />)

    expect(screen.getAllByText('Local fallback')).toHaveLength(3)
    expect(screen.getByText('Redirect URI to register with each provider')).toBeTruthy()
    expect(screen.getByText('VITE_ADMIN_EMAILS')).toBeTruthy()
  })
})
