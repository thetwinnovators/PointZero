// src/pointzero/views/auth/SignInView.jsx — the demo single sign-on page
// (user, 2026-12-04). Your work email picks a provider (or you pick one), then
// the hand-off is acted out: PointZero's .0 and the provider's shield, joined
// by a line a pulse runs along, while three steps tick off: redirect, verify,
// session. Then a welcome, and the app. No password, no real provider; the
// page says so.

import { lazy, Suspense, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, Check, ChevronDown, Globe, KeyRound, Lightbulb, Loader2, ShieldCheck, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { LogoLockup, LogoMark } from '../../design/components/Logo.jsx'
import { TechFrame } from '../../design/components/Frame.jsx'
import { DEMO_USER, PROVIDERS, ROLES, providerOf, providerForEmail, signIn } from '../../core/session.js'
import { ChoiceChips } from '../../design/components/Tag.jsx'
import { initials } from '../../core/team.js'

const LandingGrid = lazy(() => import('../../design/components/LandingGrid.jsx'))

const ICON = { okta: KeyRound, entra: Building2, google: Globe, saml: ShieldCheck }
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** The hand-off: the .0 mark, a line with a travelling pulse, a light bulb. */
// The right end is a light bulb that glows teal once connected (user, 2026-12-07).
function Handshake({ active, done }) {
  return (
    <div className="flex items-center gap-3" aria-hidden="true">
      <span className="inline-flex h-14 w-14 items-center justify-center rounded-md border border-page/30 bg-page/10">
        <LogoMark size={30} tone="light" />
      </span>
      <span className="relative h-0.5 flex-1 overflow-hidden bg-page/25">
        {active && <span className="pz-sso-pulse absolute inset-y-0 left-0 w-1/3 bg-action" />}
        {done && <span className="absolute inset-0 bg-signal" />}
      </span>
      <span className={`inline-flex h-14 w-14 items-center justify-center rounded-md border transition-colors duration-300 ${done ? 'border-signal bg-signal' : 'border-page/30 bg-page/10'}`}>
        <Lightbulb size={26} strokeWidth={1.75} className={`pz-bulb ${done ? 'pz-bulb-on' : ''}`} />
      </span>
    </div>
  )
}

export default function SignInView() {
  // Signing in always lands on the home page (user, 2026-12-04).
  const navigate = useNavigate()
  const [email, setEmail] = useState(DEMO_USER.email)
  const [provider, setProvider] = useState(null)   // chosen: the hand-off is running
  const [step, setStep] = useState(0)              // 0–3: steps done
  const [more, setMore] = useState(false)           // the provider list is folded away at first
  const [role, setRole] = useState('member')         // demo: sign in as a member or an admin
  const found = providerForEmail(email)
  const STEPS = provider ? [`Redirecting to ${provider.host}`, `Verifying ${DEMO_USER.name}`, 'Starting your session'] : []

  // The steps tick off, then the welcome, then the app.
  useEffect(() => {
    if (!provider) return undefined
    const ms = reduced() ? 150 : 750
    const t = step < 3 ? setTimeout(() => setStep((n) => n + 1), ms) : setTimeout(() => { navigate(role === 'admin' ? '/admin' : '/', { replace: true }); signIn(provider.id, email, role) }, reduced() ? 300 : 1300)
    return () => clearTimeout(t)
  }, [provider, step, email, role, navigate])

  const start = (p) => { setStep(0); setProvider(p) }
  const cancel = () => { setProvider(null); setStep(0) }
  const welcome = provider && step >= 3

  return (
    <TechFrame wide classic backdrop={<Suspense fallback={null}><LandingGrid className="absolute inset-0" /></Suspense>}>
      <main id="main" className="relative flex min-h-screen items-center justify-center px-4 py-10">
        <div className="grid w-full max-w-[980px] overflow-hidden rounded-md border border-line bg-page shadow-raised pg-md:grid-cols-[1fr_1.1fr]">
          {/* The brand side: who you are signing in to, and the hand-off. */}
          <section aria-label="PointZero" className="relative flex flex-col justify-between gap-10 bg-bar px-8 py-10 text-page">
            <LogoLockup height={34} tone="light" />
            <div className="flex flex-col gap-4">
              <p className="text-h2 font-semibold text-page">Start from zero.<br />Leave with a plan.</p>
            </div>
            <Handshake active={!!provider && !welcome} done={welcome} />
            <p className="text-caption font-normal text-page/70">Demo single sign-on. No password and no real provider: nothing leaves this computer.</p>
          </section>

          {/* The sign-in side. */}
          <section className="flex flex-col justify-center gap-6 px-8 py-10" aria-live="polite">
            {welcome ? (
              <div className="flex flex-col items-start gap-4">
                <span aria-hidden="true" className="inline-flex h-16 w-16 items-center justify-center rounded-pill border-2 border-primary bg-primary-tint text-h3 font-semibold text-primary">{initials(DEMO_USER.name)}</span>
                <h1 className="text-h2 text-heading">Welcome back, {DEMO_USER.name.split(' ')[0]}.</h1>
                <p className="text-body text-ink-soft">Signed in with {provider.label}. Opening your projects…</p>
              </div>
            ) : provider ? (
              <div className="flex flex-col gap-5">
                <h1 className="text-h2 text-heading">Signing in with {provider.label}</h1>
                <ol className="flex flex-col gap-3">
                  {STEPS.map((label, i) => (
                    <li key={label} className={`flex items-center gap-3 text-body ${i <= step ? 'text-ink' : 'text-ink-muted'}`}>
                      {i < step
                        ? <Check size={20} strokeWidth={2.25} className="text-build" aria-hidden="true" />
                        : i === step ? <Loader2 size={20} strokeWidth={2} className="animate-spin text-primary" aria-hidden="true" />
                          : <span aria-hidden="true" className="inline-block h-5 w-5 rounded-pill border border-line" />}
                      <span>{label}</span>
                      <span className="sr-only">{i < step ? '(done)' : i === step ? '(in progress)' : ''}</span>
                    </li>
                  ))}
                </ol>
                <div>
                  <Button pzId="auth.cancel" variant="tertiary" icon={X} onClick={cancel}>Cancel</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-2">
                  <h1 className="text-h2 text-heading">Sign in to PointZero</h1>
                </div>
                <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (found) start(found) }}>
                  <TextField pzId="auth.email" label="Work email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)}
                    hint={found ? `Your company signs in with ${found.label}.` : 'Enter your work email.'} />
                  {/* Demo only: an admin lands on the draft of the admin portal (user, 2026-12-09). */}
                  <div className="flex flex-col gap-1.5">
                    <span aria-hidden="true" className="text-body font-semibold text-heading">Sign in as</span>
                    <ChoiceChips pzId="auth.role" label="Sign in as" value={role} options={ROLES} onChange={setRole} />
                    <span className="text-caption font-normal text-ink-soft">
                      {role === 'admin' ? 'Opens the draft of the admin portal. A demo role: nothing is enforced yet.' : 'Works in projects as usual.'}
                    </span>
                  </div>
                  <Button pzId="auth.continue" variant="primary" type="submit" iconRight={ArrowRight} disabled={!found} className="w-full">
                    Continue with single sign-on
                  </Button>
                </form>
                {/* The providers fold away under the email (user, 2026-12-04: "collapse this section"). */}
                <div className="flex items-center gap-3">
                  <span aria-hidden="true" className="h-px flex-1 bg-line" />
                  <button type="button" data-pz-id="auth.providers.toggle" aria-expanded={more} aria-controls="sign-in-providers" onClick={() => setMore((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-caption font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                    Other providers
                    <ChevronDown size={16} strokeWidth={2} aria-hidden="true" className={`transition-transform duration-200 ease-out-soft ${more ? 'rotate-180' : ''}`} />
                  </button>
                  <span aria-hidden="true" className="h-px flex-1 bg-line" />
                </div>
                {more && <ul id="sign-in-providers" className="grid grid-cols-1 gap-2 pg-sm:grid-cols-2">
                  {PROVIDERS.map((p) => {
                    const Icon = ICON[p.id]
                    return (
                      <li key={p.id} className="flex">
                        <button type="button" data-pz-id="auth.provider" data-pz-entity-id={p.id} onClick={() => start(providerOf(p.id))}
                          className="flex w-full items-center gap-3 rounded-md border border-line bg-page px-4 py-3 text-left text-body font-semibold text-ink transition-[border-color,box-shadow] duration-150 ease-out-soft hover:border-primary hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                          <Icon size={20} strokeWidth={1.75} className="shrink-0 text-primary" aria-hidden="true" />{p.label}
                        </button>
                      </li>
                    )
                  })}
                </ul>}
                <p className="flex items-center gap-2 text-caption font-normal text-ink-soft">
                  <span aria-hidden="true" className="inline-flex h-6 w-6 items-center justify-center rounded-pill border-2 border-primary text-caption font-semibold leading-none text-heading">{initials(DEMO_USER.name).slice(0, 1)}</span>
                  Demo account: {DEMO_USER.name}, {DEMO_USER.email}
                </p>
              </>
            )}
          </section>
        </div>
      </main>
    </TechFrame>
  )
}
