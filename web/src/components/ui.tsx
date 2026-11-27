import { Check, Copy, Loader2 } from 'lucide-react'
import { useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import type { Readiness } from '../lib/api'

const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
export function Button({
  variant = 'secondary',
  pending,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; pending?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-accent text-accent-ink hover:opacity-90 border-transparent',
    secondary: 'bg-surface text-ink border-line hover:bg-surface-2',
    ghost: 'bg-transparent text-ink-2 border-transparent hover:bg-surface-2 hover:text-ink',
    danger: 'bg-surface text-bad border-line hover:bg-surface-2',
  }
  return (
    <button
      className={cx(
        'inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        styles[variant],
        className,
      )}
      disabled={pending || props.disabled}
      {...props}
    >
      {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function Card({ children, className, title, actions }: { children: ReactNode; className?: string; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cx('rounded-lg border border-line bg-surface', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          {title && <h2 className="text-sm font-semibold">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  )
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' }) {
  const tones = {
    neutral: 'border-line text-ink-2',
    good: 'border-good/40 text-good',
    warn: 'border-warn/50 text-warn',
    bad: 'border-bad/40 text-bad',
    accent: 'border-accent/40 text-accent',
  }
  return <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone])}>{children}</span>
}

const READINESS: Record<Readiness, { label: string; tone: 'neutral' | 'good' | 'warn' | 'bad'; dot: string }> = {
  redundant: { label: 'Redundant', tone: 'good', dot: '●' },
  single: { label: 'Single provider', tone: 'warn', dot: '◐' },
  untested: { label: 'Untested', tone: 'neutral', dot: '○' },
  degraded: { label: 'Degraded', tone: 'warn', dot: '▲' },
  unavailable: { label: 'Unavailable', tone: 'bad', dot: '■' },
  no_functions: { label: 'No functions', tone: 'neutral', dot: '–' },
}
/** Status always carries a symbol and a label, never colour alone. */
export function ReadinessBadge({ value }: { value: Readiness }) {
  const r = READINESS[value]
  return (
    <Badge tone={r.tone}>
      <span aria-hidden>{r.dot}</span>
      {r.label}
    </Badge>
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button
      variant="ghost"
      className="min-h-8 px-2 text-xs"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1500)
        })
      }}
      aria-label={label}
    >
      {done ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {done ? 'Copied' : label}
    </Button>
  )
}

export function Code({ children, copy }: { children: string; copy?: boolean }) {
  return (
    <div className="relative rounded-md border border-line bg-surface-2">
      {copy && (
        <div className="absolute top-1 right-1">
          <CopyButton text={children} />
        </div>
      )}
      <pre className="overflow-x-auto p-3 pr-20 text-xs leading-relaxed text-ink">
        <code>{children}</code>
      </pre>
    </div>
  )
}

export function InlineCode({ children }: { children: ReactNode }) {
  return <code className="rounded bg-surface-2 px-1 py-0.5 text-[0.85em] break-all">{children}</code>
}

export function Field({ label, hint, children, error }: { label: string; hint?: ReactNode; children: ReactNode; error?: string | null }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      {error && <span className="block text-xs text-bad">{error}</span>}
    </label>
  )
}

const inputCls = 'w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, p.className)} />
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, 'font-mono text-xs', p.className)} />

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-md border border-bad/40 px-3 py-2 text-sm text-bad">
      {children}
    </p>
  )
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 py-8 text-sm text-ink-3">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-ink-2">{children}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ id: T; label: string }> }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={cx(
            '-mb-px border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap',
            value === it.id ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink',
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <p className="text-xs font-medium text-ink-3">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-ink-3">{sub}</p>}
    </div>
  )
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-4xl leading-tight sm:text-[2.75rem]">{title}</h1>
        {description && <div className="mt-2 text-sm text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export { cx }
