import { ArrowLeft, Loader2 } from 'lucide-react'
import { useId, type ComponentProps, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

/** The onboarding steps, shared by the register page and the wizard. */
export const ONBOARDING_STEPS = ['Register', 'Connect platform', 'API group', 'API links', 'Code snippet', 'Test & publish'] as const

/** "Step 2 of 6 · Connect platform" with a segmented bar. `index` is 0-based. */
export function StepProgress({ index }: { index: number }) {
  return (
    <div aria-label="Onboarding progress">
      <p className="text-xs font-medium text-ink-3">
        Step {index + 1} of {ONBOARDING_STEPS.length} · <span className="text-ink-2">{ONBOARDING_STEPS[index]}</span>
      </p>
      <div className="mt-2 flex gap-1" aria-hidden>
        {ONBOARDING_STEPS.map((s, i) => (
          <span key={s} className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-accent' : 'bg-line'}`} />
        ))}
      </div>
    </div>
  )
}

/** Label above a plain outlined input, for forms inside the white card. */
export function CardInput({ label, hint, trailing, className = '', ...props }: ComponentProps<'input'> & { label: string; hint?: string; trailing?: ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          {...props}
          className={`h-11 w-full rounded-lg border border-line bg-surface px-3.5 text-[15px] text-ink outline-none focus-visible:outline-none transition placeholder:text-ink-3/70 focus:border-ink focus:ring-1 focus:ring-ink ${trailing ? 'pr-11' : ''} ${className}`}
        />
        {trailing && <div className="absolute top-1/2 right-2 -translate-y-1/2">{trailing}</div>}
      </div>
      {hint && <p className="mt-1.5 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

/** Label above a plain outlined textarea, matching CardInput. */
export function CardTextarea({ label, note, hint, className = '', ...props }: ComponentProps<'textarea'> & { label: string; note?: ReactNode; hint?: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {note && <p className="-mt-0.5 mb-2 text-xs leading-relaxed text-ink-3">{note}</p>}
      <textarea
        id={id}
        {...props}
        className={`w-full resize-y rounded-lg border border-line bg-surface px-3.5 py-3 text-[15px] leading-relaxed text-ink outline-none transition placeholder:text-ink-3/70 focus:border-ink focus:ring-1 focus:ring-ink focus-visible:outline-none ${className}`}
      />
      {hint && <p className="mt-1.5 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

/** A read-only value (endpoint, key) in a box with a copy button. */
export function CardValue({ label, value, muted, action, hint }: { label: string; value: string; muted?: boolean; action?: ReactNode; hint?: string }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <div className="flex h-11 items-center gap-2 rounded-lg border border-line bg-surface-2 pr-1.5 pl-3.5">
        <code className={`min-w-0 flex-1 truncate font-mono text-[13px] ${muted ? 'text-ink-3' : 'text-ink'}`}>{value}</code>
        {action}
      </div>
      {hint && <p className="mt-1.5 text-xs text-ink-3">{hint}</p>}
    </div>
  )
}

/** The card's primary action: full width, near-black. */
export function CardButton({ pending, children, className = '', ...props }: ComponentProps<'button'> & { pending?: boolean }) {
  return (
    <button
      type="submit"
      {...props}
      disabled={pending || props.disabled}
      className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-ink text-[15px] font-medium text-surface transition hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

// Onboarding layout: a white two-column card on the dark brand background.
// Left: the form or actions for this step. Right: information, explanation
// or (later) further actions. Below md the columns stack, left first.

export function SplitCard({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="theme-brand relative flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:py-12">
      <div className="specks pointer-events-none absolute inset-0 opacity-40" aria-hidden />
      <Link to="/" className="absolute top-5 left-5 inline-flex items-center gap-1.5 text-sm text-ink-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden /> ark3.io
      </Link>
      <main className="theme-paper relative grid w-full max-w-[68rem] grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl shadow-2xl shadow-black/60 md:min-h-[38rem] md:grid-cols-2">
        <div className="flex flex-col px-6 py-8 sm:px-12 sm:py-12">{left}</div>
        <aside className="relative">{right}</aside>
      </main>
    </div>
  )
}

export function Logo() {
  return (
    <Link to="/" aria-label="ark3 home" className="flex w-fit items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--accent)" />
        <path d="M8 22 16 8l8 14" fill="none" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M11.5 17h9" stroke="var(--accent-ink)" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="text-xl font-bold tracking-tight">ark3</span>
    </Link>
  )
}

/**
 * Plain brand gradient for the right column, content aligned to the top so
 * it lines up with the left column. Darkest where the text sits.
 */
export function GradientPanel({ children }: { children?: ReactNode }) {
  return (
    <div className="relative h-full min-h-80 bg-gradient-to-br from-[#8f2c0e] via-[#c94418] to-[#ff6a3d] text-white md:absolute md:inset-0">
      <div className="flex h-full flex-col px-6 py-8 sm:px-12 sm:py-12">{children}</div>
    </div>
  )
}

/**
 * Painted-look artwork in the brand's orange and greys: soft blurred colour
 * fields with a fine grain on top, so it reads like paint rather than a flat
 * CSS gradient. Children are laid over it.
 */
export function PaintedPanel({ children }: { children?: ReactNode }) {
  return (
    // Stacked (phones): grows with its text. Side by side: fills the column.
    <div className="relative h-full min-h-80 overflow-hidden bg-[#1a1a1d] text-white md:absolute md:inset-0">
      <div aria-hidden className="absolute inset-0 blur-3xl">
        <div className="absolute -top-[15%] -left-[20%] h-[60%] w-[85%] rotate-[-12deg] rounded-[45%] bg-[#ff5f2e] opacity-90" />
        <div className="absolute top-[18%] -right-[25%] h-[45%] w-[80%] rotate-[18deg] rounded-[40%] bg-[#8a8a92] opacity-70" />
        <div className="absolute top-[38%] -left-[10%] h-[30%] w-[70%] rotate-[8deg] rounded-[50%] bg-[#ffb08f] opacity-80" />
        <div className="absolute -bottom-[12%] left-[20%] h-[45%] w-[90%] rotate-[-6deg] rounded-[45%] bg-[#d9481c] opacity-90" />
        <div className="absolute bottom-[22%] -right-[10%] h-[25%] w-[50%] rotate-[25deg] rounded-[50%] bg-[#e7e7ea] opacity-60" />
        <div className="absolute top-[55%] left-[-15%] h-[25%] w-[45%] rounded-[50%] bg-[#3a3a40] opacity-80" />
      </div>
      {/* Brush grain */}
      <svg aria-hidden className="absolute inset-0 size-full opacity-[0.22] mix-blend-overlay">
        <filter id="paint-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.9 0.08" numOctaves="3" seed="7" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1.6 -0.5" />
        </filter>
        <rect width="100%" height="100%" filter="url(#paint-grain)" />
      </svg>
      {/* Keeps overlaid text readable over the brightest paint. */}
      <div aria-hidden className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/70 via-black/35 to-transparent" />
      <div className="relative flex h-full flex-col justify-end p-8 sm:p-10">{children}</div>
    </div>
  )
}
