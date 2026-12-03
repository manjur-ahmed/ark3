import { ArrowLeft, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react'
import { CardInput, Logo, PaintedPanel, SplitCard } from '../components/SplitCard'
import { useId, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { api, DASHBOARD_ENABLED } from '../lib/api'
import { useAction } from '../lib/hooks'
import { useSession } from '../lib/session'
import { CONTACT_EMAIL } from '../lib/site'

/* ------------------------------------------------------------------ */
/* Layout: a single centred card on the plain app background            */
/* ------------------------------------------------------------------ */

function AuthCard({ title, subtitle, children }: { title: string; subtitle: ReactNode; children: ReactNode }) {
  return (
    <div className="theme-brand relative flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <div className="specks pointer-events-none absolute inset-0 opacity-50" aria-hidden />
      <Link to="/" className="absolute top-5 left-5 inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> ark3.io
      </Link>
      <main className="relative w-full max-w-[26rem] rounded-2xl border border-line bg-surface px-6 py-10 shadow-2xl shadow-black/50 sm:px-10">
        <Link to="/" aria-label="ark3 home" className="mx-auto flex w-fit items-center gap-2.5">
          <svg viewBox="0 0 32 32" className="size-10" aria-hidden>
            <rect width="32" height="32" rx="8" fill="var(--accent)" />
            <path d="M8 22 16 8l8 14" fill="none" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M11.5 17h9" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <span className="text-3xl font-bold tracking-tight">ark3</span>
        </Link>
        <h1 className="font-display mt-8 text-center text-4xl">{title}</h1>
        <p className="mx-auto mt-3 max-w-xs text-center text-sm leading-relaxed text-ink-2">{subtitle}</p>
        <div className="mt-8">{children}</div>
      </main>
    </div>
  )
}

/** Outlined input whose label floats onto the border when focused or filled. */
function FloatingInput({ label, trailing, ...props }: ComponentProps<'input'> & { label: string; trailing?: ReactNode }) {
  const id = useId()
  return (
    <div className="group relative">
      <input
        id={id}
        placeholder=" "
        {...props}
        className={`peer h-14 w-full rounded-lg border border-line bg-surface px-4 pt-1 text-[15px] text-ink outline-none focus-visible:outline-none transition focus:border-accent focus:ring-1 focus:ring-accent ${trailing ? 'pr-12' : ''}`}
      />
      <label
        htmlFor={id}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 bg-surface px-1 text-[15px] text-ink-3 transition-all peer-focus:top-0 peer-focus:text-xs peer-focus:text-accent peer-[:not(:placeholder-shown)]:top-0 peer-[:not(:placeholder-shown)]:text-xs"
      >
        {label}
        {props.required && <span aria-hidden>*</span>}
      </label>
      {trailing && <div className="absolute top-1/2 right-3 -translate-y-1/2">{trailing}</div>}
    </div>
  )
}

function PrimaryButton({ pending, children }: { pending: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-accent text-[15px] font-medium text-accent-ink transition hover:brightness-110 disabled:opacity-60"
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ */
/* Sign in / sign up                                                    */
/* ------------------------------------------------------------------ */

export function SignIn({ mode }: { mode: 'signin' | 'signup' }) {
  // Registration is the first onboarding page, so it uses the onboarding card.
  if (mode === 'signup' && DASHBOARD_ENABLED) return <Register />
  return <SignInForm mode={mode} />
}

/* ------------------------------------------------------------------ */
/* Register (onboarding step 1)                                         */
/* ------------------------------------------------------------------ */

function Register() {
  const { me, refresh } = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [registered, setRegistered] = useState(false)
  const action = useAction()

  if (me) return <Navigate to={registered ? '/onboarding' : '/app'} replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const result = await action.run(() => api.post('/auth/signup', { email, password }))
    if (!result) return
    setRegistered(true)
    await refresh()
  }

  return (
    <SplitCard
      left={
        <>
          <div className="flex items-center justify-between gap-4">
            <Logo />
            <Link to="/signin" className="text-sm text-ink-2 underline underline-offset-4 hover:text-ink">
              Sign in
            </Link>
          </div>
          <h1 className="font-display mt-10 text-3xl leading-tight sm:text-[2.5rem]">Create your workspace</h1>
          <p className="mt-3 max-w-md leading-relaxed text-ink-2">
            Route the data APIs you already pay for through one stable endpoint, using your own keys.
          </p>
          <form onSubmit={submit} className="mt-8 flex flex-1 flex-col">
            <div className="space-y-5">
              <CardInput
                label="Email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <CardInput
                label="Password"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={10}
                hint="At least 10 characters."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                trailing={
                  <button type="button" onClick={() => setShow(!show)} className="rounded p-1.5 text-ink-3 hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                  </button>
                }
              />
            </div>
            {action.error && (
              <p role="alert" className="mt-5 rounded-lg border border-bad/40 bg-bad/5 px-3 py-2 text-sm text-bad">
                {action.error}
              </p>
            )}
            <div className="min-h-8 flex-1" />
            <button
              type="submit"
              disabled={action.pending}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-ink text-[15px] font-medium text-surface transition hover:bg-ink/85 disabled:opacity-60"
            >
              {action.pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Create workspace <ArrowRight className="size-4" aria-hidden />
            </button>
            <p className="mt-3 text-sm text-ink-3">Next, you’ll connect the marketplaces you already use.</p>
          </form>
        </>
      }
      right={
        <PaintedPanel>
          <p className="text-xs font-medium tracking-[0.18em] text-white/70 uppercase">Why ark3</p>
          <p className="font-display mt-4 text-3xl leading-[1.15] sm:text-[2.1rem]">
            The best API on a marketplace changes. Your code shouldn’t have to.
          </p>
          <ul className="mt-6 space-y-2.5 text-[15px] text-white/85">
            <li>Your keys, your subscriptions. We only route.</li>
            <li>One endpoint, with every provider behind it.</li>
            <li>When one goes down, the next one answers.</li>
          </ul>
        </PaintedPanel>
      }
    />
  )
}

/* ------------------------------------------------------------------ */
/* Sign in (and the private-beta notice when the dashboard is off)      */
/* ------------------------------------------------------------------ */

function SignInForm({ mode }: { mode: 'signin' | 'signup' }) {
  const { me, refresh } = useSession()
  const [step, setStep] = useState<'email' | 'password'>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  // Where to go once the session exists: new workspaces start onboarding.
  const [destination, setDestination] = useState<string | null>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const action = useAction()
  const signup = mode === 'signup'

  if (!DASHBOARD_ENABLED) {
    return (
      <AuthCard title="Private beta" subtitle="The ark3 dashboard is open to pilot customers who already hold API subscriptions they want to route.">
        <a
          href={`mailto:${CONTACT_EMAIL}?subject=ark3%20pilot`}
          className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-accent text-[15px] font-medium text-accent-ink hover:brightness-110"
        >
          Request beta access
        </a>
        <p className="mt-4 text-center text-xs text-ink-3">Tell us which data APIs you use today. Sign-up opens here as the beta widens.</p>
      </AuthCard>
    )
  }
  if (destination && me) return <Navigate to={destination} replace />
  if (me && !destination) return <Navigate to="/app" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (step === 'email') {
      setStep('password')
      action.setError(null)
      setTimeout(() => passwordRef.current?.focus(), 0)
      return
    }
    const result = await action.run(() => api.post(signup ? '/auth/signup' : '/auth/login', { email, password }))
    if (!result) return
    setDestination(signup ? '/onboarding' : '/app')
    await refresh()
  }

  return (
    <AuthCard
      title={signup ? 'Create your workspace' : 'Welcome back'}
      subtitle={signup ? 'Route the data APIs you already pay for, with your own keys.' : 'Good to see you. Sign in to your workspace below.'}
    >
      <form onSubmit={submit} className="space-y-4" noValidate={false}>
        {step === 'email' ? (
          <FloatingInput label="Email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
        ) : (
          <>
            <div className="flex h-14 items-center justify-between gap-3 rounded-lg border border-line px-4">
              <span className="truncate text-[15px]">{email}</span>
              <button type="button" onClick={() => (setStep('email'), setPassword(''), action.setError(null))} className="shrink-0 text-sm font-semibold text-accent hover:underline">
                Edit
              </button>
            </div>
            <FloatingInput
              ref={passwordRef}
              label="Password"
              type={show ? 'text' : 'password'}
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              minLength={signup ? 10 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              trailing={
                <button type="button" onClick={() => setShow(!show)} className="rounded p-1 text-ink-3 hover:text-ink" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                </button>
              }
            />
            {signup && <p className="px-1 text-xs text-ink-3">At least 10 characters.</p>}
          </>
        )}
        {action.error && (
          <p role="alert" className="rounded-lg border border-bad/40 px-3 py-2 text-sm text-bad">
            {action.error}
          </p>
        )}
        <div className="pt-2">
          <PrimaryButton pending={action.pending}>{step === 'email' ? 'Continue' : signup ? 'Create workspace' : 'Sign in'}</PrimaryButton>
        </div>
      </form>
      <p className="mt-8 text-center text-sm text-ink-2">
        {signup ? (
          <>
            Already have an account?{' '}
            <Link className="font-semibold text-accent hover:underline" to="/signin">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to ark3?{' '}
            <Link className="font-semibold text-accent hover:underline" to="/signup">
              Create a workspace
            </Link>
          </>
        )}
      </p>
    </AuthCard>
  )
}
