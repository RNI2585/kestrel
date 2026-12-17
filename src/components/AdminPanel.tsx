import { useState } from 'react'
import {
  listLocalAccounts,
  removeLocalAccount,
  setLocalAccountRole,
  type AccountRole,
  type LocalAccountSummary,
} from '../auth'
import { oauthProviderStatuses, oauthRedirectUri } from '../oauth'
import type { Profile } from '../settings'

interface Props {
  profile: Profile
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

function roleLabel(role: AccountRole): string {
  return role === 'admin' ? 'Admin' : 'Trader'
}

export default function AdminPanel({ profile }: Props) {
  const [accounts, setAccounts] = useState<LocalAccountSummary[]>(() => listLocalAccounts())
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')
  const [confirmRemove, setConfirmRemove] = useState('')

  const refresh = () => setAccounts(listLocalAccounts())
  const admins = accounts.filter((account) => account.role === 'admin').length
  const oauth = oauthProviderStatuses()
  const ready = oauth.filter((provider) => provider.ready).length
  const redirectUri = oauthRedirectUri()

  const changeRole = (email: string, role: AccountRole) => {
    setNotice('')
    setProblem('')
    try {
      setLocalAccountRole(email, role)
      refresh()
      setNotice(`${email} is now ${roleLabel(role).toLowerCase()}.`)
    } catch (error) {
      setProblem(errorText(error))
    }
  }

  const remove = (email: string) => {
    setNotice('')
    setProblem('')
    if (email === profile.email) {
      setProblem('You cannot remove the desk you are signed in with.')
      return
    }
    if (confirmRemove !== email) {
      setConfirmRemove(email)
      setNotice(`Click Remove again to delete ${email}.`)
      return
    }
    try {
      removeLocalAccount(email)
      refresh()
      setConfirmRemove('')
      setNotice(`${email} was removed from this browser.`)
    } catch (error) {
      setProblem(errorText(error))
    }
  }

  const copyRedirect = async () => {
    setNotice('')
    setProblem('')
    try {
      await navigator.clipboard.writeText(redirectUri)
      setNotice('Redirect URI copied.')
    } catch {
      setProblem('Copy the redirect URI manually.')
    }
  }

  return (
    <div className="view admin">
      <div className="view__head">
        <div>
          <h1 className="view__title">Admin console</h1>
          <p className="view__sub">
            Local accounts, access roles and OAuth wiring for this browser.
          </p>
        </div>
        <span className="view__meta">
          {accounts.length} desk{accounts.length === 1 ? '' : 's'} · {admins} admin
        </span>
      </div>

      {(notice || problem) && (
        <p className={problem ? 'error' : 'admin__notice'} role={problem ? 'alert' : 'status'}>
          {problem || notice}
        </p>
      )}

      <div className="admin__grid">
        <section className="panel">
          <header className="panel__head">
            <h2>Current access</h2>
            <span className={`admin__role is-${profile.role === 'admin' ? 'admin' : 'trader'}`}>
              {profile.role === 'admin' ? 'Admin' : 'Trader'}
            </span>
          </header>
          <div className="admin__who">
            <strong>{profile.name}</strong>
            <span>{profile.email || 'No email on this profile'}</span>
          </div>
          <p className="admin__hint">
            Admin access is local to this browser. The first local password account becomes admin,
            and another admin can promote or demote desks below.
          </p>
        </section>

        <section className="panel">
          <header className="panel__head">
            <h2>OAuth wiring</h2>
            <span className="panel__meta">
              {ready}/{oauth.length} ready
            </span>
          </header>
          <p className="admin__hint">
            The buttons are wired now. Add a client ID and an exchange URL later; until both are
            present that provider keeps the local-profile fallback.
          </p>
          <div className="admin__providers">
            {oauth.map((provider) => {
              const invalid = Boolean(provider.clientId && provider.exchangeUrl && !provider.ready)
              return (
                <div
                  key={provider.provider}
                  className={`admin__provider ${provider.ready ? 'is-ready' : ''}`}
                >
                  <div className="admin__provider-head">
                    <strong>{provider.label}</strong>
                    <span>
                      {provider.ready ? 'Ready' : invalid ? 'Check HTTPS' : 'Local fallback'}
                    </span>
                  </div>
                  <dl>
                    <div>
                      <dt>Client ID</dt>
                      <dd>{provider.clientId ? 'Set' : 'Missing'}</dd>
                    </div>
                    <div>
                      <dt>Exchange URL</dt>
                      <dd>{provider.exchangeUrl ? 'Set' : 'Missing'}</dd>
                    </div>
                  </dl>
                </div>
              )
            })}
          </div>
          <div className="admin__redirect">
            <span>Redirect URI to register with each provider</span>
            <code>{redirectUri}</code>
            <button className="mini-btn mini-btn--quiet" onClick={() => void copyRedirect()}>
              Copy
            </button>
          </div>
          <p className="admin__hint">
            The exchange URL receives <code>POST {`{ provider, code, redirectUri }`}</code> and must
            return <code>{`{ name, email, role? }`}</code>. Keep the client secret on that server,
            never in a <code>VITE_*</code> value.
          </p>
        </section>
      </div>

      <section className="panel">
        <header className="panel__head">
          <h2>Local accounts</h2>
          <span className="panel__meta">
            {admins} admin · {accounts.length - admins} trader
          </span>
        </header>
        {accounts.length === 0 ? (
          <p className="admin__hint">
            No local password accounts yet. Create one from the sign-in page to bootstrap admin
            access.
          </p>
        ) : (
          <div className="admin__table-wrap">
            <table className="admin__table">
              <thead>
                <tr>
                  <th>Desk</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Created</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => {
                  const self = account.email === profile.email
                  return (
                    <tr key={account.email}>
                      <td>
                        {account.name}
                        {self && <span className="admin__self">You</span>}
                      </td>
                      <td>{account.email}</td>
                      <td>
                        <span className={`admin__role is-${account.role}`}>
                          {roleLabel(account.role)}
                        </span>
                      </td>
                      <td>
                        {new Date(account.createdAt).toLocaleDateString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="admin__actions">
                        <button
                          className="mini-btn mini-btn--quiet"
                          disabled={self || (account.role === 'admin' && admins <= 1)}
                          onClick={() =>
                            changeRole(account.email, account.role === 'admin' ? 'trader' : 'admin')
                          }
                        >
                          {account.role === 'admin' ? 'Make trader' : 'Make admin'}
                        </button>
                        <button
                          className="mini-btn mini-btn--quiet"
                          disabled={self}
                          onClick={() => remove(account.email)}
                        >
                          {confirmRemove === account.email ? 'Confirm remove' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="admin__hint">
          Add <code>VITE_ADMIN_EMAILS</code> as a comma-separated allowlist to force admin access
          for specific local emails. Removing an account deletes its local password and recovery
          hash; the paper desk data stays in this browser.
        </p>
      </section>
    </div>
  )
}
