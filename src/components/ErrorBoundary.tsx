import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  componentStack: string
}

/** Keeps a render crash from leaving the operator with a blank terminal. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, componentStack: '' }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.setState({ componentStack: info.componentStack ?? '' })
    console.error('RAHADESK render failed', error)
  }

  render() {
    const { error, componentStack } = this.state
    if (!error) return this.props.children

    return (
      <div className="crash" role="alert">
        <section className="panel crash__panel">
          <header className="panel__head">
            <h1>RAHADESK hit an unexpected error</h1>
            <span className="panel__meta">Paper desk preserved</span>
          </header>
          <p>
            Your paper account is still saved in this browser. Reload to recover. If the desk keeps
            failing, open Setup after reloading and export a backup before resetting anything.
          </p>
          <pre className="crash__message">{error.message || 'Unknown render error'}</pre>
          <div className="crash__actions">
            <button className="mini-btn" type="button" onClick={() => window.location.reload()}>
              Reload RAHADESK
            </button>
            <button
              className="mini-btn mini-btn--quiet"
              type="button"
              onClick={() => this.setState({ error: null, componentStack: '' })}
            >
              Try this view again
            </button>
          </div>
          <details className="crash__details">
            <summary>Technical details</summary>
            <pre>{componentStack || error.stack || 'No component stack was captured.'}</pre>
          </details>
        </section>
      </div>
    )
  }
}
