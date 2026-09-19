// src/mcp/components/GithubTokenInput.jsx
//
// Saving the GitHub token.
//
// ── Why this writes to connections.json and not to localStorage ──────────────
//
// The daemon is what would use this, not the browser. It reads
// ~/.flowagent/connections.json, so that is where the token has to land — a
// token saved in the browser would leave this card showing Connected while the
// daemon reported it unconfigured.
//
// ── Fine-grained, not classic, and the difference is not cosmetic ────────────
//
// A classic token cannot express "read this private repository and nothing
// else". Its `repo` scope is read AND write, across every repository the
// account can see. So a classic token minted for read-only work is, in fact, a
// token that can push to everything — and the copy below says that rather than
// leaving somebody to find out.
//
// ── What this does not turn on ───────────────────────────────────────────────
//
// Nothing in FlowAgent reads or writes a repository today. This stores a
// credential and lets the daemon verify it. Anything built on top has to say so
// at the time.

import { useEffect, useState } from 'react'
import { Key, ExternalLink, Check, AlertTriangle } from 'lucide-react'
import { announceConnectionsChanged } from '../../lib/connectionsSync.js'
import { fetchConnectionStatuses } from '../services/connectionStatusApi.js'

/**
 * Whether the token even has the right shape.
 *
 * Checked before GitHub is asked, because GitHub's answer to a token missing
 * its last character is 401 - the same answer it gives for a revoked one. A
 * fine-grained token is 93 characters and a truncated paste is off by one or
 * two, which is invisible in a password field and indistinguishable from a
 * credential problem once it reaches the API.
 *
 * Warns rather than blocks. GitHub can mint shapes this does not know about,
 * and refusing to save a token that would have worked is the worse failure.
 */
export function shapeWarning(token) {
  const t = String(token ?? '')
  if (!t) return null
  if (t !== t.trim()) return 'There is whitespace around this token; it will be trimmed.'

  const fine = /^github_pat_([A-Za-z0-9]+)_([A-Za-z0-9]+)$/.exec(t)
  if (fine) {
    if (fine[1].length === 22 && fine[2].length === 59) return null
    return 'This looks like a fine-grained token, but GitHub issues them at 93 characters and this '
      + `is ${t.length}. Copy it again \u2014 the end is the easy part to miss, and a token short by `
      + 'one character fails exactly like a revoked one.'
  }
  if (/^ghp_[A-Za-z0-9]{36}$/.test(t)) return null
  if (/^ghp_/.test(t)) {
    return 'This looks like a classic token, but GitHub issues them at 40 characters and this is '
      + `${t.length}.`
  }
  if (/^github_pat_/.test(t)) {
    return 'This starts like a fine-grained token but is not shaped like one. Check that the whole '
      + 'value was copied.'
  }

  // ── A prefix that is NEARLY right is the one that costs an afternoon ────────
  //
  // A real paste arrived as `git_pat_11B…` at 90 characters: the three letters
  // of "hub" were lost from the front. Nothing above matched it, so it saved
  // silently over a working credential and GitHub answered 401 — which reads as
  // "the token you just made was revoked", and sends somebody to make another.
  //
  // So a value that is recognisably a mangled GitHub token is named precisely,
  // and anything unrecognisable is refused rather than passed through as fine.
  if (/_pat_/.test(t) && !/^github_pat_/.test(t)) {
    const head = t.slice(0, t.indexOf('_pat_'))
    const missing = 'github'.startsWith(head) ? 'github'.slice(head.length) : ''
    const named = missing
      ? `The characters "${missing}" are missing from the front — `
      : ''
    return `This begins "${head}_pat_" and a fine-grained token begins "github_pat_". ${named}`
      + 'the copy lost part of the start. Select the whole value and paste it again.'
  }
  if (/^gh[opsur]_/.test(t)) {
    return 'This is a GitHub token of a kind this connection does not use. A fine-grained personal '
      + 'access token, beginning "github_pat_", is what it needs.'
  }
  return 'This does not look like a GitHub token. They begin "github_pat_" (fine-grained) or "ghp_" '
    + '(classic), and this begins something else — so it would be refused, and saving it would '
    + 'replace whatever is stored now.'
}

/** Whether the shape is wrong enough to refuse the save.
 *
 *  The cost of storing a malformed token is not a failed check — it is that the
 *  store merges over whatever was there, so a bad paste destroys a working
 *  credential and the 401 that follows describes the wrong thing. A warning
 *  that can be clicked past is not enough for that. */
