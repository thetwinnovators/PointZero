import React from 'react'
import { AlertTriangle, RefreshCw, ArrowLeft } from 'lucide-react'

/**
 * Catches uncaught errors in any child route view and renders a recoverable
 * error card instead of letting the exception blank the whole app.
 *
 * - In dev (import.meta.env.DEV), shows the full stack trace inline so you
 *   don't need DevTools open to diagnose.
 * - In prod, shows a clean apology + Retry + Back buttons.
 * - Resets when the route key changes (pass `resetKey` prop equal to the
 *   route path or item id).
 */
export default class RouteErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null, info: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    // Persist the last crash so post-mortem inspection works even after
    // the user clicks Retry and the in-memory state resets.
    try {
      sessionStorage.setItem(
        'fm_last_crash',
        JSON.stringify({
          message: error?.message ?? String(error),
          stack: error?.stack ?? null,
          componentStack: info?.componentStack ?? null,
          at: new Date().toISOString(),
          route: window.location.hash || window.location.pathname,
        })
      )
    } catch {
      /* sessionStorage may be unavailable in some sandboxed contexts */
    }
    this.setState({ info })
    // Surface in console too — once, not in a render loop.
    // eslint-disable-next-line no-console
    console.error('[RouteErrorBoundary]', error, info)
  }

  componentDidUpdate(prevProps) {
    // Reset the boundary when the route key changes so navigating to a
    // different idea (or any other route) re-attempts to render.
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null, info: null })
    }
  }

  handleRetry = () => {
    this.setState({ error: null, info: null })
  }

  handleBack = () => {
    if (window.history.length > 1) {
      window.history.back()
    } else {
      window.location.hash = '#/'
    }
  }

  render() {
    if (!this.state.error) return this.props.children

    const isDev = import.meta.env.DEV
    const err = this.state.error

    return (
      <div className="min-h-[50vh] flex items-start justify-center p-8">
        <div className="max-w-2xl w-full rounded-2xl border border-red-500/30 bg-red-500/5 backdrop-blur-xl p-6">
          <div className="flex items-start gap-3 mb-4">
            <AlertTriangle className="text-red-400 mt-1 flex-shrink-0" size={24} />
            <div>
              <h2 className="text-lg font-semibold text-white">
                Something went wrong on this page
              </h2>
              <p className="text-sm text-white/60 mt-1">
                The rest of the app is still fine. You can retry this view or go back.
              </p>
            </div>
          </div>

          {isDev && (
            <details open className="mb-4">
              <summary className="cursor-pointer text-xs uppercase tracking-wider text-white/40 mb-2">
                Error detail (dev only)
              </summary>
              <div className="rounded-lg bg-black/40 border border-white/10 p-3 mt-2 font-mono text-xs text-red-300 overflow-auto max-h-64">
                <div className="font-semibold mb-2">{err?.message ?? String(err)}</div>
                {err?.stack && (
                  <pre className="whitespace-pre-wrap text-white/50 text-[11px]">
                    {err.stack}
                  </pre>
                )}
                {this.state.info?.componentStack && (
                  <pre className="whitespace-pre-wrap text-white/40 text-[11px] mt-3 pt-3 border-t border-white/10">
                    {this.state.info.componentStack}
                  </pre>
                )}
              </div>
            </details>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm transition"
            >
              <RefreshCw size={14} />
              Retry
            </button>
            <button
              type="button"
              onClick={this.handleBack}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/80 text-sm transition"
            >
              <ArrowLeft size={14} />
              Go back
            </button>
          </div>
        </div>
      </div>
    )
  }
}
