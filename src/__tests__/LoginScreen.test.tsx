/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetRememberedEmail, registerLocalAccount } from '../auth'
import LoginScreen from '../components/LoginScreen'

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

beforeEach(() => {
  vi.stubGlobal('localStorage', new MemoryStorage())
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the Kestrel sign-in page', () => {
  it('shows the local account and social entry points', () => {
    render(<LoginScreen onSubmit={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'Sign in to your desk' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Sign in' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: 'Create account' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Google' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Apple' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'GitHub' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Continue as guest' })).toBeTruthy()
  })

  it('creates a local desk and shows the recovery code', async () => {
    const onSubmit = vi.fn()
    render(<LoginScreen onSubmit={onSubmit} />)

    fireEvent.click(screen.getByRole('tab', { name: 'Create account' }))
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Alex Mercer' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough' } })
    fireEvent.change(screen.getByLabelText('Confirm password'), {
      target: { value: 'long enough' },
    })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Create my desk' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Save your recovery code' })).toBeTruthy(),
    )
    expect(screen.getByText(/^KSTL-/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /I saved it/ }))

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Alex Mercer', email: 'alex@example.com', role: 'admin' }),
    )
  })

  it('signs in with the local password', async () => {
    await registerLocalAccount({
      name: 'Alex Mercer',
      email: 'alex@example.com',
      password: 'long enough',
    })
    forgetRememberedEmail()
    const onSubmit = vi.fn()
    render(<LoginScreen onSubmit={onSubmit} />)

    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.com' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough' } })
    fireEvent.click(screen.getByRole('button', { name: 'Open the terminal' }))

    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Alex Mercer', email: 'alex@example.com' }),
      ),
    )
  })

  it('resets a password with the recovery code', async () => {
    const account = await registerLocalAccount({
      name: 'Alex Mercer',
      email: 'alex@example.com',
      password: 'old password',
    })
    const onSubmit = vi.fn()
    render(<LoginScreen onSubmit={onSubmit} />)

    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find my desk' }))

    await waitFor(() => expect(screen.getByLabelText('Recovery code')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Recovery code'), {
      target: { value: account.recoveryCode },
    })
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'new password' },
    })
    fireEvent.change(screen.getByLabelText('Confirm new password'), {
      target: { value: 'new password' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Update password' }))

    await waitFor(() =>
      expect(
        screen.getByText(
          'Password updated. Save this new recovery code; the old code no longer works.',
        ),
      ).toBeTruthy(),
    )
    expect(screen.getByRole('heading', { name: 'Save your recovery code' })).toBeTruthy()
    const rotated = screen.getByLabelText('Recovery code').textContent
    expect(rotated).toMatch(/^KSTL-/)
    expect(rotated).not.toBe(account.recoveryCode)
    fireEvent.click(screen.getByRole('button', { name: /I saved it/ }))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Alex Mercer', email: 'alex@example.com' }),
    )
  })

  it('creates a local profile from a social provider', () => {
    const onSubmit = vi.fn()
    render(<LoginScreen onSubmit={onSubmit} />)

    fireEvent.click(screen.getByRole('button', { name: 'Google' }))
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Google trader', provider: 'google', role: 'trader' }),
    )
  })
})