export function isUnusable(token) {
  const t = String(token ?? '').trim()
  if (!t) return false
  if (/^github_pat_[A-Za-z0-9]{22}_[A-Za-z0-9]{59}$/.test(t)) return false
  if (/^ghp_[A-Za-z0-9]{36}$/.test(t)) return false
  return true
}

export function GithubTokenInput({ onSaved }) {
  const [token, setToken] = useState('')
  const [repos, setRepos] = useState('')
  const [allowWrite, setAllowWrite] = useState(false)
  const [show, setShow] = useState(false)
  const [hasToken, setHasToken] = useState(false)
  const [busy, setBusy] = useState(false)
  /** What GitHub said, after the save. Null until something has been tried. */
  const [result, setResult] = useState(null)

  const warning = shapeWarning(token)

  // The stored token is never read back into the field. GitHub shows it once at
  // creation and stores only a hash; putting a value here would suggest it can
  // be recovered, and it cannot.
  useEffect(() => {
    let alive = true
    fetch('/api/connections')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((d) => {
        if (!alive) return
        const e = d?.github
        if (!e) return
        setHasToken(Boolean(e.token))
        if (Array.isArray(e.repos)) setRepos(e.repos.join(', '))
        setAllowWrite(e.allowWrite === true)
      })
    return () => { alive = false }
  }, [])

  /**
   * Save, then ask GitHub whether it works, and say which.
   *
   * The first version reported "Saved" and closed the modal whatever happened
   * next, so pasting a token GitHub refuses looked identical to pasting one
   * that works - from the outside, nothing happened at all. Writing a string to
   * a file is not the outcome anybody wanted; being able to reach GitHub is.
   */
  async function save() {
    setBusy(true)
    setResult(null)
    try {
      // ── A blank box means "keep the current one", and used to mean "erase it"
      //
      // The store merges what it is sent over what it holds, so sending an
      // empty token overwrote a working credential with nothing — while the
      // placeholder promised the opposite. The re-check then failed, and the
      // message read as "the token you just made was refused" when what had
      // happened was that the good one had just been deleted.
      //
      // So the key is omitted entirely when the box is empty. Omission is the
      // only thing a merge treats as "leave it alone".
      const typed = token.trim()

      // Refused here rather than sent, because sending it replaces whatever is
      // stored: a mistyped paste would cost the working credential as well as
      // the attempt.
      if (typed && isUnusable(typed)) {
        setResult({
          ok: false,
          message: `${shapeWarning(typed)} Nothing was saved, so the stored token is untouched.`,
        })
        return
      }

      const w = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          github: {
            ...(typed ? { token: typed } : {}),
            repos: repos.split(',').map((r) => r.trim()).filter(Boolean),
            // A real boolean rather than an omission, so turning it back off
            // actually turns it off.
            allowWrite: Boolean(allowWrite),
          },
        }),
      })
      if (!w.ok) {
        setResult({ ok: false, message: `The credential store refused the write (${w.status}).` })
        return
      }

      setHasToken(true)
      setToken('')
      // Without this the card that opened this modal keeps showing the state it
      // had before the save - on screen, indistinguishable from a token that
      // does not work.
      announceConnectionsChanged()

      // Fresh, because the daemon caches its checks and a verdict on the token
      // you just replaced is a verdict on the wrong token.
      const rows = await fetchConnectionStatuses({ fresh: true })
      const gh = rows?.find((r) => r.type === 'github')
      if (!gh) {
        setResult({
          ok: false,
          message: 'Saved, but the daemon could not be asked whether it works. The token is stored; '
            + 'its state is unknown.',
        })
        return
      }

      // Say WHICH token was checked. A refusal after a blank submit is a
      // verdict on the stored credential, and reading it as a verdict on one
      // just created sends somebody to regenerate a token that was never the
      // problem.
      setResult({
        ok: gh.state === 'connected',
        message: gh.state === 'connected' || typed
          ? gh.detail
          : `${gh.detail} This checked the token already stored — the box was empty, so nothing `
            + 'new was saved. Paste the new one to replace it.',
      })
      // Only a working token closes the modal. Closing over a refusal is how
      // the refusal went unread.
      if (gh.state === 'connected') setTimeout(() => onSaved?.(), 2200)
    } catch (e) {
      setResult({ ok: false, message: `The save itself failed: ${e?.message ?? e}` })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="mt-4 space-y-3 rounded-lg border px-4 py-4"
      style={{ background: 'rgba(110,118,129,0.08)', borderColor: 'rgba(139,148,158,0.24)' }}
    >
      <div className="flex items-center gap-2">
        <Key size={12} className="flex-shrink-0 text-white/60" />
        <span className="text-[12px] font-semibold text-white/75">
          {hasToken ? 'A token is stored — paste a new one to rotate' : 'Paste the access token'}
        </span>
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            type={show ? 'text' : 'password'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={hasToken ? 'New token (leave blank to keep the current one)…' : 'github_pat_… or ghp_…'}
            className="w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-2 pr-10
              font-mono text-[12px] text-white/75 placeholder-white/20 outline-none
              transition-colors focus:border-white/30"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-white/25
              transition-colors hover:text-white/55"
          >
            {show ? 'hide' : 'show'}
          </button>
        </div>
        <button
          onClick={save}
          disabled={busy || (!token.trim() && !hasToken)}
          className={`flex-shrink-0 rounded-lg border px-4 py-2 text-[12px] font-semibold
            transition-all disabled:opacity-50 ${result?.ok
              ? 'border-teal-500/40 bg-teal-500/15 text-teal-300'
              : 'border-white/20 bg-white/[0.06] text-white/80 hover:bg-white/[0.12]'}`}
        >
          {busy ? 'Checking…' : result?.ok ? 'Working ✓' : 'Save and check'}
        </button>
      </div>

      {/* Caught before GitHub is asked, because GitHub's answer to a token
          missing its last character is the same 401 it gives for a revoked
          one - and one of those is a thirty-second fix. */}
      {warning && (
        <p className="flex items-start gap-2 rounded border border-amber-400/25 bg-amber-400/5
          px-2.5 py-2 text-[11px] leading-relaxed text-amber-200/80">
          <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
          <span>{warning}</span>
        </p>
      )}

      {/* What GitHub actually said. The point of the button. */}
      {result && (
        <div className={`flex items-start gap-2 rounded border px-2.5 py-2 text-[11px]
          leading-relaxed ${result.ok
            ? 'border-teal-400/25 bg-teal-400/5 text-teal-200/85'
            : 'border-amber-400/25 bg-amber-400/5 text-amber-200/85'}`}
        >
          {result.ok
            ? <Check size={12} className="mt-0.5 flex-shrink-0" />
            : <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />}
          <span>{result.message}</span>
        </div>
      )}

      <label className="block">
        <span className="text-[10px] uppercase tracking-wide text-white/30">
          Repositories (optional, comma separated)
        </span>
        <input
          value={repos}
          onChange={(e) => setRepos(e.target.value)}
          placeholder="DigitalKEL/houseofstyle, thetwinnovators/FM-AI"
          className="mt-1 w-full rounded-lg border border-white/[0.09] bg-white/[0.04] px-3 py-1.5
            font-mono text-[11px] text-white/70 placeholder-white/20 outline-none focus:border-white/30"
        />
        <span className="mt-1 block text-[11px] leading-relaxed text-white/30">
          A note to yourself, not a restriction. The real boundary is what you scoped the token to at
          GitHub, and nothing here can widen or narrow it.
        </span>
      </label>

      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={allowWrite}
          onChange={(e) => setAllowWrite(e.target.checked)}
          className="mt-0.5 accent-white/60"
        />
        <span className="text-[11px] leading-relaxed text-white/45">
          This token is allowed to write.{' '}
          <span className="text-white/30">
            Leave this off. Nothing in FlowAgent pushes commits, opens pull requests, or changes a
            repository today — this only records what you intended, so anything built later cannot
            assume it was granted.
          </span>
        </span>
      </label>

      {/* Shown where the decision is made, not buried in a doc. The rule is
          enforced in the daemon (writePolicy.ts) rather than requested here —
          this says what that enforcement will do, so turning the box on is not
          a bigger grant than it looks. */}
      {allowWrite && (
        <p className="rounded border border-amber-400/25 bg-amber-400/5 px-2.5 py-2 text-[11px]
          leading-relaxed text-amber-200/75">
          Even with this on, FlowAgent will never push to <code className="font-mono">main</code>,{' '}
          <code className="font-mono">master</code> or any other protected branch, and never to a
          branch it did not create. It works on a <code className="font-mono">flowagent/…</code>{' '}
          branch and a person merges it.
        </p>
      )}

      <p className="text-[11px] leading-relaxed text-white/30">
        Saved to <code className="font-mono text-white/45">~/.flowagent/connections.json</code>, which is
        where the daemon reads it. The card turns green only once the daemon has used the token and
        GitHub has answered — not because a value is present.
      </p>

      <a
        href="https://github.com/settings/personal-access-tokens"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-[11px] text-white/45 transition-colors
          hover:text-white/75"
      >
        Create a fine-grained token
        <ExternalLink size={10} />
      </a>
    </div>
  )
}
